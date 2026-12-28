"use client";

import { tr } from "@/lib/i18n";
import type { ReactNode } from "react";
import { distance } from "@/lib/geometry";
import { toUnit } from "@/lib/format";
import { endWord } from "@/lib/holes";
import type { Hole, MemberDraft, ProfileLite } from "@/lib/types";

/** Something drawn on the bar: a hole (a circle) or a piece of hardware (a square), `d` mm across. */
export interface Spot {
  key: string;
  /** mm from end A. */
  at: number;
  /** mm across the face from its middle. */
  off?: number;
  d: number;
  shape: "hole" | "box";
  /** Not in the drawing yet: drawn in orange. */
  fresh?: boolean;
  /** The one being changed. */
  picked?: boolean;
  /** Misses the profile. */
  bad?: boolean;
  /** For a piece of hardware on a face, how far it is turned (0 lies along the bar): a mark shows which way it points. */
  turn?: number;
  title?: string;
  onPick?: () => void;
}

const W = 640;
const X0 = 34;
const X1 = W - 34;

/**
 * The bar seen from one side, as on a drawing: what is on that side, the new things in orange, and the
 * distances between them along the bar. Across the bar it is drawn larger than along it, so small things
 * can be seen on a long bar; the distances are written in mm.
 */
export function BarPreview({
  m,
  profile,
  axis,
  spots,
  caption,
  legend,
}: {
  m: MemberDraft;
  profile: ProfileLite | undefined;
  /** The section axis it is looked along (as a hole's): "x" shows the smaller face, "y" the larger. */
  axis: Hole["axis"];
  spots: Spot[];
  caption: string;
  legend: ReactNode;
}) {
  const len = distance(m.a, m.b);
  if (len < 1) return null;
  const big = profile ? Math.max(profile.widthMm, profile.heightMm) : 40;
  const small = profile ? Math.min(profile.widthMm, profile.heightMm) : 40;
  const face = axis === "x" ? small : big;
  const sx = (X1 - X0) / len;
  const bh = Math.max(26, Math.min(64, face * sx));
  const ky = bh / face;
  const cy = 46;
  const x = (at: number) => X0 + at * sx;
  const y = (s: Spot) => cy - (s.off ?? 0) * ky;
  const size = (s: Spot) => Math.max(3, Math.min(bh / 2 - 2, (s.d / 2) * ky));
  const stroke = (s: Spot) => (s.bad ? "#f87171" : s.fresh ? "#ff8a3d" : s.picked ? "#ffb26b" : "#c6d0d6");
  const marks = [...new Set([0, ...spots.map((s) => s.at), len].map((v) => Math.round(v * 10) / 10))].sort((a, b) => a - b);
  const dimY = cy + bh / 2 + 22;
  return (
    <div className="rounded-lg border border-steel-700 bg-steel-950/70 p-2">
      <svg viewBox={`0 0 ${W} ${dimY + 20}`} className="w-full" role="img" aria-label={tr("Šipka")}>
        <text x={X0} y={14} className="fill-steel-400 text-[11px]">
          {tr("A · {0}", endWord(m, "a"))}
        </text>
        <text x={X1} y={14} textAnchor="end" className="fill-steel-400 text-[11px]">
          {tr("{0} · B", endWord(m, "b"))}
        </text>
        <text x={W / 2} y={14} textAnchor="middle" className="fill-steel-300 font-mono text-[11px]">
          {tr("{0} mm", toUnit(len))}
        </text>
        <rect x={X0} y={cy - bh / 2} width={X1 - X0} height={bh} rx={2} fill="#3b4650" stroke="#75838d" />
        <line x1={X0} y1={cy} x2={X1} y2={cy} stroke="#75838d" strokeDasharray="6 4" strokeWidth={0.6} />
        {/* What is there first, the new things over it. */}
        {[...spots.filter((s) => !s.fresh), ...spots.filter((s) => s.fresh)].map((s) => {
          const r = size(s);
          const common = {
            fill: s.fresh ? "rgba(255,138,61,0.3)" : s.shape === "hole" ? "#0e1215" : "#9aa7b0",
            stroke: stroke(s),
            strokeWidth: s.picked ? 2.5 : s.fresh ? 1.6 : 1.2,
            className: s.onPick ? "cursor-pointer" : undefined,
            onClick: s.onPick,
          };
          return s.shape === "hole" ? (
            <circle key={s.key} cx={x(s.at)} cy={y(s)} r={r} {...common}>
              {s.title && <title>{s.title}</title>}
            </circle>
          ) : (
            <g key={s.key}>
              <rect x={x(s.at) - r} y={y(s) - r} width={2 * r} height={2 * r} rx={2} {...common}>
                {s.title && <title>{s.title}</title>}
              </rect>
              {s.turn !== undefined && (
                <line
                  x1={x(s.at)}
                  y1={y(s)}
                  x2={x(s.at) + Math.cos((s.turn * Math.PI) / 180) * (r - 1)}
                  y2={y(s) - Math.sin((s.turn * Math.PI) / 180) * (r - 1)}
                  stroke={stroke(s)}
                  strokeWidth={2}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}
        <line x1={X0} y1={dimY} x2={X1} y2={dimY} stroke="#7dd3fc" strokeWidth={0.8} />
        {marks.map((v) => (
          <line key={`t${v}`} x1={x(v)} y1={dimY - 5} x2={x(v)} y2={dimY + 5} stroke="#7dd3fc" strokeWidth={0.8} />
        ))}
        {marks.slice(1).map((v, i) => {
          const a = marks[i];
          const wide = (v - a) * sx;
          // A short piece (the margin at an end) is written under the line, smaller.
          return wide >= 14 ? (
            <text
              key={`d${a}`}
              x={x((a + v) / 2)}
              y={wide >= 30 ? dimY - 4 : dimY + 14}
              textAnchor="middle"
              className={`fill-sky-200 font-mono ${wide >= 30 ? "text-[10px]" : "text-[9px]"}`}
            >
              {toUnit(v - a)}
            </text>
          ) : null;
        })}
      </svg>
      <div className="flex flex-wrap justify-between gap-x-3 px-1 text-[11px] text-steel-400">
        <span>{caption}</span>
        <span>{legend}</span>
      </div>
    </div>
  );
}
