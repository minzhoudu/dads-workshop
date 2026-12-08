import { faceSize } from "@/lib/geometry";
import { number } from "@/lib/format";
import type { MemberDraft, ProfileLite } from "@/lib/types";

type Axis = 0 | 1 | 2;

interface ViewDef {
  key: string;
  title: string;
  u: Axis;
  v: Axis;
  depth: Axis;
  flipV: boolean;
}

const VIEWS: ViewDef[] = [
  { key: "front", title: "Izgled spreda", u: 0, v: 1, depth: 2, flipV: true },
  { key: "top", title: "Pogled odozgo", u: 0, v: 2, depth: 1, flipV: false },
  { key: "side", title: "Bočni izgled", u: 2, v: 1, depth: 0, flipV: true },
];

const MIN_VIEW_EXTENT = 150;
const MAX_CHAIN = 14;

interface Props {
  members: MemberDraft[];
  profiles: ProfileLite[];
  memberPos: number[];
  highlight?: number | null;
  onHighlight?: (pos: number | null) => void;
}

export function Blueprint({ members, profiles, memberPos, highlight, onHighlight }: Props) {
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const drawable = members
    .map((m, i) => ({ m, pos: memberPos[i], profile: byCode.get(m.profileCode) }))
    .filter((d): d is { m: MemberDraft; pos: number; profile: ProfileLite } => !!d.profile);

  if (!drawable.length) {
    return (
      <div className="blueprint flex h-64 items-center justify-center rounded-lg text-sm text-sky-200/70">
        Projekat još nema delova za crtanje.
      </div>
    );
  }

  const extent = (axis: Axis) => {
    const vals = drawable.flatMap(({ m }) => [m.a[axis], m.b[axis]]);
    return Math.max(...vals) - Math.min(...vals);
  };
  let views = VIEWS.filter((v) => extent(v.u) > MIN_VIEW_EXTENT && extent(v.v) > MIN_VIEW_EXTENT);
  if (!views.length) views = [VIEWS[0]];

  return (
    <div className={`grid gap-4 ${views.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {views.map((view) => (
        <div key={view.key} className={extent(view.u) > 3.2 * extent(view.v) ? "lg:col-span-2" : ""}>
          <BlueprintView view={view} drawable={drawable} highlight={highlight ?? null} onHighlight={onHighlight} />
        </div>
      ))}
    </div>
  );
}

interface Shape {
  pos: number;
  depth: number;
  points: [number, number][];
  round: boolean;
  center: [number, number];
  len2d: number;
  /** Direction: "u" parallel to horizontal axis, "v" to vertical, "o" oblique or a point. */
  dir: "u" | "v" | "o";
}

function BlueprintView({
  view,
  drawable,
  highlight,
  onHighlight,
}: {
  view: ViewDef;
  drawable: { m: MemberDraft; pos: number; profile: ProfileLite }[];
  highlight: number | null;
  onHighlight?: (pos: number | null) => void;
}) {
  const project = (p: [number, number, number]): [number, number] => [p[view.u], view.flipV ? -p[view.v] : p[view.v]];

  const shapes: Shape[] = drawable.map(({ m, pos, profile }) => {
    const t = faceSize(profile);
    const round = profile.kind === "round_tube" || profile.kind === "round_bar";
    const a = project(m.a);
    const b = project(m.b);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2d = Math.hypot(dx, dy);
    const center: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const depth = (m.a[view.depth] + m.b[view.depth]) / 2;
    if (len2d < 0.5) {
      const h = t / 2;
      return {
        pos,
        depth,
        round,
        center,
        len2d,
        dir: "o",
        points: [
          [center[0] - h, center[1] - h],
          [center[0] + h, center[1] - h],
          [center[0] + h, center[1] + h],
          [center[0] - h, center[1] + h],
        ],
      };
    }
    const nx = (-dy / len2d) * (t / 2);
    const ny = (dx / len2d) * (t / 2);
    const dir = Math.abs(dy) < 0.5 ? "u" : Math.abs(dx) < 0.5 ? "v" : "o";
    return {
      pos,
      depth,
      round: false,
      center,
      len2d,
      dir,
      points: [
        [a[0] + nx, a[1] + ny],
        [b[0] + nx, b[1] + ny],
        [b[0] - nx, b[1] - ny],
        [a[0] - nx, a[1] - ny],
      ],
    };
  });
  shapes.sort((s1, s2) => s1.depth - s2.depth);

  const xs = shapes.flatMap((s) => s.points.map((p) => p[0]));
  const ys = shapes.flatMap((s) => s.points.map((p) => p[1]));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  const size = Math.max(w, h);
  const fs = size * 0.022;
  const gap = fs * 2.2;

  const chainU = uniqueSorted(shapes.filter((s) => s.dir === "v").map((s) => s.center[0]));
  const chainV = uniqueSorted(shapes.filter((s) => s.dir === "u").map((s) => s.center[1]));
  const showChainU = chainU.length >= 2 && chainU.length <= MAX_CHAIN;
  const showChainV = chainV.length >= 2 && chainV.length <= MAX_CHAIN;

  const pad = gap * 2.6;
  const vb = [minX - pad, minY - (showChainU ? pad : gap), w + pad * 2, h + pad + (showChainU ? pad : gap)];

  const balloons = new Map<number, Shape>();
  for (const s of shapes) {
    if (s.len2d < fs * 2) continue;
    const best = balloons.get(s.pos);
    if (!best || s.len2d > best.len2d) balloons.set(s.pos, s);
  }

  return (
    <figure className="blueprint overflow-hidden rounded-lg">
      <figcaption className="flex items-center justify-between border-b border-sky-200/15 px-3 py-1.5 text-xs uppercase tracking-widest text-sky-100/80">
        <span>{view.title}</span>
        <span className="text-sky-100/50">mere u mm</span>
      </figcaption>
      <svg viewBox={vb.join(" ")} className="block h-auto w-full" style={{ maxHeight: 560 }}>
        <g>
          {shapes.map((s, i) => {
            const active = highlight === s.pos;
            const common = {
              fill: active ? "rgba(255,138,61,0.55)" : "rgba(186,230,253,0.10)",
              stroke: active ? "#ff8a3d" : "#e0f2fe",
              strokeWidth: active ? 2 : 1,
              vectorEffect: "non-scaling-stroke" as const,
              onMouseEnter: onHighlight ? () => onHighlight(s.pos) : undefined,
              onMouseLeave: onHighlight ? () => onHighlight(null) : undefined,
              style: { cursor: onHighlight ? "pointer" : undefined },
            };
            if (s.round && s.dir === "o" && s.len2d < 0.5) {
              const r = (s.points[1][0] - s.points[0][0]) / 2;
              return <circle key={i} cx={s.center[0]} cy={s.center[1]} r={r} {...common} />;
            }
            return <polygon key={i} points={s.points.map((p) => p.join(",")).join(" ")} {...common} />;
          })}
        </g>

        <DimH x1={minX} x2={maxX} y={maxY + gap} fs={fs} label={number(w)} />
        <DimV y1={minY} y2={maxY} x={minX - gap} fs={fs} label={number(h)} />
        {showChainU &&
          chainU.slice(1).map((x, i) => (
            <DimH key={`cu${i}`} x1={chainU[i]} x2={x} y={minY - gap} fs={fs * 0.8} label={number(x - chainU[i])} light />
          ))}
        {showChainV &&
          chainV.slice(1).map((y, i) => (
            <DimV key={`cv${i}`} y1={chainV[i]} y2={y} x={maxX + gap} fs={fs * 0.8} label={number(y - chainV[i])} light />
          ))}

        {[...balloons.values()].map((s) => (
          <g
            key={`b${s.pos}`}
            onMouseEnter={onHighlight ? () => onHighlight(s.pos) : undefined}
            onMouseLeave={onHighlight ? () => onHighlight(null) : undefined}
          >
            <circle
              cx={s.center[0]}
              cy={s.center[1]}
              r={fs * 0.85}
              fill={highlight === s.pos ? "#ff8a3d" : "#0c3a66"}
              stroke="#e0f2fe"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={s.center[0]}
              y={s.center[1]}
              fontSize={fs}
              fill="#f0f9ff"
              textAnchor="middle"
              dominantBaseline="central"
              fontWeight={600}
            >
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

const DIM = "#7dd3fc";
const DIM_LIGHT = "rgba(125,211,252,0.65)";

function Tick({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <line
      x1={x - size}
      y1={y + size}
      x2={x + size}
      y2={y - size}
      stroke={DIM}
      strokeWidth={1.4}
      vectorEffect="non-scaling-stroke"
    />
  );
}

function DimH({ x1, x2, y, fs, label, light }: { x1: number; x2: number; y: number; fs: number; label: string; light?: boolean }) {
  const color = light ? DIM_LIGHT : DIM;
  const fits = Math.abs(x2 - x1) > fs * label.length * 0.55;
  return (
    <g>
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x1} y={y} size={fs * 0.3} />
      <Tick x={x2} y={y} size={fs * 0.3} />
      {fits && (
        <text x={(x1 + x2) / 2} y={y - fs * 0.35} fontSize={fs} fill={color} textAnchor="middle">
          {label}
        </text>
      )}
    </g>
  );
}

function DimV({ y1, y2, x, fs, label, light }: { y1: number; y2: number; x: number; fs: number; label: string; light?: boolean }) {
  const color = light ? DIM_LIGHT : DIM;
  const cy = (y1 + y2) / 2;
  const tx = light ? x + fs * 1.05 : x - fs * 0.35;
  const fits = Math.abs(y2 - y1) > fs * label.length * 0.55;
  return (
    <g>
      <line x1={x} y1={y1} x2={x} y2={y2} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x} y={y1} size={fs * 0.3} />
      <Tick x={x} y={y2} size={fs * 0.3} />
      {fits && (
        <text x={tx} y={cy} fontSize={fs} fill={color} textAnchor="middle" transform={`rotate(-90 ${tx} ${cy})`}>
          {label}
        </text>
      )}
    </g>
  );
}
