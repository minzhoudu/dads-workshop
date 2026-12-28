import { tr } from "@/lib/i18n";
import { plural, toUnit } from "@/lib/format";
import { panelArea, panelLayouts, panelMaterial, panelSize } from "@/lib/panels";
import { outlinePoints, type Pt } from "@/lib/plates";
import type { PanelDraft } from "@/lib/types";

const COLORS = {
  dark: {
    sheet: "#0d1b2a",
    sheetStroke: "#5b7690",
    part: "rgba(124,196,255,0.18)",
    partStroke: "#7cc4ff",
    split: "rgba(255,178,125,0.2)",
    text: "#e6eef5",
    hole: "#0d1b2a",
  },
  paper: { sheet: "#ffffff", sheetStroke: "#111827", part: "#e5e7eb", partStroke: "#111827", split: "#fde68a", text: "#111827", hole: "#ffffff" },
};

/**
 * How the plates are cut from whole sheets: one drawing per sheet with every part in its place (a cut
 * plate by its real outline, a plate bigger than a sheet as its sheet-sized parts), and how much of
 * the sheets is used.
 */
export function SheetLayouts({ panels, paper = false }: { panels: PanelDraft[]; paper?: boolean }) {
  const layouts = panelLayouts(panels);
  if (!layouts.length) return null;
  const c = paper ? COLORS.paper : COLORS.dark;
  return (
    <div className="space-y-4">
      {layouts.map((l) => {
        const [SW, SH] = l.sheet;
        const mat = panelMaterial(l.material);
        const used = l.sheets.flat().filter((q, k, all) => all.findIndex((x) => x.panel === q.panel) === k);
        const area = used.reduce((s, q) => s + panelArea(panels[q.panel]).areaM2, 0);
        const pct = Math.round((area / ((l.sheets.length * SW * SH) / 1e6)) * 100);
        const fs = SW / 45;
        return (
          <section key={l.material} className="break-inside-avoid">
            <div className={`mb-1.5 text-sm ${paper ? "font-semibold" : "text-steel-200"}`}>
              {tr(
                "{0}, tabla {1}×{2} mm: raspored na {3} {4}",
                mat.label,
                toUnit(SW),
                toUnit(SH),
                l.sheets.length,
                plural(l.sheets.length, "tabli", "table", "tabli"),
              )}
              <span className={paper ? "font-normal text-gray-600" : "text-steel-400"}> {tr("· iskorišćeno oko {0}%", pct)}</span>
            </div>
            <div className={`grid gap-3 ${paper ? "grid-cols-2" : "sm:grid-cols-2"}`}>
              {l.sheets.map((parts, s) => (
                <figure key={s}>
                  <svg viewBox={`${-fs} ${-fs} ${SW + 2 * fs} ${SH + 2 * fs}`} className="block h-auto w-full" role="img" aria-label={tr("Tabla {0}", s + 1)}>
                    <rect x={0} y={0} width={SW} height={SH} fill={c.sheet} stroke={c.sheetStroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    {parts.map((q, k) => {
                      const p = panels[q.panel];
                      const { w, h } = panelSize(p);
                      const shaped = !!p.cut && !q.split;
                      // Plate point (y up) to sheet point (y down): laid as drawn, or turned a quarter.
                      const at = ([x, y]: Pt): Pt => (q.turned ? [q.x + y, q.y + x] : [q.x + x, q.y + h - y]);
                      const holes = shaped
                        ? (p.cut?.holes ?? []).map((x) => {
                            const [hx, hy] = at([x.x, x.y]);
                            return `M${hx + x.d / 2},${hy}a${x.d / 2},${x.d / 2} 0 1 0 ${-x.d},0a${x.d / 2},${x.d / 2} 0 1 0 ${x.d},0Z`;
                          })
                        : [];
                      const d = shaped
                        ? `M${outlinePoints(p.cut, w, h)
                            .map((pt) => at(pt).join(","))
                            .join("L")}Z${holes.join("")}`
                        : `M${q.x},${q.y}h${q.w}v${q.h}h${-q.w}Z`;
                      const name = `${p.label || tr("Ploča")}${q.split ? " (deo)" : ""}`;
                      // As big as fits in the part, up to the sheet's own text size.
                      const size = Math.min(fs, Math.min(q.w, q.h) / 3, (q.w * 0.9) / (name.length * 0.6));
                      return (
                        <g key={k}>
                          <path
                            d={d}
                            fillRule="evenodd"
                            fill={q.split ? c.split : c.part}
                            stroke={c.partStroke}
                            strokeWidth={1}
                            vectorEffect="non-scaling-stroke"
                          />
                          {size > fs * 0.3 && (
                            <text x={q.x + q.w / 2} y={q.y + q.h / 2} fontSize={size} textAnchor="middle" dominantBaseline="middle" fill={c.text}>
                              {name}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                  <figcaption className={`mt-0.5 text-xs ${paper ? "text-gray-600" : "text-steel-400"}`}>
                    {tr("Tabla {0}: {1} {2}", s + 1, parts.length, plural(parts.length, "komad", "komada", "komada"))}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
