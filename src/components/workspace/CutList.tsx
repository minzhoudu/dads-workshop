"use client";

import type { Position, StockPlan } from "@/lib/cutlist";
import { money, number } from "@/lib/format";

export function CutList({
  positions,
  stock,
  highlight,
  onHighlight,
  currency,
}: {
  positions: Position[];
  stock: StockPlan[];
  highlight: number | null;
  onHighlight: (pos: number | null) => void;
  currency: string;
}) {
  if (!positions.length) return null;
  const totalPieces = positions.reduce((s, p) => s + p.quantity, 0);
  const totalKg = positions.reduce((s, p) => s + p.weightKg, 0);

  return (
    <section className="card">
      <h2 className="card-title">
        Krojna lista
        <span className="font-normal normal-case tracking-normal text-steel-400">
          · {totalPieces} kom · {number(totalKg, 1)} kg čelika
        </span>
      </h2>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th className="w-12">Poz.</th>
              <th>Deo</th>
              <th>Profil</th>
              <th className="text-right">Dužina</th>
              <th className="text-right">Kom</th>
              <th className="text-right">Ukupno</th>
              <th className="text-right">Masa</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr
                key={p.no}
                onMouseEnter={() => onHighlight(p.no)}
                onMouseLeave={() => onHighlight(null)}
                className={highlight === p.no ? "bg-spark-500/15" : "hover:bg-steel-850"}
              >
                <td>
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-sky-300/50 bg-[#0c3a66] text-xs font-semibold text-sky-50">
                    {p.no}
                  </span>
                </td>
                <td className="text-steel-200">{p.labels.join(", ")}</td>
                <td className="text-steel-300">{p.profile.name}</td>
                <td className="text-right font-mono tabular-nums font-semibold">{number(p.lengthMm)} mm</td>
                <td className="text-right tabular-nums">{p.quantity}</td>
                <td className="text-right tabular-nums text-steel-300">{number((p.lengthMm * p.quantity) / 1000, 2)} m</td>
                <td className="text-right tabular-nums text-steel-300">{number(p.weightKg, 1)} kg</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-6 mb-3 text-xs font-semibold uppercase tracking-widest text-steel-400">Nabavka šipki i plan sečenja</h3>
      <div className="space-y-4">
        {stock.map((s) => {
          const barCost = (s.profile.stockLengthMm / 1000) * s.profile.weightKgPerM * s.profile.pricePerKg;
          return (
            <div key={s.profile.code}>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{s.profile.name}</span>
                <span className="text-steel-300">
                  <b className="text-spark-300">{s.barsNeeded} šipki</b> × {number(s.profile.stockLengthMm / 1000)} m ·{" "}
                  {money(barCost, currency)}/šipka · iskorišćenost {number(s.utilization * 100)}%
                </span>
              </div>
              <div className="space-y-1">
                {s.bars.map((bar, i) => (
                  <div key={i} className="flex h-5 overflow-hidden rounded-sm bg-steel-800" title={`Šipka ${i + 1}`}>
                    {bar.map((len, j) => {
                      const pos = positions.find((p) => p.profile.code === s.profile.code && p.lengthMm === len);
                      return (
                        <div
                          key={j}
                          onMouseEnter={() => pos && onHighlight(pos.no)}
                          onMouseLeave={() => onHighlight(null)}
                          className={`flex items-center justify-center overflow-hidden border-r-2 border-steel-950 text-[10px] font-medium whitespace-nowrap ${
                            pos && highlight === pos.no ? "bg-spark-500 text-steel-950" : "bg-sky-800/80 text-sky-50"
                          }`}
                          style={{ width: `${(len / s.profile.stockLengthMm) * 100}%` }}
                        >
                          {len}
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
