import type { MemberDraft } from "@/lib/types";
import { dist2, project, round1, type P2, type ViewDef } from "./views";

export type SnapKind = "kraj" | "sredina" | "na šipki" | "ugao" | "ivica";

export interface Snap {
  p: P2;
  kind: SnapKind;
}

export interface Seg {
  a: P2;
  b: P2;
}

export function segments(view: ViewDef, members: MemberDraft[], exclude?: Set<number>): Seg[] {
  const out: Seg[] = [];
  members.forEach((m, i) => {
    if (!exclude?.has(i)) out.push({ a: project(view, m.a), b: project(view, m.b) });
  });
  return out;
}

/** Nearest endpoint or midpoint of another piece, within `tol`. */
export function snapToPoints(p: P2, segs: Seg[], tol: number): Snap | null {
  let best: Snap | null = null;
  let bestD = tol;
  for (const s of segs) {
    const mid: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
    for (const [q, kind] of [
      [s.a, "kraj"],
      [s.b, "kraj"],
      [mid, "sredina"],
    ] as const) {
      const d = dist2(p, q);
      if (d < bestD) {
        bestD = d;
        best = { p: [q[0], q[1]], kind };
      }
    }
  }
  return best;
}

/** Nearest point on the centerline of another piece, within `tol`. */
export function snapToSegments(p: P2, segs: Seg[], tol: number): Snap | null {
  let best: Snap | null = null;
  let bestD = tol;
  for (const s of segs) {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 < 1) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / len2));
    const q: P2 = [s.a[0] + t * dx, s.a[1] + t * dy];
    const d = dist2(p, q);
    if (d < bestD) {
      bestD = d;
      best = { p: [round1(q[0]), round1(q[1])], kind: "na šipki" };
    }
  }
  return best;
}

export function snapPoint(p: P2, segs: Seg[], tol: number): Snap | null {
  return snapToPoints(p, segs, tol) ?? snapToSegments(p, segs, tol * 0.8);
}

export function grid(p: P2, step: number): P2 {
  return [round1(Math.round(p[0] / step) * step), round1(Math.round(p[1] / step) * step)];
}

/**
 * Keeps the direction from `fixed` free unless it is within a few degrees of a multiple of 45°,
 * and rounds the length to `step`, so bars come out with clean lengths and right angles.
 */
export function polar(fixed: P2, p: P2, step: number, tolDeg = 5): P2 {
  const dx = p[0] - fixed[0];
  const dy = p[1] - fixed[1];
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) return p;
  let ang = Math.atan2(dy, dx);
  const deg = (ang * 180) / Math.PI;
  const near = Math.round(deg / 45) * 45;
  if (Math.abs(deg - near) < tolDeg) ang = (near * Math.PI) / 180;
  len = Math.max(step, Math.round(len / step) * step);
  return [round1(fixed[0] + len * Math.cos(ang)), round1(fixed[1] + len * Math.sin(ang))];
}

/**
 * Snap for measuring, to ends and middles of pieces, corners and edges of their outlines, and
 * centrelines, so both clear gaps (face to face) and centre distances can be measured. The
 * candidate nearest the pointer wins; points get a slight edge, since they are what one aims at.
 */
export function snapMeasure(p: P2, segs: Seg[], outlines: P2[][], tol: number, from: P2 | null = null): Snap | null {
  const POINT_BIAS = 0.6;
  let best: Snap | null = null;
  let bestScore = Infinity;
  const offer = (s: Snap | null, weight: number) => {
    if (!s) return;
    const score = dist2(p, s.p) * weight;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  };

  offer(snapToPoints(p, segs, tol), POINT_BIAS);
  let corner: Snap | null = null;
  let cornerD = tol;
  for (const poly of outlines) {
    for (const q of poly) {
      const d = dist2(p, q);
      if (d < cornerD) {
        cornerD = d;
        corner = { p: [round1(q[0]), round1(q[1])], kind: "ugao" };
      }
    }
  }
  offer(corner, POINT_BIAS);

  const edges: Seg[] = outlines.flatMap((poly) => poly.map((a, k) => ({ a, b: poly[(k + 1) % poly.length] })));
  // Measuring from a point to an edge: the spot straight across (plumb or level) is how a gap
  // is measured with a tape, so it is offered too.
  if (from) {
    let aligned: Snap | null = null;
    let alignedD = tol;
    for (const s of [...edges, ...segs]) {
      for (const k of [0, 1] as const) {
        const lo = Math.min(s.a[k], s.b[k]);
        const hi = Math.max(s.a[k], s.b[k]);
        if (hi - lo < 1e-6 || from[k] < lo || from[k] > hi) continue;
        const t = (from[k] - s.a[k]) / (s.b[k] - s.a[k]);
        const q: P2 = k === 0 ? [from[0], s.a[1] + t * (s.b[1] - s.a[1])] : [s.a[0] + t * (s.b[0] - s.a[0]), from[1]];
        const d = dist2(p, q);
        if (d < alignedD) {
          alignedD = d;
          aligned = { p: [round1(q[0]), round1(q[1])], kind: edges.includes(s) ? "ivica" : "na šipki" };
        }
      }
    }
    // Strongly preferred: only a point aimed at almost exactly beats it.
    offer(aligned, 0.2);
  }
  const onEdge = snapToSegments(p, edges, tol * 0.8);
  offer(onEdge && { ...onEdge, kind: "ivica" }, 1);
  offer(snapToSegments(p, segs, tol * 0.8), 1);
  return best;
}

/** Free point for measuring, rounded to 1 mm and kept level or plumb when close to it. */
export function measureFree(from: P2 | null, p: P2, tolDeg = 3): P2 {
  if (from) {
    const deg = Math.abs((Math.atan2(p[1] - from[1], p[0] - from[0]) * 180) / Math.PI);
    if (Math.min(deg, 180 - deg) < tolDeg) return [Math.round(p[0]), from[1]];
    if (Math.abs(deg - 90) < tolDeg) return [from[0], Math.round(p[1])];
  }
  return [Math.round(p[0]), Math.round(p[1])];
}
