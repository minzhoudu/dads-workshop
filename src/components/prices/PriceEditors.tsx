"use client";

import { key, localName, serbianName, tr } from "@/lib/i18n";
import { useState, useTransition, type ReactNode } from "react";
import { deleteCatalogItem, deleteProfile, saveCatalogItem, saveProfile } from "@/app/cenovnik/actions";
import { askConfirm } from "@/components/ui/dialogs";
import { Modal } from "@/components/ui/Modal";
import { BusyLabel } from "@/components/ui/Spinner";
import { reach } from "@/lib/reach";
import { useCurrency } from "@/components/CurrencyContext";
import { inputLength, inputNumber, moneyDigits, moneyUnit, number, parseLength, parseNumber } from "@/lib/format";
import { dimsOf, PROFILE_KINDS, profileName, profileWeight } from "@/lib/prices/profileSpec";
import type { ProfileKind } from "@/lib/types";
import type { CatalogRow, ProfileRow } from "./PriceList";

const UNITS = ["kom", "m", "m²", "kg", "l", "set", "par", "tabla", "h", key("paušal")];

/** "1,8" or "1.250" → number; NaN when empty or not a number. */
const parse = (s: string, dotDecimal = false) => parseNumber(s, dotDecimal) ?? NaN;
const show = (v: number, digits: number) => (Number.isFinite(v) && v > 0 ? inputNumber(Math.round(v * 10 ** digits) / 10 ** digits) : "");

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal label={title} className="max-w-lg !bg-steel-900" onClose={onClose}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="card-title !mb-0">{title}</h2>
        <button type="button" className="text-steel-400 hover:text-steel-100" onClick={onClose} aria-label={tr("Zatvori")}>
          ✕
        </button>
      </div>
      {children}
    </Modal>
  );
}

function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-steel-500">{hint}</span>}
    </label>
  );
}

function Footer({
  error,
  pending,
  deleting,
  editing,
  onDelete,
  onClose,
}: {
  error: string | null;
  pending: boolean;
  /** The pending action is the delete, not the save. */
  deleting: boolean;
  editing: boolean;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <>
      {error && <div className="mt-4 rounded-md border border-red-900/70 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</div>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {editing && (
          <button type="button" className="btn btn-ghost text-red-300 hover:!border-red-500" onClick={onDelete} disabled={pending}>
            <BusyLabel busy={pending && deleting} label={tr("Brišem…")}>
              {tr("Obriši")}
            </BusyLabel>
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          <BusyLabel busy={pending && !deleting} label={tr("Čuvam…")}>
            {editing ? tr("Sačuvaj") : tr("Dodaj u cenovnik")}
          </BusyLabel>
        </button>
      </div>
    </>
  );
}

export function ProfileEditor({ row, onClose, onSaved }: { row?: ProfileRow; onClose: () => void; onSaved: (id: number) => void }) {
  const start = row ? dimsOf(row.kind, row) : { a: NaN, b: NaN, t: NaN };
  const [kind, setKind] = useState<ProfileKind>(row?.kind ?? "rect_tube");
  const [a, setA] = useState(show(start.a, 2));
  const [b, setB] = useState(show(start.b, 2));
  const [t, setT] = useState(show(start.t, 2));
  const [name, setName] = useState<string | null>(row && row.name !== profileName(row.kind, start) ? row.name : null);
  const [weight, setWeight] = useState<string | null>(
    row && Math.abs(row.weightKgPerM - profileWeight(row.kind, start)) > 0.0005 ? show(row.weightKgPerM, 3) : null,
  );
  const [stock, setStock] = useState(inputLength(row?.stockLengthMm ?? 6000));
  const currency = useCurrency();
  const { rate } = currency;
  const savedPerKg = row ? show(row.price / rate, 2) : "";
  const [perKg, setPerKg] = useState(savedPerKg);
  const [perBar, setPerBar] = useState<string | null>(null);
  const [url, setUrl] = useState(row?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();
  const [deleting, setDeleting] = useState(false);

  const spec = PROFILE_KINDS[kind];
  const dims = { a: parse(a), b: spec.b ? parse(b) : 0, t: spec.t ? parse(t) : 0 };
  const dimsOk = dims.a > 0 && (!spec.b || dims.b > 0) && (!spec.t || dims.t > 0);
  const autoWeight = dimsOk ? profileWeight(kind, dims) : NaN;
  const autoName = dimsOk ? profileName(kind, dims) : "";
  const kgPerM = weight !== null ? parse(weight, true) : autoWeight;
  const stockMm = Math.round(parseLength(stock) ?? NaN);
  const kgPerBar = (kgPerM * stockMm) / 1000;
  // The price can be typed per kg or per bar; the other one follows.
  // Both are in dinars. The field shows a rounded price; left as it was, the price stays exactly the same.
  const typedKg = row && perKg === savedPerKg ? row.price : parse(perKg) * rate;
  const priceKg = perBar !== null ? (parse(perBar) * rate) / kgPerBar : typedKg;
  const priceBar = priceKg * kgPerBar;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(false);
    startSaving(async () => {
      const input = { kind, ...dims, name: name ?? autoName, weightKgPerM: kgPerM, stockLengthMm: stockMm, pricePerKg: priceKg, sourceUrl: url };
      const res = await reach(() => saveProfile(input, row?.id));
      if ("error" in res) setError(res.error);
      else onSaved(res.id);
    });
  }

  async function remove() {
    if (
      !row ||
      !(await askConfirm({
        title: tr("Obrisati iz cenovnika?"),
        message: tr("„{0}“ se briše iz cenovnika.", row.name),
        confirmLabel: tr("Obriši"),
        danger: true,
      }))
    )
      return;
    setDeleting(true);
    startSaving(async () => {
      const res = await reach(() => deleteProfile(row.id));
      if ("error" in res) setError(res.error);
      else onClose();
    });
  }

  return (
    <Dialog title={row ? tr("Izmeni profil") : tr("Novi profil")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={tr("Vrsta")}>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ProfileKind)} autoFocus={!row}>
            {(Object.keys(PROFILE_KINDS) as ProfileKind[]).map((k) => (
              <option key={k} value={k}>
                {PROFILE_KINDS[k].label}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={`${spec.a}, mm`}>
            <input className="input text-right font-mono" inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} />
          </Field>
          {spec.b && (
            <Field label={`${spec.b}, mm`}>
              <input className="input text-right font-mono" inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} />
            </Field>
          )}
          {spec.t && (
            <Field label={`${spec.t}, mm`}>
              <input className="input text-right font-mono" inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} />
            </Field>
          )}
        </div>
        <Field
          label={tr("Naziv")}
          hint={
            name !== null && autoName && name !== autoName ? (
              <Reset onClick={() => setName(null)}>{tr("vrati „{0}“", autoName)}</Reset>
            ) : (
              tr("Sastavlja se sam od vrste i mera.")
            )
          }
        >
          <input className="input" value={name ?? autoName} placeholder={tr("npr. Pravougaona cev 120×60×3")} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label={tr("Težina, kg/m")}
            hint={
              weight !== null && Number.isFinite(autoWeight) ? (
                <Reset onClick={() => setWeight(null)}>{tr("proračun: {0}", number(autoWeight, 3))}</Reset>
              ) : (
                tr("Proračun za čelik; prepišite iz kataloga ako znate tačnu.")
              )
            }
          >
            <input
              className="input text-right font-mono"
              inputMode="decimal"
              value={weight ?? show(autoWeight, 3)}
              onChange={(e) => setWeight(e.target.value)}
            />
          </Field>
          <Field label={tr("Dužina šipke, mm")}>
            <input className="input text-right font-mono" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr("Cena, {0}/kg", moneyUnit(currency))}>
            <input
              className="input text-right font-mono"
              inputMode="decimal"
              value={perBar !== null ? show(priceKg / rate, 2) : perKg}
              onChange={(e) => {
                setPerBar(null);
                setPerKg(e.target.value);
              }}
            />
          </Field>
          <Field
            label={tr("Cena šipke{0}, {1}", Number.isFinite(kgPerBar) && kgPerBar > 0 ? ` ${tr("({0} kg)", number(kgPerBar, 1))}` : "", moneyUnit(currency))}
          >
            <input
              className="input text-right font-mono"
              inputMode="decimal"
              value={perBar ?? show(priceBar / rate, moneyDigits(currency))}
              onChange={(e) => setPerBar(e.target.value)}
            />
          </Field>
        </div>
        <Field label={tr("Link do proizvoda (nije obavezno)")} hint={tr("Ako je iz prodavnice Čelik Soko, cena se osvežava kad administrator povuče cene.")}>
          <input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Footer error={error} pending={pending} deleting={deleting} editing={!!row} onDelete={remove} onClose={onClose} />
      </form>
    </Dialog>
  );
}

function Reset({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="text-spark-400 hover:underline" onClick={onClick}>
      ↺ {children}
    </button>
  );
}

export function CatalogEditor({
  row,
  categories,
  defaultCategory,
  onClose,
  onSaved,
}: {
  row?: CatalogRow;
  categories: string[];
  defaultCategory?: string;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const [name, setName] = useState(row?.name ?? "");
  const [category, setCategory] = useState(row?.category ?? defaultCategory ?? "");
  const [unit, setUnit] = useState(row?.unit ?? localName("kom"));
  const currency = useCurrency();
  const savedPrice = row ? show(row.price / currency.rate, 2) : "";
  const [price, setPrice] = useState(savedPrice);
  const [url, setUrl] = useState(row?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();
  const [deleting, setDeleting] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(false);
    // The field shows a rounded price; left as it was, the price stays exactly the same.
    const dinars = row && price === savedPrice ? row.price : parse(price) * currency.rate;
    startSaving(async () => {
      const res = await reach(() =>
        saveCatalogItem({ name, category: serbianName(category), unit: serbianName(unit), price: dinars, sourceUrl: url }, row?.id),
      );
      if ("error" in res) setError(res.error);
      else onSaved(res.id);
    });
  }

  async function remove() {
    if (!row) return;
    const ok = await askConfirm({
      title: tr("Obrisati iz cenovnika?"),
      message: tr("„{0}“ se briše iz cenovnika. Projekti u kojima je dodata zadržavaju je sa svojom cenom.", row.name),
      confirmLabel: tr("Obriši"),
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    startSaving(async () => {
      const res = await reach(() => deleteCatalogItem(row.id));
      if ("error" in res) setError(res.error);
      else onClose();
    });
  }

  return (
    <Dialog title={row ? tr("Izmeni stavku") : tr("Nova stavka")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={tr("Naziv")}>
          <input
            className="input"
            value={name}
            autoFocus
            placeholder={tr("npr. Pocinkovanje, Prevoz do kupca, Brava Yale…")}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr("Kategorija")} hint={tr("Izaberite postojeću ili upišite novu.")}>
            <input className="input" list="price-categories" value={category} placeholder={tr("npr. Usluge")} onChange={(e) => setCategory(e.target.value)} />
            <datalist id="price-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={tr("Jedinica")}>
            <input className="input" list="price-units" value={unit} onChange={(e) => setUnit(e.target.value)} />
            <datalist id="price-units">
              {UNITS.map(localName).map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label={tr("Cena, {0} / {1}", moneyUnit(currency), unit.trim() || tr("jed."))}>
          <input className="input text-right font-mono" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label={tr("Link do proizvoda (nije obavezno)")} hint={tr("Ako je iz prodavnice Čelik Soko, cena se osvežava kad administrator povuče cene.")}>
          <input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Footer error={error} pending={pending} deleting={deleting} editing={!!row} onDelete={remove} onClose={onClose} />
      </form>
    </Dialog>
  );
}
