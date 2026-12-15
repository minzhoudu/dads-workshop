"use client";

import type { KeyboardEvent, MouseEvent } from "react";
import { pickPosition, twinNote, type Position, type StockPlan } from "@/lib/cutlist";
import { isTextField } from "@/lib/textField";
import { money, number, plural, quantity } from "@/lib/format";
import { panelMaterial, panelPurchases, panelRows, panelSize } from "@/lib/panels";
import type { MemberDraft, PanelDraft } from "@/lib/types";
import { assemblyRows, within, type AssemblyRow } from "@/lib/assembly";
import { PlateDrawing } from "@/components/sketch/PlateDrawing";
import { SheetLayouts } from "./SheetLayouts";

/** The end cuts of a position, e.g. "gerung 45° / 45° · unutra 920" or "kosi rez 45° / ravno · unutra 659". */
function cutLabel(p: Position): string {
  const [a, b] = p.angles;
  const ends = `${p.cutKind} ${number(a)}° / ${b > 0 ? `${number(b)}°` : "ravno"}`;
  return p.shortMm < p.lengthMm ? `${ends} · unutra ${number(p.shortMm)}` : ends;
}

/**
 * Cut list. Clicking a position selects its pieces on the drawing (Ctrl/Shift + click adds or removes
 * positions), and Backspace/Delete removes the selected pieces while the drawing is being edited.
 */
export function CutList({
  positions,
  panels,
  stock,
  highlight,
  onHighlight,
  currency,
  memberPos,
  selected,
  onSelect,
  canDelete,
  onDelete,
  members = [],
}: {
  positions: Position[];
  /** Plates on the frame, listed after the bars with the sheets to buy. */
  panels: PanelDraft[];
  stock: StockPlan[];
  highlight: number | null;
  onHighlight: (pos: number | null) => void;
  currency: string;
  /** Position number of each piece on the drawing. */
  memberPos: number[];
  selected: number[];
  onSelect: (sel: number[]) => void;
  canDelete: boolean;
  onDelete: () => void;
  /** The pieces on the drawing, for the list of assemblies. */
  members?: MemberDraft[];
}) {
  if (!positions.length && !panels.length) return null;
  const totalPieces = positions.reduce((s, p) => s + p.quantity, 0);
  const totalHoles = positions.reduce((s, p) => s + p.quantity * p.holeCount, 0);
  const totalKg = positions.reduce((s, p) => s + p.weightKg, 0);
  /** Positions with at least one selected piece, and how many of their pieces are selected. */
  const selCount = new Map<number, number>();
  for (const i of selected) {
    const pos = memberPos[i];
    if (pos != null) selCount.set(pos, (selCount.get(pos) ?? 0) + 1);
  }

  function pick(pos: number, e: MouseEvent) {
    onSelect(pickPosition(memberPos, selected, pos, e.ctrlKey || e.metaKey || e.shiftKey));
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (isTextField(e.target)) return;
    if (e.key === "Escape") onSelect([]);
    else if ((e.key === "Backspace" || e.key === "Delete") && canDelete && selected.length) {
      e.preventDefault();
      onDelete();
    }
  }

  return (
    <section className="card outline-none" tabIndex={-1} onKeyDown={onKeyDown}>
      <h2 className="card-title">
        Krojna lista
        {positions.length > 0 && (
          <span className="font-normal normal-case tracking-normal text-steel-400">
            · {totalPieces} kom · {number(totalKg, 1)} kg čelika
            {totalHoles > 0 && ` · ${totalHoles} ${plural(totalHoles, "rupa", "rupe", "rupa")}`}
          </span>
        )}
      </h2>
      {positions.length > 0 && (
        <>
          <p className="mb-3 text-xs text-steel-400">
            Klik na poziciju označava njene delove na modelu i na crtežu, Ctrl + klik dodaje još pozicija.{" "}
            {selected.length > 0 &&
              (canDelete ? (
                <span className="text-steel-300">Backspace ili Delete briše izabrane delove ({selected.length}).</span>
              ) : (
                <span>Za brisanje uključi ✎ Uredi.</span>
              ))}
          </p>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-12">Poz.</th>
                  <th>Deo</th>
                  <th className="max-sm:hidden">Profil</th>
                  <th className="text-right">Dužina</th>
                  <th className="text-right">Kom</th>
                  {/* On a phone the totals stay in the heading, so the table fits without scrolling sideways. */}
                  <th className="text-right max-sm:hidden">Ukupno</th>
                  <th className="text-right max-sm:hidden">Masa</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <tr
                    key={p.no}
                    onMouseEnter={() => onHighlight(p.no)}
                    onMouseLeave={() => onHighlight(null)}
                    onClick={(e) => pick(p.no, e)}
                    className={`cursor-pointer select-none ${
                      selCount.has(p.no) ? "bg-spark-500/25" : highlight === p.no ? "bg-spark-500/15" : "hover:bg-steel-850"
                    }`}
                  >
                    <td className={selCount.has(p.no) ? "shadow-[inset_3px_0_0_#ff8a3d]" : undefined}>
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-sky-300/50 bg-[#0c3a66] text-xs font-semibold text-sky-50">
                        {p.no}
                      </span>
                    </td>
                    <td className="text-steel-200">
                      {p.labels.join(", ")}
                      <div className="text-xs text-steel-400 sm:hidden">{p.profile.name}</div>
                      {p.twin && <div className="text-xs text-amber-300">{twinNote(p)}: isto, ali kao u ogledalu</div>}
                      {p.holes && (
                        <div className="text-xs text-sky-300" title="Rupe u svakom komadu ove pozicije: broj × prečnik (mesta od kraja komada)">
                          Rupe: {p.holes}
                        </div>
                      )}
                    </td>
                    <td className="text-steel-300 max-sm:hidden">{p.profile.name}</td>
                    <td className="text-right whitespace-nowrap">
                      <div className="font-mono font-semibold tabular-nums">{number(p.lengthMm)} mm</div>
                      {p.angles[0] > 0 && (
                        <div className="text-xs text-spark-300" title="Ugao testere od pravog reza na svakom kraju; dužina gore je mera na dužoj (spoljnoj) ivici">
                          {cutLabel(p)}
                        </div>
                      )}
                    </td>
                    <td className="text-right tabular-nums">
                      {selCount.has(p.no) && selCount.get(p.no)! < p.quantity ? (
                        <span title="Izabrano / ukupno">
                          <span className="text-spark-300">{selCount.get(p.no)}</span>/{p.quantity}
                        </span>
                      ) : (
                        p.quantity
                      )}
                    </td>
                    <td className="text-right text-steel-300 tabular-nums max-sm:hidden">{number((p.lengthMm * p.quantity) / 1000, 2)} m</td>
                    <td className="text-right text-steel-300 tabular-nums max-sm:hidden">{number(p.weightKg, 1)} kg</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AssemblyList members={members} panels={panels} positions={positions} memberPos={memberPos} selected={selected} onSelect={onSelect} />

      {panels.length > 0 && <PanelCutList panels={panels} />}

      {stock.length > 0 && <h3 className="mt-6 mb-3 text-xs font-semibold uppercase tracking-widest text-steel-400">Nabavka šipki i plan sečenja</h3>}
      <div className="space-y-4">
        {stock.map((s) => {
          const barCost = (s.profile.stockLengthMm / 1000) * s.profile.weightKgPerM * s.profile.pricePerKg;
          return (
            <div key={s.profile.code}>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{s.profile.name}</span>
                <span className="text-steel-300">
                  <b className="text-spark-300">
                    {s.barsNeeded} {plural(s.barsNeeded, "šipka", "šipke", "šipki")}
                  </b>{" "}
                  × {quantity(s.profile.stockLengthMm / 1000)} m · {money(barCost, currency)}/šipka · iskorišćenost {number(s.utilization * 100)}%
                </span>
              </div>
              <div className="space-y-1">
                {s.bars.map((bar, i) => (
                  <div key={i} className="flex h-5 overflow-hidden rounded-sm bg-steel-800" title={`Šipka ${i + 1}`}>
                    {bar.map(({ lengthMm: len, no, spliced }, j) => {
                      const pos = positions.find((p) => p.no === no);
                      return (
                        <div
                          key={j}
                          onMouseEnter={() => pos && onHighlight(pos.no)}
                          onMouseLeave={() => onHighlight(null)}
                          onClick={(e) => pos && pick(pos.no, e)}
                          className={`flex cursor-pointer items-center justify-center overflow-hidden border-r-2 border-steel-950 text-[10px] font-medium whitespace-nowrap select-none ${
                            !pos
                              ? "bg-sky-800/80 text-sky-50"
                              : highlight === pos.no || selCount.get(pos.no) === pos.quantity
                                ? "bg-spark-500 text-steel-950"
                                : selCount.has(pos.no)
                                  ? "bg-spark-500/45 text-sky-50"
                                  : "bg-sky-800/80 text-sky-50"
                          }`}
                          style={{ width: `${(len / s.profile.stockLengthMm) * 100}%` }}
                        >
                          {len}
                          {spliced && " (nastavak)"}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {s.oversize.length > 0 && (
                <p className="mt-1 text-xs text-amber-400">
                  Delovi duži od šipke (moraju se nastavljati): {s.oversize.map((l) => `${number(l)} mm`).join(", ")}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Plates cut from sheets: equal plates in one row, then how many sheets of each material to buy. */
function PanelCutList({ panels }: { panels: PanelDraft[] }) {
  const rows = panelRows(panels);
  const buy = panelPurchases(panels);
  return (
    <>
      <h3 className="mt-6 mb-3 text-xs font-semibold uppercase tracking-widest text-steel-400">Ploče (lim, drvo, polikarbonat)</h3>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Ploča</th>
              <th className="max-sm:hidden">Materijal</th>
              <th className="text-right">Mera</th>
              <th className="text-right">Kom</th>
              <th className="text-right max-sm:hidden">Površina</th>
              <th className="text-right max-sm:hidden">Masa</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={k}>
                <td className="text-steel-200">
                  <div className="flex items-center gap-2">
                    {r.note && <PanelThumb panel={panels[r.indices[0]]} />}
                    <div>
                      {r.names.join(", ") || "Ploča"}
                      {r.note && <div className="text-xs text-steel-400">{r.note}</div>}
                      <div className="text-xs text-steel-400 sm:hidden">{r.label}</div>
                    </div>
                  </div>
                </td>
                <td className="text-steel-300 max-sm:hidden">{r.label}</td>
                <td className="text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                  {number(r.w)} × {number(r.h)} mm
                </td>
                <td className="text-right tabular-nums">{r.count}</td>
                <td className="text-right text-steel-300 tabular-nums max-sm:hidden">{number(r.areaM2, 2)} m²</td>
                <td className="text-right text-steel-300 tabular-nums max-sm:hidden">{number(r.kg, 1)} kg</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-2 space-y-0.5 text-sm text-steel-300">
        {buy.map((b) => {
          const m = panelMaterial(b.catalogCode);
          return (
            <li key={b.catalogCode}>
              {m.label}:{" "}
              {b.quantity > 0 && (
                <>
                  <b className="text-spark-300">{m.sheet ? `${b.quantity} ${plural(b.quantity, "tabla", "table", "tabli")}` : `${number(b.quantity, 1)} m²`}</b>
                  {m.sheet && ` × ${number(m.sheet[0])}×${number(m.sheet[1])} mm`}
                </>
              )}
              {b.quantity > 0 && b.cutM2 > 0 && " + "}
              {b.cutM2 > 0 && (
                <>
                  <b className="text-spark-300">{number(b.cutM2, 2)} m²</b> za manje delove (iz ostatka ili kupljenog komada)
                </>
              )}
            </li>
          );
        })}
      </ul>
      {buy.some((b) => panelMaterial(b.catalogCode).sheet) && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-steel-300 hover:text-steel-100">Raspored na tabli</summary>
          <div className="mt-2">
            <SheetLayouts panels={panels} />
          </div>
        </details>
      )}
    </>
  );
}

/** A cut plate's shape, small, beside its row. */
function PanelThumb({ panel }: { panel: PanelDraft }) {
  if (!panel.cut) return null;
  const { w, h } = panelSize(panel);
  return <PlateDrawing cut={panel.cut} w={w} h={h} mode="thumb" className="h-10 w-10 shrink-0" />;
}

/**
 * The assemblies ("sklopovi") welded from the positions above: identical ones counted together, with
 * what one of them is made of. A click selects them on the drawing.
 */
function AssemblyList({
  members,
  panels,
  positions,
  memberPos,
  selected,
  onSelect,
}: {
  members: MemberDraft[];
  panels: PanelDraft[];
  positions: Position[];
  memberPos: number[];
  selected: number[];
  onSelect: (sel: number[]) => void;
}) {
  const byNo = new Map(positions.map((p) => [p.no, p]));
  const rows = assemblyRows(members, panels, memberPos, (no) => {
    const p = byNo.get(no);
    return p ? p.weightKg / p.quantity : 0;
  });
  if (!rows.length) return null;
  const selSet = new Set(selected);
  const piecesOf = (r: AssemblyRow) => members.flatMap((m, i) => (r.paths.some((path) => within(m.assembly, path)) ? [i] : []));
  return (
    <>
      <h3 className="mt-6 mb-3 text-xs font-semibold uppercase tracking-widest text-steel-400">Sklopovi (vare se kao celina)</h3>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Sklop</th>
              <th className="text-right">Kom</th>
              <th>Jedan sklop se sastoji od</th>
              <th className="text-right max-sm:hidden">Masa (1 kom)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const idx = piecesOf(r);
              const on = idx.length > 0 && idx.every((i) => selSet.has(i));
              return (
                <tr key={r.paths[0]} onClick={() => onSelect(idx)} className={`cursor-pointer select-none ${on ? "bg-spark-500/25" : "hover:bg-steel-850"}`}>
                  <td className="font-semibold text-steel-100">{r.names.join(", ")}</td>
                  <td className="text-right tabular-nums">{r.quantity}</td>
                  <td className="text-steel-300">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {r.parts.map((p) => (
                        <span key={p.no} className="inline-flex items-center gap-1 whitespace-nowrap">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-sky-300/50 bg-[#0c3a66] text-[11px] font-semibold text-sky-50">{p.no}</span>
                          <span className="tabular-nums">× {p.quantity}</span>
                        </span>
                      ))}
                      {r.subs.map((x) => (
                        <span key={x.name} className="whitespace-nowrap">
                          „{x.name}“ × {x.quantity}
                        </span>
                      ))}
                      {r.plates > 0 && <span className="whitespace-nowrap text-steel-400">+ {r.plates} {plural(r.plates, "ploča", "ploče", "ploča")}</span>}
                    </span>
                  </td>
                  <td className="text-right text-steel-300 tabular-nums max-sm:hidden">{number(r.weightKg, 1)} kg</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
