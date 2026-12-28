import { BENCH, BENCH_SIZE, COLORS, faces, project, type Part, type V3, type View } from "./iso";

/** The view that puts the bench in the middle of a `w` × `h` picture. */
export function benchView(yaw: number, pitch: number, w: number, h: number, fill = 0.78): View {
  const base: View = { yaw, pitch, scale: 1, cx: 0, cy: 0 };
  const corners: V3[] = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z): V3 => [x * BENCH_SIZE.L, y * BENCH_SIZE.H, z * BENCH_SIZE.W])));
  const pts = corners.map((c) => project(base, c));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const scale = Math.min((w * fill) / (Math.max(...xs) - Math.min(...xs)), (h * fill) / (Math.max(...ys) - Math.min(...ys)));
  return { yaw, pitch, scale, cx: w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * scale, cy: h / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * scale };
}

/** A dimension line in space: from `a` to `b`, drawn as far as `t` (0–1), with its text. */
export function Dimension({ view, a, b, label, t, side = 1 }: { view: View; a: V3; b: V3; label: string; t: number; side?: 1 | -1 }) {
  if (t <= 0) return null;
  const p = project(view, a);
  const q0 = project(view, b);
  const q: [number, number] = [p[0] + (q0[0] - p[0]) * t, p[1] + (q0[1] - p[1]) * t];
  const len = Math.hypot(q0[0] - p[0], q0[1] - p[1]) || 1;
  // Ticks across the line, as on a drawing.
  const n: [number, number] = [(-(q0[1] - p[1]) / len) * 6 * side, ((q0[0] - p[0]) / len) * 6 * side];
  const mid: [number, number] = [(p[0] + q0[0]) / 2, (p[1] + q0[1]) / 2];
  return (
    <g className="text-sky-200" opacity={Math.min(1, t * 1.5)}>
      <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="currentColor" strokeWidth={1.2} />
      <line x1={p[0] - n[0]} y1={p[1] - n[1]} x2={p[0] + n[0]} y2={p[1] + n[1]} stroke="currentColor" strokeWidth={1.2} />
      {t >= 1 && <line x1={q[0] - n[0]} y1={q[1] - n[1]} x2={q[0] + n[0]} y2={q[1] + n[1]} stroke="currentColor" strokeWidth={1.2} />}
      {t >= 0.6 && (
        <g transform={`translate(${mid[0] + n[0] * 3} ${mid[1] + n[1] * 3})`} opacity={Math.min(1, (t - 0.6) * 2.5)}>
          <rect x={-26} y={-10} width={52} height={20} rx={4} className="fill-steel-950/85" stroke="currentColor" strokeWidth={0.8} />
          <text textAnchor="middle" dominantBaseline="central" className="fill-sky-100 font-mono text-[12px] font-semibold">
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

/** The bench's boxes, solid (steel and wood) or as a blueprint (lines only). */
export function BenchFaces({
  view,
  shift,
  fade,
  blueprint = false,
  parts = BENCH,
}: {
  view: View;
  shift?: (p: Part) => V3;
  fade?: (p: Part) => number;
  blueprint?: boolean;
  parts?: Part[];
}) {
  return faces(view, parts, shift ?? (() => [0, 0, 0]), fade ?? (() => 1)).map((f) => (
    <polygon
      key={f.key}
      points={f.points}
      fill={blueprint ? "rgba(186,230,253,0.07)" : COLORS[f.kind][f.shade]}
      stroke={blueprint ? "#bae6fd" : "rgba(14,18,21,0.55)"}
      strokeWidth={blueprint ? 1 : 0.8}
      strokeLinejoin="round"
      opacity={f.opacity}
    />
  ));
}
