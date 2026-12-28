import { tr } from "@/lib/i18n";
import { useState, type MouseEvent } from "react";
import { sectionMarks, type SectionMarks } from "@/lib/sketch/section2d";
import { faceSize } from "@/lib/geometry";
import { toUnit } from "@/lib/format";
import { pickPosition } from "@/lib/cutlist";
import { resolveCuts, type MemberCut } from "@/lib/joints";
import { placeBalloons } from "@/lib/sketch/balloons";
import { fittingMarks } from "@/lib/sketch/fittings2d";
import { holeMarks, type HoleMarks } from "@/lib/sketch/holes2d";
import { outline } from "@/lib/sketch/ops";
import { VIEWS, type Axis, type P2, type ViewDef, type ViewKey } from "@/lib/sketch/views";
import { panelCorners, panelDepth, panelPath, panelPolygon } from "@/lib/panels";
import type { MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { DimH, DimV, PAPER_DIMS, SCREEN_DIMS, type DimColors } from "./dims";
import { useZoomBox } from "./useZoomBox";

const MIN_VIEW_EXTENT = 150;
const MAX_CHAIN = 14;

interface Props {
  members: MemberDraft[];
  /** Plates on the frame, drawn under the bars with a dashed outline. */
  panels?: PanelDraft[];
  profiles: ProfileLite[];
  memberPos: number[];
  highlight?: number | null;
  onHighlight?: (pos: number | null) => void;
  /** Pieces picked on the cut list or here; they stay marked until the pick changes. */
  selected?: number[];
  /** Clicking a piece or its number picks the whole position (Ctrl/Shift adds or removes). */
  onSelect?: (sel: number[]) => void;
  /** Black on white for printing, instead of the blue blueprint look. */
  paper?: boolean;
  /** The end cuts, when they are known from more than the pieces drawn (one assembly out of a project). */
  cuts?: MemberCut[];
  /** Each view can be enlarged to the whole width, then zoomed with the wheel and dragged. */
  zoomable?: boolean;
}

interface Palette {
  figure: string;
  caption: string;
  captionNote: string;
  fill: string;
  stroke: string;
  plateFill: string;
  plateStroke: string;
  balloonFill: string;
  balloonStroke: string;
  balloonText: string;
  dims: DimColors;
  maxHeight: number;
  /** Height of the letters, as a part of the size of the piece. */
  text: number;
}

const SCREEN: Palette = {
  figure: "blueprint overflow-hidden rounded-lg",
  caption: "border-sky-200/15 text-sky-100/80",
  captionNote: "text-sky-100/50",
  fill: "rgba(186,230,253,0.10)",
  stroke: "#e0f2fe",
  plateFill: "rgba(148,163,184,0.16)",
  plateStroke: "rgba(224,242,254,0.7)",
  balloonFill: "#0c3a66",
  balloonStroke: "#e0f2fe",
  balloonText: "#f0f9ff",
  dims: SCREEN_DIMS,
  maxHeight: 560,
  text: 0.022,
};

const PAPER: Palette = {
  figure: "overflow-hidden rounded border border-gray-400 bg-white break-inside-avoid",
  caption: "border-gray-300 text-gray-700",
  captionNote: "text-gray-500",
  fill: "#e5e7eb",
  stroke: "#111827",
  plateFill: "#f3f4f6",
  plateStroke: "#6b7280",
  balloonFill: "#ffffff",
  balloonStroke: "#111827",
  balloonText: "#111827",
  dims: PAPER_DIMS,
  maxHeight: 330,
  // A printed view is small, and the letters still have to be read at the bench.
  text: 0.03,
};

export function Blueprint({ members, panels = [], profiles, memberPos, highlight, onHighlight, selected = [], onSelect, paper, cuts: known, zoomable }: Props) {
  const [big, setBig] = useState<ViewKey | null>(null);
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const cuts = known ?? resolveCuts(members, byCode);
  const selSet = new Set(selected);
  const drawable = members
    .map((m, i) => ({ m, pos: memberPos[i], profile: byCode.get(m.profileCode), cut: cuts[i], picked: selSet.has(i) }))
    .filter((d): d is Drawable => !!d.profile);
  const pickedPos = new Set(selected.map((i) => memberPos[i]));
  const onPick = onSelect ? (pos: number, additive: boolean) => onSelect(pickPosition(memberPos, selected, pos, additive)) : undefined;
  const onClear = onSelect && selected.length ? () => onSelect([]) : undefined;

  if (!drawable.length && !panels.length) {
    return (
      <div
        className={`flex h-64 items-center justify-center rounded-lg text-sm ${paper ? "border border-gray-400 text-gray-500" : "blueprint text-sky-200/70"}`}
      >
        {tr("Projekat još nema delova za crtanje.")}
      </div>
    );
  }

  const extent = (axis: Axis) => {
    // The bars decide what is worth showing; a drawing of plates alone goes by their corners.
    const vals = drawable.length ? drawable.flatMap(({ m }) => [m.a[axis], m.b[axis]]) : panels.flatMap((p) => panelCorners(p).map((c) => c[axis]));
    return Math.max(...vals) - Math.min(...vals);
  };
  let views = VIEWS.filter((v) => extent(v.u) > MIN_VIEW_EXTENT && extent(v.v) > MIN_VIEW_EXTENT);
  if (!views.length) views = [VIEWS[0]];
  const alone = zoomable ? views.find((v) => v.key === big) : undefined;
  if (alone) views = [alone];

  return (
    <div className={`grid gap-4 ${views.length > 1 ? (paper ? "grid-cols-2" : "lg:grid-cols-2") : ""}`}>
      {views.map((view) => (
        <div key={view.key} className={extent(view.u) > 3.2 * extent(view.v) ? (paper ? "col-span-2" : "lg:col-span-2") : ""}>
          <BlueprintView
            view={view}
            drawable={drawable}
            panels={panels}
            highlight={highlight ?? null}
            onHighlight={onHighlight}
            pickedPos={pickedPos}
            onPick={onPick}
            onClear={onClear}
            palette={paper ? PAPER : SCREEN}
            big={view === alone}
            onBig={zoomable ? (on) => setBig(on ? view.key : null) : undefined}
          />
        </div>
      ))}
    </div>
  );
}

const TOOL = "rounded border border-sky-200/25 px-1.5 py-0.5 tracking-normal text-sky-100/80 hover:border-sky-200/60";

interface Drawable {
  m: MemberDraft;
  pos: number;
  profile: ProfileLite;
  cut: MemberCut;
  picked: boolean;
}

interface Shape {
  pos: number;
  picked: boolean;
  depth: number;
  points: [number, number][];
  round: boolean;
  /** Projected ends of the centreline. */
  a: [number, number];
  b: [number, number];
  center: [number, number];
  len2d: number;
  /** Direction: "u" parallel to horizontal axis, "v" to vertical, "o" oblique or a point. */
  dir: "u" | "v" | "o";
  holes: HoleMarks;
  /** Outlines of the hardware on the piece. */
  fits: P2[][];
  /** The real section seen end-on, or the legs' edges seen from the side. */
  sec: SectionMarks;
}

function BlueprintView({
  view,
  drawable,
  panels,
  highlight,
  onHighlight,
  pickedPos,
  onPick,
  onClear,
  palette: pal,
  big,
  onBig,
}: {
  view: ViewDef;
  drawable: Drawable[];
  panels: PanelDraft[];
  highlight: number | null;
  onHighlight?: (pos: number | null) => void;
  /** Positions with a picked piece: their numbers stay marked. */
  pickedPos: Set<number>;
  onPick?: (pos: number, additive: boolean) => void;
  /** A click on empty paper drops the pick. */
  onClear?: () => void;
  palette: Palette;
  /** Shown alone and enlarged: it can be zoomed and dragged. */
  big: boolean;
  onBig?: (on: boolean) => void;
}) {
  const interactive = !!(onHighlight || onPick);
  const pickProps = (pos: number) => ({
    onMouseEnter: onHighlight ? () => onHighlight(pos) : undefined,
    onMouseLeave: onHighlight ? () => onHighlight(null) : undefined,
    onClick: onPick
      ? (e: MouseEvent) => {
          e.stopPropagation();
          onPick(pos, e.ctrlKey || e.metaKey || e.shiftKey);
        }
      : undefined,
    style: { cursor: interactive ? "pointer" : undefined },
  });
  const project = (p: [number, number, number]): [number, number] => [p[view.u], view.flipV ? -p[view.v] : p[view.v]];

  const shapes: Shape[] = drawable.map(({ m, pos, profile, cut, picked }) => {
    const t = faceSize(profile);
    const round = profile.kind === "round_tube" || profile.kind === "round_bar";
    const depth = (m.a[view.depth] + m.b[view.depth]) / 2;
    const a = project(m.a);
    const b = project(m.b);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2d = Math.hypot(dx, dy);
    const center: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const holes = holeMarks(view, m, profile);
    const fits = fittingMarks(view, m, profile).map((f) => f.points);
    if (len2d < 0.5 && round) {
      const h = t / 2;
      return {
        pos,
        picked,
        depth,
        round,
        a,
        b,
        center,
        len2d,
        dir: "o",
        holes,
        fits,
        sec: { lines: [] },
        points: [
          [center[0] - h, center[1] - h],
          [center[0] + h, center[1] - h],
          [center[0] + h, center[1] + h],
          [center[0] - h, center[1] + h],
        ],
      };
    }
    const dir = len2d < 0.5 ? "o" : Math.abs(dy) < 0.5 ? "u" : Math.abs(dx) < 0.5 ? "v" : "o";
    return {
      pos,
      picked,
      depth,
      round: false,
      a,
      b,
      center,
      len2d,
      dir,
      holes,
      fits,
      sec: sectionMarks(view, m, profile, cut),
      points: outline(view, m, profile, cut),
    };
  });
  shapes.sort((s1, s2) => s1.depth - s2.depth);

  const plates = panels
    .map((p) => ({ depth: panelDepth(view, p), points: panelPolygon(view, p), d: panelPath(view, p), cut: !!p.cut }))
    .sort((p, q) => p.depth - q.depth);
  const xs = [...shapes, ...plates].flatMap((s) => s.points.map((p) => p[0]));
  const ys = [...shapes, ...plates].flatMap((s) => s.points.map((p) => p[1]));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  const size = Math.max(w, h);
  const fs = size * pal.text;
  const gap = fs * 2.2;

  const chainU = uniqueSorted(shapes.filter((s) => s.dir === "v").map((s) => s.center[0]));
  const chainV = uniqueSorted(shapes.filter((s) => s.dir === "u").map((s) => s.center[1]));
  const showChainU = chainU.length >= 2 && chainU.length <= MAX_CHAIN;
  const showChainV = chainV.length >= 2 && chainV.length <= MAX_CHAIN;

  const pad = gap * 2.6;
  const vb: [number, number, number, number] = [minX - pad, minY - (showChainU ? pad : gap), w + pad * 2, h + pad + (showChainU ? pad : gap)];

  const { svg, viewBox, zoom, handlers } = useZoomBox(vb, big);

  const balloonR = fs * 0.85;
  const balloons = placeBalloons(shapes, balloonR);

  return (
    <figure className={pal.figure}>
      <figcaption className={`flex items-center justify-between border-b px-3 py-1.5 text-xs uppercase tracking-widest ${pal.caption}`}>
        <span>{view.title}</span>
        <span className={`flex items-center gap-2 ${pal.captionNote}`}>
          {tr("{0} mere u mm", big && tr("točkić zumira, prevlačenje pomera ·"))}
          {big && (
            <>
              <button className={TOOL} onClick={() => zoom(1 / 1.5)} aria-label={tr("Približi")}>
                +
              </button>
              <button className={TOOL} onClick={() => zoom(1.5)} aria-label={tr("Udalji")}>
                −
              </button>
            </>
          )}
          {onBig && (
            <button
              className={`${TOOL} normal-case`}
              onClick={() => onBig(!big)}
              title={big ? tr("Opet svi izgledi") : tr("Samo ovaj izgled, preko cele širine")}
            >
              {big ? tr("✕ svi izgledi") : tr("⤢ uvećaj")}
            </button>
          )}
        </span>
      </figcaption>
      <svg
        ref={svg}
        viewBox={viewBox}
        className={`block w-full ${big ? "cursor-grab touch-none" : "h-auto"}`}
        style={big ? { height: "min(75vh, 900px)" } : { maxHeight: pal.maxHeight }}
        onClick={onClear}
        {...handlers}
      >
        <g>
          {plates.map((p, i) => (
            <path
              key={`plate${i}`}
              d={p.d}
              fillRule="evenodd"
              fill={pal.plateFill}
              stroke={pal.plateStroke}
              strokeWidth={1}
              strokeDasharray={p.cut ? undefined : "6 3"}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {shapes.map((s, i) => {
            // A picked piece stays orange; the position under the pointer is shown lighter.
            const hover = highlight === s.pos && !s.picked;
            const common = {
              fill: s.picked ? "rgba(255,138,61,0.6)" : hover ? "rgba(255,138,61,0.35)" : pal.fill,
              stroke: s.picked || hover ? "#ff8a3d" : pal.stroke,
              strokeWidth: s.picked || hover ? 2 : 1,
              vectorEffect: "non-scaling-stroke" as const,
              ...pickProps(s.pos),
            };
            if (s.round && s.dir === "o" && s.len2d < 0.5) {
              const r = (s.points[1][0] - s.points[0][0]) / 2;
              return <circle key={i} cx={s.center[0]} cy={s.center[1]} r={r} {...common} />;
            }
            return (
              <g key={i}>
                {s.sec.endOn ? (
                  // Seen end-on, the real section (an L, a U, a ring).
                  <path d={s.sec.endOn} fillRule="evenodd" {...common} />
                ) : (
                  <polygon points={s.points.map((p) => p.join(",")).join(" ")} {...common} />
                )}
                {s.sec.lines.map((l, k) => (
                  <line
                    key={`e${k}`}
                    x1={l.p[0]}
                    y1={l.p[1]}
                    x2={l.q[0]}
                    y2={l.q[1]}
                    stroke={common.stroke}
                    strokeWidth={1}
                    strokeDasharray={l.hidden ? "5 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.holes.circles.map((h, k) => (
                  <circle
                    key={k}
                    cx={h.c[0]}
                    cy={h.c[1]}
                    r={h.r}
                    fill="none"
                    stroke={common.stroke}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.holes.lines.map((h, k) => (
                  <line
                    key={`l${k}`}
                    x1={h.p[0]}
                    y1={h.p[1]}
                    x2={h.q[0]}
                    y2={h.q[1]}
                    stroke={common.stroke}
                    strokeWidth={1}
                    strokeDasharray="4 2"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.fits.map((f, k) => (
                  <polygon
                    key={`f${k}`}
                    points={f.map((p) => p.join(",")).join(" ")}
                    fill={pal.fill}
                    stroke={common.stroke}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
              </g>
            );
          })}
        </g>

        <DimH x1={minX} x2={maxX} y={maxY + gap} fs={fs} label={toUnit(w)} colors={pal.dims} />
        <DimV y1={minY} y2={maxY} x={minX - gap} fs={fs} label={toUnit(h)} colors={pal.dims} />
        {showChainU &&
          chainU
            .slice(1)
            .map((x, i) => <DimH key={`cu${i}`} x1={chainU[i]} x2={x} y={minY - gap} fs={fs * 0.8} label={toUnit(x - chainU[i])} light colors={pal.dims} />)}
        {showChainV &&
          chainV
            .slice(1)
            .map((y, i) => <DimV key={`cv${i}`} y1={chainV[i]} y2={y} x={maxX + gap} fs={fs * 0.8} label={toUnit(y - chainV[i])} light colors={pal.dims} />)}

        {balloons.map((s) => (
          <g key={`b${s.pos}`} {...pickProps(s.pos)}>
            <circle
              cx={s.x}
              cy={s.y}
              r={balloonR}
              fill={pickedPos.has(s.pos) ? "#ff8a3d" : highlight === s.pos ? "#c2622a" : pal.balloonFill}
              stroke={pickedPos.has(s.pos) ? "#ffd8bd" : pal.balloonStroke}
              strokeWidth={pickedPos.has(s.pos) ? 2 : 1}
              vectorEffect="non-scaling-stroke"
            />
            <text x={s.x} y={s.y} fontSize={s.pos > 99 ? fs * 0.75 : fs} fill={pal.balloonText} textAnchor="middle" dominantBaseline="central" fontWeight={600}>
              {s.pos}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.filter((v, i) => i === 0 || v - sorted[i - 1] > 0.5);
}
