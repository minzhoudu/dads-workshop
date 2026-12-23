"use client";

import { tr } from "@/lib/i18n";
import type { PointerEvent as ReactPointerEvent, Ref } from "react";
import { measure } from "@/lib/format";
import { cutPoints, outlinePoints } from "@/lib/plates";
import type { PlateCut } from "@/lib/types";

/** Colours of the drawing: on the dark editor, or on paper. */
const PALETTES = {
  dark: { fill: "rgba(148,180,210,0.16)", stroke: "#cfe3f5", dim: "#7cc4ff", text: "#e6eef5", hole: "#0b1620", handle: "#9fb6cc", sel: "#ff8a3d" },
  paper: { fill: "#f3f4f6", stroke: "#111827", dim: "#374151", text: "#111827", hole: "#ffffff", handle: "#6b7280", sel: "#111827" },
};

export interface PlateDrawingProps {
  cut: PlateCut;
  w: number;
  h: number;
  /** "edit": handles and dimensions on the dark editor; "paper": the shop drawing; "thumb": the shape alone. */
  mode: "edit" | "paper" | "thumb";
  className?: string;
  svgRef?: Ref<SVGSVGElement>;
  /** While dragging, the frame is kept from before so the drawing does not jump. */
  frame?: { w: number; h: number };
  selCorner?: number | null;
  selHole?: number | null;
  onCornerDown?: (i: number, e: ReactPointerEvent) => void;
  onHoleDown?: (k: number, e: ReactPointerEvent) => void;
  /** A double click on the edge after corner `i`, at plate point (x, y). */
  onEdgeDouble?: (i: number, x: number, y: number) => void;
  /** Text shown at a point while dragging. */
  live?: { x: number; y: number; text: string } | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const fmt = (v: number) => measure(v);

/**
 * A cut plate drawn flat, as on a workshop drawing: the outline with its rounded or bevelled corners,
 * the holes with centre marks, the overall size, the holes' places chained from the left and bottom
 * edges, and the corners' radii. The plate's y runs up the page.
 */
export function PlateDrawing({
  cut,
  w,
  h,
  mode,
  className,
  svgRef,
  frame,
  selCorner,
  selHole,
  onCornerDown,
  onHoleDown,
  onEdgeDouble,
  live,
}: PlateDrawingProps) {
  const pal = mode === "paper" ? PALETTES.paper : PALETTES.dark;
  const box = frame ?? { w, h };
  const size = Math.max(box.w, box.h, 10);
  const fs = Math.max(size * (mode === "paper" ? 0.056 : 0.042), 3);
  const dims = mode !== "thumb";
  const g = dims ? fs * 2.6 : size * 0.04;
  const Y = (y: number) => -y;
  const outline = outlinePoints(cut, w, h);
  const corners = cut.shape === "poly" ? cutPoints(cut, w, h) : [];
  const path =
    `M${outline.map(([x, y]) => `${x},${Y(y)}`).join("L")}Z` +
    cut.holes.map((x) => `M${x.x + x.d / 2},${Y(x.y)}a${x.d / 2},${x.d / 2} 0 1 0 ${-x.d},0a${x.d / 2},${x.d / 2} 0 1 0 ${x.d},0Z`).join("");
  const sw = mode === "thumb" ? 1.2 : 1.4;

  const xs = [...new Set(cut.holes.map((x) => r1(x.x)).filter((x) => x > 0.05 && x < w - 0.05))].sort((a, b) => a - b);
  const ys = [...new Set(cut.holes.map((x) => r1(x.y)).filter((y) => y > 0.05 && y < h - 0.05))].sort((a, b) => a - b);
  const chainX = xs.length ? [0, ...xs, w] : [];
  const chainY = ys.length ? [0, ...ys, h] : [];
  const vb = [-g * 2.2, -(box.h + g * (chainX.length ? 2.2 : 1.2)), box.w + g * (chainY.length ? 4.4 : 3.2), box.h + g * (chainX.length ? 4.4 : 3.4)];

  // One label per diameter: "4× Ø13" next to the first hole of that size.
  const byD = new Map<number, number[]>();
  cut.holes.forEach((x, k) => byD.set(x.d, [...(byD.get(x.d) ?? []), k]));
  const cx = w / 2;
  const cy = h / 2;

  return (
    <svg ref={svgRef} viewBox={vb.join(" ")} className={className} style={{ touchAction: "none" }} role="img" aria-label={tr("Crtež limenog dela")}>
      <path d={path} fill={pal.fill} fillRule="evenodd" stroke={pal.stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />

      {cut.holes.map((x, k) => {
        const on = selHole === k;
        const m = x.d / 2 + Math.min(x.d * 0.25, fs);
        return (
          <g key={`h${k}`}>
            {mode !== "thumb" && (
              <g stroke={on ? pal.sel : pal.dim} strokeWidth={0.8} vectorEffect="non-scaling-stroke" strokeDasharray="4 2" opacity={0.8}>
                <line x1={x.x - m} y1={Y(x.y)} x2={x.x + m} y2={Y(x.y)} vectorEffect="non-scaling-stroke" />
                <line x1={x.x} y1={Y(x.y) - m} x2={x.x} y2={Y(x.y) + m} vectorEffect="non-scaling-stroke" />
              </g>
            )}
            <circle
              cx={x.x}
              cy={Y(x.y)}
              r={x.d / 2}
              fill={mode === "edit" ? (on ? "rgba(255,138,61,0.35)" : "rgba(11,22,32,0.6)") : "none"}
              stroke={on ? pal.sel : pal.stroke}
              strokeWidth={on ? 2 : sw}
              vectorEffect="non-scaling-stroke"
              style={onHoleDown ? { cursor: "move" } : undefined}
              onPointerDown={onHoleDown ? (e) => onHoleDown(k, e) : undefined}
            />
          </g>
        );
      })}

      {onEdgeDouble &&
        corners.map((p, i) => {
          const q = corners[(i + 1) % corners.length];
          return (
            <line
              key={`e${i}`}
              x1={p.x}
              y1={Y(p.y)}
              x2={q.x}
              y2={Y(q.y)}
              stroke="transparent"
              strokeWidth={14}
              vectorEffect="non-scaling-stroke"
              style={{ cursor: "copy" }}
              onDoubleClick={(e) => {
                const svg = (e.currentTarget as SVGLineElement).ownerSVGElement;
                const ctm = svg?.getScreenCTM();
                if (!svg || !ctm) return;
                const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
                onEdgeDouble(i, pt.x, -pt.y);
              }}
            >
              <title>{tr("Dupli klik dodaje teme")}</title>
            </line>
          );
        })}

      {dims && (
        <g fill={pal.text} fontSize={fs} fontFamily="ui-monospace, monospace">
          {/* overall size */}
          {cut.shape === "circle" ? (
            <DimH x1={0} x2={w} y={-g} fs={fs} label={`Ø${fmt(w)}`} color={pal.dim} />
          ) : (
            <>
              <DimH x1={0} x2={w} y={-g} fs={fs} label={fmt(w)} color={pal.dim} />
              <DimV y1={0} y2={h} x={-g} fs={fs} label={fmt(h)} color={pal.dim} />
            </>
          )}
          {/* the holes' places, chained from the left and bottom edges */}
          {chainX
            .slice(1)
            .map((x, k) =>
              x - chainX[k] > 0.05 ? <DimH key={`cx${k}`} x1={chainX[k]} x2={x} y={h + g} fs={fs * 0.85} label={fmt(x - chainX[k])} color={pal.dim} /> : null,
            )}
          {chainY
            .slice(1)
            .map((y, k) =>
              y - chainY[k] > 0.05 ? <DimV key={`cy${k}`} y1={chainY[k]} y2={y} x={w + g} fs={fs * 0.85} label={fmt(y - chainY[k])} color={pal.dim} /> : null,
            )}
          {/* hole sizes */}
          {[...byD].map(([d, ks]) => {
            const x = cut.holes[ks[0]];
            return (
              <text key={`d${d}`} x={x.x + d / 2 + fs * 0.3} y={Y(x.y) - d / 2 - fs * 0.3} fontWeight={700}>
                {tr("{0}Ø{1}", ks.length > 1 ? `${ks.length}× ` : "", fmt(d))}
              </text>
            );
          })}
          {/* corners: radii and bevels, and the place of a corner off the box */}
          {corners.map((p, i) => {
            const onBox = (Math.abs(p.x) < 0.05 || Math.abs(p.x - w) < 0.05) && (Math.abs(p.y) < 0.05 || Math.abs(p.y - h) < 0.05);
            const words = [p.r ? `R${fmt(p.r)}` : p.c ? `${fmt(p.c)}×45°` : "", onBox ? "" : `(${fmt(p.x)}; ${fmt(p.y)})`].filter(Boolean);
            if (!words.length) return null;
            const dx = cx - p.x;
            const dy = cy - p.y;
            const l = Math.hypot(dx, dy) || 1;
            const t = Math.min(fs * 2.4, l * 0.45);
            return (
              <text
                key={`c${i}`}
                x={p.x + (dx / l) * t}
                y={Y(p.y + (dy / l) * t)}
                fontSize={fs * 0.85}
                textAnchor="middle"
                dominantBaseline="middle"
                opacity={0.9}
              >
                {words.join(" ")}
              </text>
            );
          })}
        </g>
      )}

      {onCornerDown &&
        corners.map((p, i) => (
          <circle
            key={`p${i}`}
            cx={p.x}
            cy={Y(p.y)}
            r={fs * 0.42}
            fill={selCorner === i ? pal.sel : pal.handle}
            stroke="#0b1620"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            style={{ cursor: "move" }}
            onPointerDown={(e) => onCornerDown(i, e)}
          />
        ))}

      {live && (
        <text
          x={live.x + fs * 0.6}
          y={Y(live.y) - fs * 0.6}
          fontSize={fs}
          fill={pal.sel}
          fontWeight={700}
          fontFamily="ui-monospace, monospace"
          pointerEvents="none"
        >
          {live.text}
        </text>
      )}
    </svg>
  );
}

function DimH({ x1, x2, y, fs, label, color }: { x1: number; x2: number; y: number; fs: number; label: string; color: string }) {
  const Y = -y;
  const t = fs * 0.4;
  return (
    <g stroke={color} strokeWidth={0.8}>
      <line x1={x1} y1={Y} x2={x2} y2={Y} vectorEffect="non-scaling-stroke" />
      <line x1={x1} y1={Y - t} x2={x1} y2={Y + t} vectorEffect="non-scaling-stroke" />
      <line x1={x2} y1={Y - t} x2={x2} y2={Y + t} vectorEffect="non-scaling-stroke" />
      <text x={(x1 + x2) / 2} y={Y - fs * 0.35} fontSize={fs} textAnchor="middle" stroke="none" fill={color}>
        {label}
      </text>
    </g>
  );
}

function DimV({ y1, y2, x, fs, label, color }: { y1: number; y2: number; x: number; fs: number; label: string; color: string }) {
  const t = fs * 0.4;
  const my = -(y1 + y2) / 2;
  return (
    <g stroke={color} strokeWidth={0.8}>
      <line x1={x} y1={-y1} x2={x} y2={-y2} vectorEffect="non-scaling-stroke" />
      <line x1={x - t} y1={-y1} x2={x + t} y2={-y1} vectorEffect="non-scaling-stroke" />
      <line x1={x - t} y1={-y2} x2={x + t} y2={-y2} vectorEffect="non-scaling-stroke" />
      <text x={x - fs * 0.35} y={my} fontSize={fs} textAnchor="middle" stroke="none" fill={color} transform={`rotate(-90 ${x - fs * 0.35} ${my})`}>
        {label}
      </text>
    </g>
  );
}
