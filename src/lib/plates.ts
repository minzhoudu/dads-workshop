import type { PlateCut, PlateHole, PlatePoint } from "./types";

/*
 * Cut plates: a plate's shape in its own plane (x along the panel's u, y along v, mm), worked out
 * flat. The outline spans the box [0, w] × [0, h] exactly; `fitCut` puts it back there after the
 * corners were moved. Nothing here knows where the plate is in the model (see lib/panels).
 */

export type Pt = [number, number];

/** Arcs are drawn as short straight pieces, at most this angle each. */
const ARC_STEP = Math.PI / 24;
const r1 = (v: number) => Math.round(v * 10) / 10 || 0;

/** A rectangle w × h, every corner treated alike (rounded `r` or bevelled `c`), with holes. */
export function rectCut(w: number, h: number, corner: { r?: number; c?: number } = {}, holes: PlateHole[] = []): PlateCut {
  const pts: Pt[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  return { shape: "poly", points: pts.map(([x, y]) => ({ x, y, ...cornerOf(corner) })), holes };
}

const cornerOf = (c: { r?: number; c?: number }): Partial<PlatePoint> => (c.r ? { r: c.r } : c.c ? { c: c.c } : {});

/** The polygon's corners, a plain rectangle when there are none. */
export function cutPoints(cut: PlateCut | undefined, w: number, h: number): PlatePoint[] {
  if (cut?.shape === "poly" && cut.points && cut.points.length >= 3) return cut.points;
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
}

function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

/** Points around a circle, counter-clockwise, starting at angle 0. */
export function circlePoints(cx: number, cy: number, r: number, step = ARC_STEP): Pt[] {
  const n = Math.max(12, Math.ceil((2 * Math.PI) / step));
  return Array.from({ length: n }, (_, k): Pt => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)]);
}

/**
 * The outline as a counter-clockwise polygon in the plate's plane, with rounded corners drawn as
 * short pieces and bevels as two points. A corner's rounding or bevel is cut back so it never takes
 * more than half of either edge.
 */
export function outlinePoints(cut: PlateCut | undefined, w: number, h: number): Pt[] {
  if (cut?.shape === "circle") return circlePoints(w / 2, h / 2, Math.min(w, h) / 2);
  let corners = cutPoints(cut, w, h);
  if (signedArea(corners.map((p): Pt => [p.x, p.y])) < 0) corners = [...corners].reverse();
  const out: Pt[] = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const p = corners[i];
    const a = corners[(i + n - 1) % n];
    const b = corners[(i + 1) % n];
    const la = Math.hypot(a.x - p.x, a.y - p.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    if (la < 1e-6 || lb < 1e-6) {
      out.push([p.x, p.y]);
      continue;
    }
    const da: Pt = [(a.x - p.x) / la, (a.y - p.y) / la];
    const db: Pt = [(b.x - p.x) / lb, (b.y - p.y) / lb];
    const theta = Math.acos(Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1])));
    if (p.r && p.r > 0 && theta > 1e-3 && theta < Math.PI - 1e-3) {
      const t = Math.min(p.r / Math.tan(theta / 2), la / 2, lb / 2);
      const r = t * Math.tan(theta / 2);
      const bis: Pt = [da[0] + db[0], da[1] + db[1]];
      const bl = Math.hypot(bis[0], bis[1]);
      const dc = r / Math.sin(theta / 2);
      const c: Pt = [p.x + (bis[0] / bl) * dc, p.y + (bis[1] / bl) * dc];
      const t1: Pt = [p.x + da[0] * t, p.y + da[1] * t];
      const t2: Pt = [p.x + db[0] * t, p.y + db[1] * t];
      const a1 = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
      let delta = Math.atan2(t2[1] - c[1], t2[0] - c[0]) - a1;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      const steps = Math.max(2, Math.ceil(Math.abs(delta) / ARC_STEP));
      for (let k = 0; k <= steps; k++) {
        const ang = a1 + (delta * k) / steps;
        out.push([c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)]);
      }
    } else if (p.c && p.c > 0) {
      const c = Math.min(p.c, la / 2, lb / 2);
      out.push([p.x + da[0] * c, p.y + da[1] * c], [p.x + db[0] * c, p.y + db[1] * c]);
    } else {
      out.push([p.x, p.y]);
    }
  }
  return out;
}

/** The plate's area with the holes taken out, mm². */
export function cutArea(cut: PlateCut | undefined, w: number, h: number): number {
  if (!cut) return w * h;
  const outer = Math.abs(signedArea(outlinePoints(cut, w, h)));
  return Math.max(0, outer - cut.holes.reduce((s, x) => s + (Math.PI * x.d * x.d) / 4, 0));
}

/**
 * Puts a polygon's box back at the origin after its corners were moved: the new width and height,
 * and how far the box's corner moved (dx, dy), so the caller can keep the plate in place.
 */
export function fitCut(cut: PlateCut, w: number, h: number): { cut: PlateCut; w: number; h: number; dx: number; dy: number } {
  if (cut.shape === "circle") {
    const d = Math.min(w, h);
    return { cut, w: d, h: d, dx: 0, dy: 0 };
  }
  const pts = cutPoints(cut, w, h);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const [dx, dy] = [Math.min(...xs), Math.min(...ys)];
  const moved: PlateCut = {
    ...cut,
    points: pts.map((p) => ({ ...p, x: r1(p.x - dx), y: r1(p.y - dy) })),
    holes: cut.holes.map((x) => ({ ...x, x: r1(x.x - dx), y: r1(x.y - dy) })),
  };
  return { cut: moved, w: r1(Math.max(...xs) - dx), h: r1(Math.max(...ys) - dy), dx, dy };
}

/**
 * How coordinates along one side go when it changes from `from` to `to`: the far half moves with its
 * edge. Where the plate gets too small for that (the far half would slide over the near one, or out of
 * the plate), all of them draw together in proportion.
 */
function stretched(all: number[], from: number, to: number): (v: number) => number {
  const far = (v: number) => v > from / 2 + 1e-6;
  const near = Math.max(0, ...all.filter((v) => !far(v)));
  const next = Math.min(...all.filter(far), from) + to - from;
  if (next > near || to >= from) return (v) => r1(far(v) ? v + to - from : v);
  return (v) => r1((v * to) / (from || 1));
}

/**
 * Changes the plate's width and height the way the drawing stretches a bar: what lies in the right
 * (upper) half moves with the right (upper) edge, the rest stays, so corners and holes keep their
 * distance from the nearer edge as long as there is room.
 */
export function resizeCut(cut: PlateCut, w0: number, h0: number, w1: number, h1: number): PlateCut {
  if (cut.shape === "circle") {
    const s = Math.min(w1, h1) / (Math.min(w0, h0) || 1);
    return { ...cut, holes: cut.holes.map((x) => ({ ...x, x: r1(w1 / 2 + (x.x - w0 / 2) * s), y: r1(h1 / 2 + (x.y - h0 / 2) * s) })) };
  }
  const points = cutPoints(cut, w0, h0);
  const mx = stretched(
    [...points, ...cut.holes].map((p) => p.x),
    w0,
    w1,
  );
  const my = stretched(
    [...points, ...cut.holes].map((p) => p.y),
    h0,
    h1,
  );
  return {
    ...cut,
    points: points.map((p) => ({ ...p, x: mx(p.x), y: my(p.y) })),
    holes: cut.holes.map((x) => ({ ...x, x: mx(x.x), y: my(x.y) })),
  };
}

/** Whether a point lies inside the outline (holes not counted). */
export function insideOutline(outline: Pt[], q: Pt): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i];
    const [xj, yj] = outline[j];
    if (yi > q[1] !== yj > q[1] && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---- hole patterns ----

export type HolePattern = "centre" | "corners" | "row" | "circle";

export interface HolePatternInput {
  pattern: HolePattern;
  d: number;
  /** Distance of the holes' centres from the edges (corners, row ends). */
  margin: number;
  /** How many (row, circle). */
  count: number;
  /** Row along the width ("x") or the height ("y"). */
  along: "x" | "y";
  /** A row's distance from the bottom (along x) or left edge (along y). */
  at: number;
  /** The circle the holes sit on (its diameter). */
  pcd: number;
}

/** The holes of a pattern on a plate w × h. */
export function patternHoles(w: number, h: number, q: HolePatternInput): PlateHole[] {
  const hole = (x: number, y: number): PlateHole => ({ x: r1(x), y: r1(y), d: q.d });
  const m = q.margin;
  switch (q.pattern) {
    case "centre":
      return [hole(w / 2, h / 2)];
    case "corners":
      return [hole(m, m), hole(w - m, m), hole(w - m, h - m), hole(m, h - m)];
    case "row": {
      const span = (q.along === "x" ? w : h) - 2 * m;
      const n = Math.max(1, Math.round(q.count));
      return Array.from({ length: n }, (_, k) => {
        const s = n === 1 ? m + span / 2 : m + (span * k) / (n - 1);
        return q.along === "x" ? hole(s, q.at) : hole(q.at, s);
      });
    }
    case "circle": {
      const n = Math.max(1, Math.round(q.count));
      // Four holes sit on the diagonals, like a flange; otherwise the first is at the top.
      const start = n === 4 ? Math.PI / 4 : Math.PI / 2;
      return Array.from({ length: n }, (_, k) => {
        const a = start + (2 * Math.PI * k) / n;
        return hole(w / 2 + (q.pcd / 2) * Math.cos(a), h / 2 + (q.pcd / 2) * Math.sin(a));
      });
    }
  }
}

/** "4× Ø13, 1× Ø20": the holes counted by diameter, biggest first. */
export function holesSummary(holes: PlateHole[]): string {
  const byD = new Map<number, number>();
  for (const x of holes) byD.set(x.d, (byD.get(x.d) ?? 0) + 1);
  return [...byD]
    .sort((a, b) => b[0] - a[0])
    .map(([d, n]) => `${n}× Ø${String(d).replace(".", ",")}`)
    .join(", ");
}
