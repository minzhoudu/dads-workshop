"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { deleteCatalogItem, deleteProfile, saveCatalogItem, saveProfile } from "@/app/cenovnik/actions";
import { askConfirm } from "@/components/ui/dialogs";
import { BusyLabel } from "@/components/ui/Spinner";
import { number } from "@/lib/format";
import { dimsOf, PROFILE_KINDS, profileName, profileWeight } from "@/lib/prices/profileSpec";
import type { ProfileKind } from "@/lib/types";
import type { CatalogRow, ProfileRow } from "./PriceList";

const UNITS = ["kom", "m", "m²", "kg", "l", "set", "par", "tabla", "h", "paušal"];

/** "1,8" or "1 250" → number; NaN when empty or not a number. */
const parse = (s: string) => (s.trim() ? Number(s.replace(/\s/g, "").replace(",", ".")) : NaN);
const show = (v: number, digits: number) => (Number.isFinite(v) && v > 0 ? String(Math.round(v * 10 ** digits) / 10 ** digits) : "");

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-3 sm:items-center" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="card w-full max-w-lg !bg-steel-900 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="card-title !mb-0">{title}</h2>
          <button className="text-steel-400 hover:text-steel-100" onClick={onClose} aria-label="Zatvori">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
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
            <BusyLabel busy={pending && deleting} label="Brišem…">
              Obriši
            </BusyLabel>
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Otkaži
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          <BusyLabel busy={pending && !deleting} label="Čuvam…">
            {editing ? "Sačuvaj" : "Dodaj u cenovnik"}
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
  const [weight, setWeight] = useState<string | null>(row && Math.abs(row.weightKgPerM - profileWeight(row.kind, start)) > 0.0005 ? show(row.weightKgPerM, 3) : null);
  const [stock, setStock] = useState(String(row?.stockLengthMm ?? 6000));
  const [perKg, setPerKg] = useState(row ? show(row.price, 2) : "");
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
  const kgPerM = weight !== null ? parse(weight) : autoWeight;
  const kgPerBar = (kgPerM * parse(stock)) / 1000;
  // The price can be typed per kg or per bar; the other one follows.
  const priceKg = perBar !== null ? parse(perBar) / kgPerBar : parse(perKg);
  const priceBar = perBar !== null ? parse(perBar) : priceKg * kgPerBar;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(false);
    startSaving(async () => {
      const res = await saveProfile(
        {
          kind,
          ...dims,
          name: name ?? autoName,
          weightKgPerM: kgPerM,
          stockLengthMm: parse(stock),
          pricePerKg: priceKg,
          sourceUrl: url,
        },
        row?.id,
      );
      if ("error" in res) setError(res.error);
      else onSaved(res.id);
    });
  }

  async function remove() {
    if (!row || !(await askConfirm({ title: "Obrisati iz cenovnika?", message: `„${row.name}“ se briše iz cenovnika.`, confirmLabel: "Obriši", danger: true }))) return;
    setDeleting(true);
    startSaving(async () => {
      const res = await deleteProfile(row.id);
      if ("error" in res) setError(res.error);
      else onClose();
    });
  }

  return (
    <Dialog title={row ? "Izmeni profil" : "Novi profil"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Vrsta">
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
          label="Naziv"
          hint={name !== null && autoName && name !== autoName ? <Reset onClick={() => setName(null)}>vrati „{autoName}“</Reset> : "Sastavlja se sam od vrste i mera."}
        >
          <input className="input" value={name ?? autoName} placeholder="npr. Pravougaona cev 120×60×3" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Težina, kg/m"
            hint={weight !== null && Number.isFinite(autoWeight) ? <Reset onClick={() => setWeight(null)}>proračun: {number(autoWeight, 3)}</Reset> : "Proračun za čelik; prepišite iz kataloga ako znate tačnu."}
          >
            <input className="input text-right font-mono" inputMode="decimal" value={weight ?? show(autoWeight, 3)} onChange={(e) => setWeight(e.target.value)} />
          </Field>
          <Field label="Dužina šipke, mm">
            <input className="input text-right font-mono" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cena, din/kg">
            <input
              className="input text-right font-mono"
              inputMode="decimal"
              value={perBar !== null ? show(priceKg, 2) : perKg}
              onChange={(e) => {
                setPerBar(null);
                setPerKg(e.target.value);
              }}
            />
          </Field>
          <Field label={`Cena šipke${Number.isFinite(kgPerBar) && kgPerBar > 0 ? ` (${number(kgPerBar, 1)} kg)` : ""}, din`}>
            <input
              className="input text-right font-mono"
              inputMode="decimal"
              value={perBar ?? show(priceBar, 0)}
              onChange={(e) => setPerBar(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Link do proizvoda (nije obavezno)" hint="Ako je iz prodavnice Čelik Soko, „Povuci cene“ će je osvežavati.">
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
  const [unit, setUnit] = useState(row?.unit ?? "kom");
  const [price, setPrice] = useState(row ? show(row.price, 2) : "");
  const [url, setUrl] = useState(row?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();
  const [deleting, setDeleting] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(false);
    startSaving(async () => {
      const res = await saveCatalogItem({ name, category, unit, price: parse(price), sourceUrl: url }, row?.id);
      if ("error" in res) setError(res.error);
      else onSaved(res.id);
    });
  }

  async function remove() {
    if (!row) return;
    const ok = await askConfirm({
      title: "Obrisati iz cenovnika?",
      message: `„${row.name}“ se briše iz cenovnika. Projekti u kojima je dodata zadržavaju je sa svojom cenom.`,
      confirmLabel: "Obriši",
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    startSaving(async () => {
      const res = await deleteCatalogItem(row.id);
      if ("error" in res) setError(res.error);
      else onClose();
    });
  }

  return (
    <Dialog title={row ? "Izmeni stavku" : "Nova stavka"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Naziv">
          <input className="input" value={name} autoFocus placeholder="npr. Pocinkovanje, Prevoz do kupca, Brava Yale…" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kategorija" hint="Izaberite postojeću ili upišite novu.">
            <input className="input" list="price-categories" value={category} placeholder="npr. Usluge" onChange={(e) => setCategory(e.target.value)} />
            <datalist id="price-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Jedinica">
            <input className="input" list="price-units" value={unit} onChange={(e) => setUnit(e.target.value)} />
            <datalist id="price-units">
              {UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label={`Cena, din / ${unit.trim() || "jed."}`}>
          <input className="input text-right font-mono" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Link do proizvoda (nije obavezno)" hint="Ako je iz prodavnice Čelik Soko, „Povuci cene“ će je osvežavati.">
          <input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Footer error={error} pending={pending} deleting={deleting} editing={!!row} onDelete={remove} onClose={onClose} />
      </form>
    </Dialog>
  );
}
