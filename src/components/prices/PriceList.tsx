"use client";

import { tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { setLocked, setPrice, setSourceUrl, type PriceKind } from "@/app/cenovnik/actions";
import { showMessage } from "@/components/ui/dialogs";
import { reach } from "@/lib/reach";
import { CurrencyContext, useCurrency } from "@/components/CurrencyContext";
import type { Currency } from "@/lib/currency";
import { KIND_LABELS, date, inputNumber, moneyDigits, moneyUnit, number, parseNumber, quantity } from "@/lib/format";
import type { ProfileKind } from "@/lib/types";
import { stacked } from "@/components/stackedTable";
import { CatalogEditor, ProfileEditor } from "./PriceEditors";

interface Tracked {
  id: number;
  code: string;
  name: string;
  price: number;
  priceSource: "estimate" | "manual" | "shop";
  priceUpdatedAt: string | null;
  sourceUrl: string | null;
  priceLocked: boolean;
  /** Added by the user: can be edited and deleted. */
  custom: boolean;
}

export interface ProfileRow extends Tracked {
  kind: ProfileKind;
  widthMm: number;
  heightMm: number;
  thicknessMm: number;
  weightKgPerM: number;
  stockLengthMm: number;
}

export interface CatalogRow extends Tracked {
  category: string;
  unit: string;
}

/** Prices older than this get a warning colour. */
const STALE_DAYS = 60;

type Tab = "profiles" | "catalog";
type Editing = { type: "profile"; row?: ProfileRow } | { type: "catalog"; row?: CatalogRow } | null;

/** Chip value that shows only the user's own entries. */
const MINE = "__mine";

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
}

export function PriceList({ currency, profiles, catalog }: { currency: Currency; profiles: ProfileRow[]; catalog: CatalogRow[] }) {
  const { lang } = usePrefs();
  const [tab, setTab] = useState<Tab>("profiles");
  const [chip, setChip] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const match = (r: { name: string; code: string; custom: boolean }) =>
    !q || r.name.toLowerCase().includes(q) || (!r.custom && r.code.toLowerCase().includes(q));
  const profileHits = profiles.filter(match);
  const catalogHits = catalog.filter(match);

  // A saved entry is scrolled to and highlighted once the list has re-rendered with it.
  useEffect(() => {
    if (!flash) return;
    document.querySelector(`[data-row="${flash}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash, profiles, catalog]);

  function switchTab(t: Tab) {
    setTab(t);
    setChip(null);
  }

  function saved(t: Tab, id: number) {
    setEditing(null);
    setTab(t);
    setChip(null);
    setQuery("");
    setFlash(`${t}-${id}`);
  }

  const groups = tab === "profiles" ? groupBy(profileHits, (p) => KIND_LABELS[p.kind]) : groupBy(catalogHits, (c) => c.category);
  const hits: Tracked[] = tab === "profiles" ? profileHits : catalogHits;
  const mine = hits.filter((r) => r.custom).length;
  const current = chip === MINE ? MINE : chip && groups.has(chip) ? chip : null;
  const shown = new Map(
    [...groups.entries()]
      .filter(([g]) => !current || current === MINE || g === current)
      .map(([g, rows]) => [g, current === MINE ? rows.filter((r) => r.custom) : rows] as const)
      .filter(([, rows]) => rows.length > 0),
  );
  const otherHits = tab === "profiles" ? catalogHits.length : profileHits.length;
  const categories = [...new Set(catalog.map((c) => c.category))].sort((x, y) => x.localeCompare(y, lang));

  return (
    <CurrencyContext value={currency}>
      <div className="space-y-4">
        <p className="text-xs text-steel-400">
          {tr(
            "Cene sa linkom ka prodavnici Čelik Soko osvežava administrator, za sve korisnike odjednom. Cena koju sami upišete se zaključava 🔒 i ostaje vaša dok je ne otključate.",
          )}
        </p>

        <section className="card !p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-steel-700 px-3 pt-3 sm:px-4">
            <div className="flex gap-1" role="tablist">
              {(
                [
                  ["profiles", tr("Profili i šipke"), profileHits.length],
                  ["catalog", tr("Okov, oprema i ostalo"), catalogHits.length],
                ] as const
              ).map(([t, label, n]) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  className={`-mb-px rounded-t-md border border-b-0 px-3 py-2 text-sm font-medium ${tab === t ? "border-steel-700 bg-steel-850 text-spark-400" : "border-transparent text-steel-400 hover:text-steel-100"}`}
                  onClick={() => switchTab(t)}
                >
                  {label} <span className="ml-1 text-xs text-steel-500">{n}</span>
                </button>
              ))}
            </div>
            <span className="flex-1 max-sm:hidden" />
            <input
              className="input mb-2 min-w-0 flex-1 py-1 sm:max-w-56"
              aria-label={tr("Pretraži cenovnik")}
              placeholder={tr("Pretraži…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="btn btn-ghost mb-2 py-1" onClick={() => setEditing({ type: tab === "profiles" ? "profile" : "catalog" })}>
              + {tab === "profiles" ? tr("Dodaj profil") : tr("Dodaj stavku")}
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5 sm:flex-wrap sm:px-4">
            <Chip active={!current} onClick={() => setChip(null)} label={tr("Sve")} n={hits.length} />
            {[...groups.entries()].map(([g, rows]) => (
              <Chip key={g} active={current === g} onClick={() => setChip(g)} label={g} n={rows.length} />
            ))}
            {mine > 0 && <Chip active={current === MINE} onClick={() => setChip(MINE)} label={tr("★ Moje")} n={mine} />}
          </div>

          {shown.size === 0 ? (
            <div className="px-4 pb-6 text-sm text-steel-400">
              {tr("Nema rezultata")}
              {q && <> {tr("za „{0}“", query.trim())}</>}.
              {otherHits > 0 && (
                <button className="ml-2 text-spark-400 hover:underline" onClick={() => switchTab(tab === "profiles" ? "catalog" : "profiles")}>
                  {tr("{0} u drugoj kartici →", otherHits)}
                </button>
              )}
            </div>
          ) : (
            <div className="md:max-h-[calc(100dvh-21.5rem)] md:min-h-80 md:overflow-auto">
              {tab === "profiles" ? (
                <ProfileTable
                  groups={shown as Map<string, ProfileRow[]>}
                  headers={!current || current === MINE}
                  flash={flash}
                  onEdit={(row) => setEditing({ type: "profile", row })}
                />
              ) : (
                <CatalogTable
                  groups={shown as Map<string, CatalogRow[]>}
                  headers={!current || current === MINE}
                  flash={flash}
                  onEdit={(row) => setEditing({ type: "catalog", row })}
                />
              )}
            </div>
          )}
        </section>

        {editing?.type === "profile" && <ProfileEditor row={editing.row} onClose={() => setEditing(null)} onSaved={(id) => saved("profiles", id)} />}
        {editing?.type === "catalog" && (
          <CatalogEditor
            row={editing.row}
            categories={categories}
            defaultCategory={current && current !== MINE ? current : undefined}
            onClose={() => setEditing(null)}
            onSaved={(id) => saved("catalog", id)}
          />
        )}
      </div>
    </CurrencyContext>
  );
}

function Chip({ active, onClick, label, n }: { active: boolean; onClick: () => void; label: string; n: number }) {
  return (
    <button
      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap transition-colors ${active ? "border-spark-500/70 bg-spark-500/15 text-spark-300" : "border-steel-700 text-steel-300 hover:border-steel-500"}`}
      onClick={onClick}
    >
      {label} <span className="text-steel-500">{n}</span>
    </button>
  );
}

/** Sticky column titles while the table scrolls inside its box (not on phones, where rows are cards). */
const STICKY_HEAD = "max-md:hidden md:[&_th]:sticky md:[&_th]:top-0 md:[&_th]:z-10 md:[&_th]:bg-steel-900";

const rowClass = (r: Tracked, key: string, flash: string | null) =>
  `${key === flash ? "bg-spark-500/15" : r.priceLocked ? "bg-steel-850/60" : ""} transition-colors ${stacked.row} max-md:grid-cols-2`;

function NameCell({ row, sub, onEdit }: { row: Tracked; sub?: ReactNode; onEdit: () => void }) {
  return (
    <td className={stacked.title}>
      <div className="flex items-center gap-2 text-steel-100">
        <span>{row.name}</span>
        {row.custom && (
          <>
            <span className="rounded border border-sky-700/60 bg-sky-950/40 px-1 text-[10px] text-sky-300">{tr("moje")}</span>
            <button className="text-xs text-steel-500 hover:text-spark-400" title={tr("Izmeni ili obriši")} onClick={onEdit}>
              ✎
            </button>
          </>
        )}
      </div>
      {sub}
    </td>
  );
}

function ProfileTable({
  groups,
  headers,
  flash,
  onEdit,
}: {
  groups: Map<string, ProfileRow[]>;
  headers: boolean;
  flash: string | null;
  onEdit: (row: ProfileRow) => void;
}) {
  const currency = useCurrency();
  return (
    <table className={`table-base md:min-w-[860px] ${stacked.table} max-md:px-3`}>
      <thead className={STICKY_HEAD}>
        <tr>
          <th className="pl-4">{tr("Materijal")}</th>
          <th className="text-right">{tr("kg/m")}</th>
          <th className="w-32 text-right">{tr("{0}/kg", moneyUnit(currency))}</th>
          <th className="w-36 text-right">{`${tr("Šipka")}, ${moneyUnit(currency)}`}</th>
          <th>{tr("Izvor")}</th>
          <th>{tr("Ažurirano")}</th>
          <th className="w-12 pr-4 text-center">🔒</th>
        </tr>
      </thead>
      <tbody>
        {[...groups.entries()].map(([title, rows]) => (
          <Group key={title} title={headers ? title : null} cols={7}>
            {rows.map((p) => {
              const kgPerBar = (p.weightKgPerM * p.stockLengthMm) / 1000;
              const key = `profiles-${p.id}`;
              return (
                <tr key={p.id} data-row={key} className={rowClass(p, key, flash)}>
                  <NameCell
                    row={p}
                    onEdit={() => onEdit(p)}
                    sub={
                      <div className="font-mono text-[11px] text-steel-500">
                        {/* A profile of one's own keeps its first code, which may not match its sizes any more. */}
                        {!p.custom && <>{p.code}</>}
                        <span className="md:hidden">{tr("{0}{1} kg/m", !p.custom && " · ", number(p.weightKgPerM, 3))}</span>
                      </div>
                    }
                  />
                  <td className="text-right font-mono text-steel-300 max-md:hidden">{number(p.weightKgPerM, 3)}</td>
                  <td data-label={tr("{0}/kg", moneyUnit(currency))} className={stacked.cell}>
                    <PriceInput kind="profile" id={p.id} value={p.price} digits={1} />
                  </td>
                  <td data-label={`${tr("Šipka")}, ${moneyUnit(currency)}`} className={stacked.cell}>
                    <PriceInput
                      kind="profile"
                      id={p.id}
                      value={p.price * kgPerBar}
                      digits={0}
                      toStored={(bar) => bar / kgPerBar}
                      suffix={tr("/ {0} m", quantity(p.stockLengthMm / 1000))}
                    />
                  </td>
                  <td data-label={tr("Izvor")} className={stacked.cell}>
                    <Source kind="profile" row={p} />
                  </td>
                  <td data-label={tr("Ažurirano")} className={stacked.cell}>
                    <Updated at={p.priceUpdatedAt} />
                  </td>
                  <td className={`text-center md:pr-4 ${stacked.corner}`}>
                    <LockToggle kind="profile" row={p} />
                  </td>
                </tr>
              );
            })}
          </Group>
        ))}
      </tbody>
    </table>
  );
}

function CatalogTable({
  groups,
  headers,
  flash,
  onEdit,
}: {
  groups: Map<string, CatalogRow[]>;
  headers: boolean;
  flash: string | null;
  onEdit: (row: CatalogRow) => void;
}) {
  const currency = useCurrency();
  return (
    <table className={`table-base md:min-w-[860px] ${stacked.table} max-md:px-3`}>
      <thead className={STICKY_HEAD}>
        <tr>
          <th className="pl-4">{tr("Stavka")}</th>
          <th>{tr("Jed.")}</th>
          <th className="w-36 text-right">{`${tr("Cena")}, ${moneyUnit(currency)}`}</th>
          <th>{tr("Izvor")}</th>
          <th>{tr("Ažurirano")}</th>
          <th className="w-12 pr-4 text-center">🔒</th>
        </tr>
      </thead>
      <tbody>
        {[...groups.entries()].map(([title, rows]) => (
          <Group key={title} title={headers ? title : null} cols={6}>
            {rows.map((c) => {
              const key = `catalog-${c.id}`;
              return (
                <tr key={c.id} data-row={key} className={rowClass(c, key, flash)}>
                  <NameCell row={c} onEdit={() => onEdit(c)} />
                  <td className="text-steel-400 max-md:hidden">{c.unit}</td>
                  <td data-label={tr("Cena, {0} / {1}", moneyUnit(currency), c.unit)} className={stacked.cell}>
                    <PriceInput kind="catalog" id={c.id} value={c.price} digits={0} />
                  </td>
                  <td data-label={tr("Izvor")} className={stacked.cell}>
                    <Source kind="catalog" row={c} />
                  </td>
                  <td data-label={tr("Ažurirano")} className={stacked.cell}>
                    <Updated at={c.priceUpdatedAt} />
                  </td>
                  <td className={`text-center md:pr-4 ${stacked.corner}`}>
                    <LockToggle kind="catalog" row={c} />
                  </td>
                </tr>
              );
            })}
          </Group>
        ))}
      </tbody>
    </table>
  );
}

function Group({ title, cols, children }: { title: string | null; cols: number; children: ReactNode }) {
  return (
    <>
      {title && (
        <tr className="max-md:block">
          <td
            colSpan={cols}
            className="!border-b-steel-700 bg-steel-850 pt-3 pl-4 text-xs font-semibold tracking-wide text-steel-300 uppercase max-md:block max-md:rounded max-md:py-2"
          >
            {title}
          </td>
        </tr>
      )}
      {children}
    </>
  );
}

/**
 * Price field, given and saved in dinars and shown in the chosen currency (`digits` are for dinars). It saves on Enter or when it loses focus. The server re-renders the list after
 * saving, and the new value resets the field through `key`.
 */
function PriceInput(props: { kind: PriceKind; id: number; value: number; digits: number; toStored?: (v: number) => number; suffix?: string }) {
  const currency = useCurrency();
  const shown = round(props.value / currency.rate, moneyDigits(currency) || props.digits);
  return <PriceInputInner key={`${props.id}-${currency.code}-${shown}`} {...props} shown={shown} rate={currency.rate} />;
}

function PriceInputInner({
  kind,
  id,
  shown,
  toStored = (v) => v,
  suffix,
  rate,
}: {
  kind: PriceKind;
  id: number;
  shown: number;
  toStored?: (v: number) => number;
  suffix?: string;
  /** Dinars in one of the currency the field is in. */
  rate: number;
}) {
  const [text, setText] = useState(inputNumber(shown));
  const [error, setError] = useState(false);
  const [saving, startSaving] = useTransition();

  function commit() {
    const v = parseNumber(text);
    if (v === null || v <= 0) {
      setError(true);
      return;
    }
    setError(false);
    if (v === shown) return;
    startSaving(async () => {
      const res = await reach(() => setPrice(kind, id, toStored(v * rate)));
      if ("error" in res) {
        setError(true);
        void showMessage({ title: tr("Cena nije sačuvana"), message: res.error });
      }
    });
  }

  return (
    <div className="flex items-center justify-end gap-1.5 max-md:justify-start">
      <input
        className={`input w-24 py-1 text-right font-mono ${error ? "!border-red-500" : ""} ${saving ? "opacity-60" : ""}`}
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(inputNumber(shown));
            setError(false);
          }
        }}
        aria-label={tr("Cena")}
      />
      {suffix && <span className="w-10 text-[11px] whitespace-nowrap text-steel-500">{suffix}</span>}
    </div>
  );
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

const SOURCE_LABELS = {
  get shop() {
    return tr("prodavnica");
  },
  get manual() {
    return tr("ručno");
  },
  get estimate() {
    return tr("procena");
  },
} as const;
const SOURCE_STYLES = {
  shop: "border-emerald-700/60 bg-emerald-950/40 text-emerald-300",
  manual: "border-sky-700/60 bg-sky-950/40 text-sky-300",
  estimate: "border-amber-700/60 bg-amber-950/40 text-amber-300",
} as const;

function Source({ kind, row }: { kind: PriceKind; row: Tracked }) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(row.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function save() {
    startSaving(async () => {
      const res = await reach(() => setSourceUrl(kind, row.id, url));
      if ("error" in res) setError(res.error ?? null);
      else {
        setError(null);
        setEditing(false);
      }
    });
  }

  if (editing) {
    return (
      <div className="flex min-w-72 flex-col gap-1">
        <div className="flex gap-1">
          <input
            className="input py-1 text-xs"
            aria-label={tr("Link do proizvoda")}
            placeholder="https://www.celiksoko.rs/product/…"
            value={url}
            autoFocus
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") setEditing(false);
            }}
          />
          <button className="btn btn-primary px-2 py-1 text-xs" onClick={save} disabled={saving}>
            {tr("OK")}
          </button>
          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(false)}>
            ✕
          </button>
        </div>
        <span className="text-[11px] text-steel-500">
          {error ?? tr("Cena se osvežava samo za linkove ka prodavnici Čelik Soko. Prazno = bez osvežavanja.")}
        </span>
      </div>
    );
  }

  let host: string | null = null;
  try {
    host = row.sourceUrl ? new URL(row.sourceUrl).hostname.replace(/^www\./, "") : null;
  } catch {
    host = row.sourceUrl;
  }

  return (
    <div className="flex items-center gap-2 whitespace-nowrap max-md:flex-wrap max-md:gap-y-1">
      <span className={`rounded border px-1.5 py-0.5 text-[11px] ${SOURCE_STYLES[row.priceSource]}`}>{SOURCE_LABELS[row.priceSource]}</span>
      {row.sourceUrl ? (
        <a href={row.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-steel-300 underline decoration-steel-600 hover:text-spark-400">
          {host} ↗
        </a>
      ) : (
        <span className="text-xs text-steel-500">{tr("bez linka")}</span>
      )}
      <button className="text-xs text-steel-500 hover:text-spark-400" title={tr("Izmeni link do proizvoda")} onClick={() => setEditing(true)}>
        ✎
      </button>
    </div>
  );
}

function Updated({ at }: { at: string | null }) {
  if (!at) return <span className="text-xs text-steel-500">—</span>;
  const days = (Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(at.slice(0, 10))) / 86_400_000;
  return <span className={`text-xs ${days > STALE_DAYS ? "text-amber-300" : "text-steel-300"}`}>{date(at)}</span>;
}

function LockToggle({ kind, row }: { kind: PriceKind; row: Tracked }) {
  const [pending, start] = useTransition();
  return (
    <button
      className={`rounded-md border px-2 py-1 text-sm transition-colors ${row.priceLocked ? "border-spark-500/70 bg-spark-500/15" : "border-steel-700 opacity-50 hover:opacity-100"} ${pending ? "animate-pulse" : ""}`}
      title={
        row.priceLocked
          ? tr("Zaključano – osvežavanje iz prodavnice ne menja ovu cenu. Klikni da otključaš.")
          : tr("Zaključaj cenu da je osvežavanje iz prodavnice ne menja")
      }
      aria-pressed={row.priceLocked}
      onClick={() =>
        start(async () => {
          const res = await reach(() => setLocked(kind, row.id, !row.priceLocked));
          if (res && "error" in res) void showMessage({ title: tr("Nije sačuvano"), message: res.error });
        })
      }
    >
      {row.priceLocked ? "🔒" : "🔓"}
    </button>
  );
}
