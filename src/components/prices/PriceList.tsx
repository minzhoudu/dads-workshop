"use client";

import { useState, useTransition, type ReactNode } from "react";
import { refreshPrices, setLocked, setPrice, setSourceUrl, type PriceKind, type RefreshReport, type RefreshRow } from "@/app/cenovnik/actions";
import { KIND_LABELS, date, money, number } from "@/lib/format";
import type { ProfileKind } from "@/lib/types";
import { stacked } from "@/components/stackedTable";

interface Tracked {
  id: number;
  code: string;
  name: string;
  price: number;
  priceSource: "estimate" | "manual" | "shop";
  priceUpdatedAt: string | null;
  sourceUrl: string | null;
  priceLocked: boolean;
}

export interface ProfileRow extends Tracked {
  kind: ProfileKind;
  weightKgPerM: number;
  stockLengthMm: number;
}

export interface CatalogRow extends Tracked {
  category: string;
  unit: string;
}

/** Prices older than this get a warning colour. */
const STALE_DAYS = 60;

export function PriceList({ profiles, catalog }: { profiles: ProfileRow[]; catalog: CatalogRow[] }) {
  const [query, setQuery] = useState("");
  const [report, setReport] = useState<RefreshReport | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const q = query.trim().toLowerCase();
  const match = (r: { name: string; code: string }) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q);

  const all = [...profiles, ...catalog];
  const linked = all.filter((r) => r.sourceUrl && !r.priceLocked).length;
  const locked = all.filter((r) => r.priceLocked).length;

  function refresh() {
    setRefreshError(null);
    startRefresh(async () => {
      try {
        setReport(await refreshPrices());
      } catch (e) {
        setRefreshError(e instanceof Error ? e.message : "Povlačenje cena nije uspelo.");
      }
    });
  }

  const profileGroups = new Map<ProfileKind, ProfileRow[]>();
  for (const p of profiles.filter(match)) profileGroups.set(p.kind, [...(profileGroups.get(p.kind) ?? []), p]);
  const catalogGroups = new Map<string, CatalogRow[]>();
  for (const c of catalog.filter(match)) catalogGroups.set(c.category, [...(catalogGroups.get(c.category) ?? []), c]);

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center gap-4">
        <div className="min-w-64 flex-1">
          <button className="btn btn-primary" onClick={refresh} disabled={refreshing || linked === 0}>
            {refreshing ? "Povlačim cene… (do ~1 min)" : "⟳ Povuci trenutne cene"}
          </button>
          <p className="mt-2 text-xs text-steel-400">
            Izvor: Čelik Soko (celiksoko.rs), maloprodajne cene sa PDV-om. Proverava se {linked} {linked === 1 ? "stavka" : "stavki"} sa linkom
            {locked > 0 && <>, {locked} zaključanih se preskače</>}. Prodavnica traži pauzu između zahteva, pa povlačenje traje do minut.
          </p>
        </div>
        <input className="input max-w-64" placeholder="Pretraži materijal…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {refreshError && <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-4 py-3 text-sm text-red-300">{refreshError}</div>}
      {report && <Report report={report} onClose={() => setReport(null)} />}

      <section className="card md:overflow-x-auto">
        <h2 className="card-title">Profili i šipke · cena po kg</h2>
        <table className={`table-base md:min-w-[860px] ${stacked.table}`}>
          <thead className="max-md:hidden">
            <tr>
              <th>Materijal</th>
              <th className="text-right">kg/m</th>
              <th className="w-32 text-right">din/kg</th>
              <th className="w-36 text-right">Šipka</th>
              <th>Izvor</th>
              <th>Ažurirano</th>
              <th className="w-12 text-center">🔒</th>
            </tr>
          </thead>
          <tbody>
            {[...profileGroups.entries()].map(([kind, rows]) => (
              <Group key={kind} title={KIND_LABELS[kind]} cols={7}>
                {rows.map((p) => {
                  const kgPerBar = (p.weightKgPerM * p.stockLengthMm) / 1000;
                  return (
                    <tr key={p.id} className={`${p.priceLocked ? "bg-steel-850/60" : ""} ${stacked.row} max-md:grid-cols-2`}>
                      <td className={stacked.title}>
                        <div className="text-steel-100">{p.name}</div>
                        <div className="font-mono text-[11px] text-steel-500">
                          {p.code}
                          <span className="md:hidden"> · {number(p.weightKgPerM, 3)} kg/m</span>
                        </div>
                      </td>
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
                          suffix={`/ ${number(p.stockLengthMm / 1000)} m`}
                        />
                      </td>
                      <td data-label="Izvor" className={stacked.cell}>
                        <Source kind="profile" row={p} />
                      </td>
                      <td data-label="Ažurirano" className={stacked.cell}>
                        <Updated at={p.priceUpdatedAt} />
                      </td>
                      <td className={`text-center ${stacked.corner}`}>
                        <LockToggle kind="profile" row={p} />
                      </td>
                    </tr>
                  );
                })}
              </Group>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card md:overflow-x-auto">
        <h2 className="card-title">Okov, oprema i ostalo · cena po komadu</h2>
        <table className={`table-base md:min-w-[860px] ${stacked.table}`}>
          <thead className="max-md:hidden">
            <tr>
              <th>Stavka</th>
              <th>Jed.</th>
              <th className="w-36 text-right">Cena</th>
              <th>Izvor</th>
              <th>Ažurirano</th>
              <th className="w-12 text-center">🔒</th>
            </tr>
          </thead>
          <tbody>
            {[...catalogGroups.entries()].map(([category, rows]) => (
              <Group key={category} title={category} cols={6}>
                {rows.map((c) => (
                  <tr key={c.id} className={`${c.priceLocked ? "bg-steel-850/60" : ""} ${stacked.row} max-md:grid-cols-2`}>
                    <td className={`text-steel-100 ${stacked.title}`}>{c.name}</td>
                    <td className="text-steel-400 max-md:hidden">{c.unit}</td>
                    <td data-label={`Cena / ${c.unit}`} className={stacked.cell}>
                      <PriceInput kind="catalog" id={c.id} value={c.price} digits={0} />
                    </td>
                    <td data-label="Ažurirano" className={stacked.cell}>
                      <Updated at={c.priceUpdatedAt} />
                    </td>
                    <td data-label="Izvor" className={stacked.cell}>
                      <Source kind="catalog" row={c} />
                    </td>
                    <td className={`text-center ${stacked.corner}`}>
                      <LockToggle kind="catalog" row={c} />
                    </td>
                  </tr>
                ))}
              </Group>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Group({ title, cols, children }: { title: string; cols: number; children: ReactNode }) {
  return (
    <>
      <tr className="max-md:block">
        <td
          colSpan={cols}
          className="!border-b-steel-700 bg-steel-850 pt-3 text-xs font-semibold tracking-wide text-steel-300 uppercase max-md:block max-md:rounded max-md:py-2"
        >
          {title}
        </td>
      </tr>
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
  const [text, setText] = useState(String(shown));
  const [error, setError] = useState(false);
  const [saving, startSaving] = useTransition();

  function commit() {
    const v = Number(text.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) {
      setError(true);
      return;
    }
    setError(false);
    if (v === shown) return;
    startSaving(async () => {
      const res = await setPrice(kind, id, toStored ? toStored(v) : v);
      if ("error" in res) setError(true);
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
            setText(String(shown));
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
      const res = await setSourceUrl(kind, row.id, url);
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
      onClick={() => start(() => setLocked(kind, row.id, !row.priceLocked))}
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
                const res = await setPrice(row.kind, row.id, row.newPrice!, "shop");
                if (!("error" in res)) setApplied(true);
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
