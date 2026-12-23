"use client";

import { usePrefs } from "@/lib/i18n/client";
import { tr, tx } from "@/lib/i18n";
import { useState, useTransition } from "react";
import { applyAnyway, refreshPrices, type RefreshReport, type RefreshRow } from "@/app/admin/price-actions";
import { BusyLabel } from "@/components/ui/Spinner";
import { showMessage } from "@/components/ui/dialogs";
import { money, number, plural } from "@/lib/format";
import { reach } from "@/lib/reach";

/** Reads the shop's prices for everybody and shows what came of it. */
export function PriceRefresh({ linked, last }: { linked: number; last: string | null }) {
  usePrefs();
  const [report, setReport] = useState<RefreshReport | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  /** How many entries the running refresh has got through. */
  const [checked, setChecked] = useState(0);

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
          setRefreshError(rows.length ? tr("Povlačenje je prekinuto. {0} Cene nađene do tada su sačuvane.", part.error) : part.error);
          break;
        }
        rows.push(...part.rows);
        setReport({ ...part, rows: [...rows] });
        setChecked(rows.length);
        if (!part.left) break;
        if (!part.rows.length) {
          setRefreshError(
            tr(
              "Prodavnica sporo odgovara, pa {0} {1}. Pokušaj ponovo kasnije.",
              part.left,
              plural(part.left, "cena nije proverena", "cene nisu proverene", "cena nije provereno"),
            ),
          );
          break;
        }
      }
    });
  }

  return (
    <div className="space-y-4">
      <section className="card">
        <h2 className="card-title">{tr("Cene iz prodavnice")}</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button className="btn btn-primary py-1.5" onClick={refresh} disabled={refreshing || linked === 0}>
            <BusyLabel busy={refreshing} label={checked ? tr("Povlačim cene… {0} od {1}", checked, linked) : tr("Povlačim cene… (do ~1 min)")}>
              {tr("⟳ Povuci trenutne cene")}
            </BusyLabel>
          </button>
          <p className="min-w-60 flex-1 text-xs text-steel-400">
            {tr(
              "Iz prodavnice Čelik Soko (sa PDV-om), za sve korisnike i za nove naloge: {0} {1} sa linkom. Zaključane cene 🔒 kod korisnika se ne menjaju. Poslednje povlačenje: {2}.",
              linked,
              plural(linked, "stavka", "stavke", "stavki"),
              last ?? tr("nije ga bilo u poslednjih 90 dana"),
            )}
          </p>
        </div>
      </section>
      {refreshError && <div className="rounded-lg border border-red-900/70 bg-red-950/40 px-4 py-3 text-sm text-red-300">{refreshError}</div>}
      {report && <Report report={report} onClose={() => setReport(null)} />}
    </div>
  );
}

const STATUS: Record<RefreshRow["status"], { label: string; style: string }> = {
  updated: {
    get label() {
      return tr("promenjeno");
    },
    style: "text-emerald-300",
  },
  unchanged: {
    get label() {
      return tr("isto");
    },
    style: "text-steel-400",
  },
  suspicious: {
    get label() {
      return tr("nije primenjeno");
    },
    style: "text-amber-300",
  },
  failed: {
    get label() {
      return tr("greška");
    },
    style: "text-red-300",
  },
};

function Report({ report, onClose }: { report: RefreshReport; onClose: () => void }) {
  const count = (s: RefreshRow["status"]) => report.rows.filter((r) => r.status === s).length;
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? report.rows : report.rows.filter((r) => r.status !== "unchanged");
  const unit = (r: RefreshRow) => (r.kind === "profile" ? "din/kg" : "din");

  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <h2 className="card-title !mb-0">{tr("Rezultat povlačenja")}</h2>
        <span className="text-emerald-300">{tr("{0} promenjeno", count("updated"))}</span>
        <span className="text-steel-400">{tr("{0} isto", count("unchanged"))}</span>
        {count("suspicious") > 0 && <span className="text-amber-300">{tr("{0} za proveru", count("suspicious"))}</span>}
        {count("failed") > 0 && <span className="text-red-300">{tr("{0} greška", count("failed"))}</span>}
        <span className="text-steel-500">{tr("{0} bez linka", report.withoutLink)}</span>
        <span className="ml-auto flex gap-2">
          <button className="btn btn-ghost py-1 text-xs" onClick={() => setShowAll(!showAll)}>
            {showAll ? tr("Samo promene") : tr("Prikaži sve")}
          </button>
          <button className="btn btn-ghost py-1 text-xs" onClick={onClose}>
            {tr("Zatvori")}
          </button>
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-steel-400">{tr("Sve cene su iste kao u prodavnici.")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[760px]">
            <thead>
              <tr>
                <th>{tr("Materijal")}</th>
                <th className="text-right">{tr("Bilo")}</th>
                <th className="text-right">{tr("Sada")}</th>
                <th>{tr("U prodavnici")}</th>
                <th>{tr("Status")}</th>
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
        {applied ? tr("primenjeno") : st.label}
        {row.note && !applied && <span className="ml-1 text-steel-500">({tx(row.note)})</span>}
        {row.status === "suspicious" && row.newPrice !== null && !applied && (
          <button
            className="btn btn-ghost ml-2 px-2 py-0.5 text-xs"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await reach(() => applyAnyway(row.kind, row.id, row.shopPrice!, row.barLengthM ?? null));
                if ("error" in res) void showMessage({ title: tr("Cena nije sačuvana"), message: res.error });
                else setApplied(true);
              })
            }
          >
            {tr("Primeni ipak")}
          </button>
        )}
      </td>
    </tr>
  );
}
