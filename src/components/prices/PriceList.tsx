"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { refreshPrices, setLocked, setPrice, setSourceUrl, type PriceKind, type RefreshReport, type RefreshRow } from "@/app/cenovnik/actions";
import { BusyLabel } from "@/components/ui/Spinner";
import { showMessage } from "@/components/ui/dialogs";
import { reach } from "@/lib/reach";
import { KIND_LABELS, date, inputNumber, money, number, parseNumber, plural, quantity } from "@/lib/format";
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

export function PriceList({ profiles, catalog }: { profiles: ProfileRow[]; catalog: CatalogRow[] }) {
  const [tab, setTab] = useState<Tab>("profiles");
  const [chip, setChip] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [report, setReport] = useState<RefreshReport | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  /** How many entries the running refresh has got through. */
  const [checked, setChecked] = useState(0);

  const q = query.trim().toLowerCase();
  const match = (r: { name: string; code: string; custom: boolean }) => !q || r.name.toLowerCase().includes(q) || (!r.custom && r.code.toLowerCase().includes(q));
  const profileHits = profiles.filter(match);
  const catalogHits = catalog.filter(match);

  const all = [...profiles, ...catalog];
  const linked = all.filter((r) => r.sourceUrl && !r.priceLocked).length;
  const locked = all.filter((r) => r.priceLocked).length;

  // A saved entry is scrolled to and highlighted once the list has re-rendered with it.
  useEffect(() => {
    if (!flash) return;
    document.querySelector(`[data-row="${flash}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash, profiles, catalog]);

  function refresh() {
    setRefreshError(null);
    setReport(null);
    setChecked(0);
    startRefresh(async () => {
      // The server works for a limited time per call; it is called until it gets through the list.
      const rows: RefreshRow[] = [];
      for (;;) {
        const part = await reach(() => refreshPrices(rows.map((r) => `${r.kind}-${r.id}`)));
        if ("error" in part) {
          setRefreshError(rows.length ? `Povlačenje je prekinuto. ${part.error} Cene nađene do tada su sačuvane.` : part.error);
          break;
        }
        rows.push(...part.rows);
        setReport({ ...part, rows: [...rows] });
        setChecked(rows.filter((r) => r.status !== "locked").length);
        if (!part.left) break;
        if (!part.rows.length) {
          setRefreshError(`Prodavnica sporo odgovara, pa ${part.left} ${plural(part.left, "cena nije proverena", "cene nisu proverene", "cena nije provereno")}. Pokušaj ponovo kasnije.`);
          break;
        }
      }
    });
  }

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

  const groups =
    tab === "profiles"
      ? groupBy(profileHits, (p) => KIND_LABELS[p.kind])
      : groupBy(catalogHits, (c) => c.category);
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
  const categories = [...new Set(catalog.map((c) => c.category))].sort((x, y) => x.localeCompare(y, "sr"));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button className="btn btn-primary py-1.5" onClick={refresh} disabled={refreshing || linked === 0}>
          <BusyLabel busy={refreshing} label={checked ? `Povlačim cene… ${checked} od ${linked}` : "Povlačim cene… (do ~1 min)"}>
            ⟳ Povuci trenutne cene
          </BusyLabel>
        </button>
        <p className="min-w-60 flex-1 text-xs text-steel-400">
          Iz prodavnice Čelik Soko (sa PDV-om): {linked} {plural(linked, "stavka", "stavke", "stavki")} sa linkom
          {locked > 0 && <>, {locked} {plural(locked, "zaključana se preskače", "zaključane se preskaču", "zaključanih se preskače")} 🔒</>}. Traje oko minut, duže ako ima linkova ka drugim prodavnicama.
        </p>
      </div>

      {refreshError && <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-4 py-3 text-sm text-red-300">{refreshError}</div>}
      {report && <Report report={report} onClose={() => setReport(null)} />}

      <section className="card !p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-steel-700 px-3 pt-3 sm:px-4">
          <div className="flex gap-1" role="tablist">
            {(
              [
                ["profiles", "Profili i šipke", profileHits.length],
                ["catalog", "Okov, oprema i ostalo", catalogHits.length],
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
          <input className="input mb-2 min-w-0 flex-1 py-1 sm:max-w-56" aria-label="Pretraži cenovnik" placeholder="Pretraži…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn-ghost mb-2 py-1" onClick={() => setEditing({ type: tab === "profiles" ? "profile" : "catalog" })}>
            + {tab === "profiles" ? "Dodaj profil" : "Dodaj stavku"}
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5 sm:flex-wrap sm:px-4">
          <Chip active={!current} onClick={() => setChip(null)} label="Sve" n={hits.length} />
          {[...groups.entries()].map(([g, rows]) => (
            <Chip key={g} active={current === g} onClick={() => setChip(g)} label={g} n={rows.length} />
          ))}
          {mine > 0 && <Chip active={current === MINE} onClick={() => setChip(MINE)} label="★ Moje" n={mine} />}
        </div>

        {shown.size === 0 ? (
          <div className="px-4 pb-6 text-sm text-steel-400">
            Nema rezultata{q && <> za „{query.trim()}“</>}.
            {otherHits > 0 && (
              <button className="ml-2 text-spark-400 hover:underline" onClick={() => switchTab(tab === "profiles" ? "catalog" : "profiles")}>
                {otherHits} u drugoj kartici →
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
            <span className="rounded border border-sky-700/60 bg-sky-950/40 px-1 text-[10px] text-sky-300">moje</span>
            <button className="text-xs text-steel-500 hover:text-spark-400" title="Izmeni ili obriši" onClick={onEdit}>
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
  return (
    <table className={`table-base md:min-w-[860px] ${stacked.table} max-md:px-3`}>
      <thead className={STICKY_HEAD}>
        <tr>
          <th className="pl-4">Materijal</th>
          <th className="text-right">kg/m</th>
          <th className="w-32 text-right">din/kg</th>
          <th className="w-36 text-right">Šipka</th>
          <th>Izvor</th>
          <th>Ažurirano</th>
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
                        <span className="md:hidden">
                          {!p.custom && " · "}
                          {number(p.weightKgPerM, 3)} kg/m
                        </span>
                      </div>
                    }
                  />
                  <td className="text-right font-mono text-steel-300 max-md:hidden">{number(p.weightKgPerM, 3)}</td>
                  <td data-label="din/kg" className={stacked.cell}>
                    <PriceInput kind="profile" id={p.id} value={p.price} digits={1} />
                  </td>
                  <td data-label="Šipka" className={stacked.cell}>
                    <PriceInput
                      kind="profile"
                      id={p.id}
                      value={p.price * kgPerBar}
                      digits={0}
                      toStored={(bar) => bar / kgPerBar}
                      suffix={`/ ${quantity(p.stockLengthMm / 1000)} m`}
                    />
                  </td>
                  <td data-label="Izvor" className={stacked.cell}>
                    <Source kind="profile" row={p} />
                  </td>
                  <td data-label="Ažurirano" className={stacked.cell}>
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
  return (
    <table className={`table-base md:min-w-[860px] ${stacked.table} max-md:px-3`}>
      <thead className={STICKY_HEAD}>
        <tr>
          <th className="pl-4">Stavka</th>
          <th>Jed.</th>
          <th className="w-36 text-right">Cena</th>
          <th>Izvor</th>
          <th>Ažurirano</th>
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
                  <td data-label={`Cena / ${c.unit}`} className={stacked.cell}>
                    <PriceInput kind="catalog" id={c.id} value={c.price} digits={0} />
                  </td>
                  <td data-label="Izvor" className={stacked.cell}>
                    <Source kind="catalog" row={c} />
                  </td>
                  <td data-label="Ažurirano" className={stacked.cell}>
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
 * Price field that saves on Enter or when it loses focus. The server re-renders the list after
 * saving, and the new value resets the field through `key`.
 */
function PriceInput(props: { kind: PriceKind; id: number; value: number; digits: number; toStored?: (v: number) => number; suffix?: string }) {
  const shown = round(props.value, props.digits);
  return <PriceInputInner key={`${props.id}-${shown}`} {...props} shown={shown} />;
}

function PriceInputInner({
  kind,
  id,
  shown,
  toStored,
  suffix,
}: {
  kind: PriceKind;
  id: number;
  shown: number;
  toStored?: (v: number) => number;
  suffix?: string;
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
      const res = await reach(() => setPrice(kind, id, toStored ? toStored(v) : v));
      if ("error" in res) {
        setError(true);
        void showMessage({ title: "Cena nije sačuvana", message: res.error });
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
        aria-label="Cena"
      />
      {suffix && <span className="w-10 text-[11px] whitespace-nowrap text-steel-500">{suffix}</span>}
    </div>
  );
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

const SOURCE_LABELS = { shop: "prodavnica", manual: "ručno", estimate: "procena" } as const;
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
            aria-label="Link do proizvoda"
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
            OK
          </button>
          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(false)}>
            ✕
          </button>
        </div>
        <span className="text-[11px] text-steel-500">{error ?? "Link do proizvoda u prodavnici. Prazno = bez povlačenja cene."}</span>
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
        <a
          href={row.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-steel-300 underline decoration-steel-600 hover:text-spark-400"
        >
          {host} ↗
        </a>
      ) : (
        <span className="text-xs text-steel-500">bez linka</span>
      )}
      <button className="text-xs text-steel-500 hover:text-spark-400" title="Izmeni link do proizvoda" onClick={() => setEditing(true)}>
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
      title={row.priceLocked ? "Zaključano – „Povuci cene“ ne menja ovu cenu. Klikni da otključaš." : "Zaključaj cenu da je „Povuci cene“ ne menja"}
      aria-pressed={row.priceLocked}
      onClick={() =>
        start(async () => {
          const res = await reach(() => setLocked(kind, row.id, !row.priceLocked));
          if (res && "error" in res) void showMessage({ title: "Nije sačuvano", message: res.error });
        })
      }
    >
      {row.priceLocked ? "🔒" : "🔓"}
    </button>
  );
}

const STATUS: Record<RefreshRow["status"], { label: string; style: string }> = {
  updated: { label: "promenjeno", style: "text-emerald-300" },
  unchanged: { label: "isto", style: "text-steel-400" },
  locked: { label: "zaključano", style: "text-spark-300" },
  suspicious: { label: "nije primenjeno", style: "text-amber-300" },
  failed: { label: "greška", style: "text-red-300" },
};

function Report({ report, onClose }: { report: RefreshReport; onClose: () => void }) {
  const count = (s: RefreshRow["status"]) => report.rows.filter((r) => r.status === s).length;
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? report.rows : report.rows.filter((r) => r.status !== "unchanged" && r.status !== "locked");
  const unit = (r: RefreshRow) => (r.kind === "profile" ? "din/kg" : "din");

  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <h2 className="card-title !mb-0">Rezultat povlačenja</h2>
        <span className="text-emerald-300">{count("updated")} promenjeno</span>
        <span className="text-steel-400">{count("unchanged")} isto</span>
        <span className="text-spark-300">{count("locked")} zaključano</span>
        {count("suspicious") > 0 && <span className="text-amber-300">{count("suspicious")} za proveru</span>}
        {count("failed") > 0 && <span className="text-red-300">{count("failed")} greška</span>}
        <span className="text-steel-500">{report.withoutLink} bez linka</span>
        <span className="ml-auto flex gap-2">
          <button className="btn btn-ghost py-1 text-xs" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Samo promene" : "Prikaži sve"}
          </button>
          <button className="btn btn-ghost py-1 text-xs" onClick={onClose}>
            Zatvori
          </button>
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-steel-400">Sve cene su iste kao u prodavnici.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[760px]">
            <thead>
              <tr>
                <th>Materijal</th>
                <th className="text-right">Bilo</th>
                <th className="text-right">Sada</th>
                <th>U prodavnici</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <ReportRow key={`${r.kind}-${r.id}`} row={r} unit={unit(r)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReportRow({ row, unit }: { row: RefreshRow; unit: string }) {
  const [applied, setApplied] = useState(false);
  const [pending, start] = useTransition();
  const digits = row.kind === "profile" ? 1 : 0;
  const diff = row.newPrice !== null ? row.newPrice / row.oldPrice - 1 : null;
  const st = STATUS[row.status];
  return (
    <tr>
      <td className="text-steel-100">{row.name}</td>
      <td className="text-right font-mono text-steel-400">
        {number(row.oldPrice, digits)} {unit}
      </td>
      <td className="text-right font-mono">
        {row.newPrice !== null ? (
          <>
            {number(row.newPrice, digits)} {unit}
            {diff !== null && Math.abs(diff) >= 0.0005 && (
              <span className={`ml-1.5 text-xs ${diff > 0 ? "text-red-300" : "text-emerald-300"}`}>
                {diff > 0 ? "+" : ""}
                {number(diff * 100, 1)} %
              </span>
            )}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="text-xs text-steel-400">{row.shopName ? `${row.shopName} · ${money(row.shopPrice ?? 0)}` : "—"}</td>
      <td className={`text-xs ${st.style}`}>
        {applied ? "primenjeno" : st.label}
        {row.note && !applied && <span className="ml-1 text-steel-500">({row.note})</span>}
        {row.status === "suspicious" && row.newPrice !== null && !applied && (
          <button
            className="btn btn-ghost ml-2 px-2 py-0.5 text-xs"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await reach(() => setPrice(row.kind, row.id, row.newPrice!, "shop"));
                if ("error" in res) void showMessage({ title: "Cena nije sačuvana", message: res.error });
                else setApplied(true);
              })
            }
          >
            Primeni ipak
          </button>
        )}
      </td>
    </tr>
  );
}
