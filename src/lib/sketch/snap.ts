import type { MemberDraft } from "@/lib/types";
import { dist2, project, round1, type P2, type ViewDef } from "./views";

export type SnapKind = "kraj" | "sredina" | "na šipki";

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
