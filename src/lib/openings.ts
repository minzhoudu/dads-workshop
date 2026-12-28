import { planFill, type FillPlan, type PanelPlace } from "@/lib/panels";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { add, cross, dot, len, mul, sub, unitVector } from "@/lib/viewer3d/vec";

/** The bars a frame opening is found among: lying in one plane. */
interface BarPlane {
  n: Vec3;
  /** dot(p, n) of the plane's points. */
  off: number;
  bars: number[];
}

interface Bar {
  i: number;
  a: Vec3;
  b: Vec3;
  dir: Vec3;
  mid: Vec3;
  /** Half the profile's larger side, mm. */
  half: number;
  size: number;
}

/** An opening of a frame found under the pointer: a plate to fill it, from the bars around it. */
export interface Opening {
  plan: FillPlan;
  bars: number[];
  /** The point of the opening that was pointed at. */
  at: Vec3;
  /** How far along the ray it lies. */
  t: number;
}

const planesMemo = new WeakMap<MemberDraft[], { byCode: Map<string, ProfileLite>; bars: Bar[]; planes: BarPlane[] }>();

/** The bars' planes: each pair of crossing bars that lie in one plane gives one; bars in it are gathered. */
function planesOf(members: MemberDraft[], byCode: Map<string, ProfileLite>) {
  const known = planesMemo.get(members);
  if (known && known.byCode === byCode) return known;
  const bars: Bar[] = members.flatMap((m, i) => {
    const p = byCode.get(m.profileCode);
    const d = sub(m.b, m.a);
    if (!p || len(d) < 1) return [];
    const size = Math.max(p.widthMm, p.heightMm);
    return [{ i, a: m.a, b: m.b, dir: unitVector(d), mid: mul(add(m.a, m.b), 0.5), half: size / 2, size }];
  });
  const planes: BarPlane[] = [];
  for (let x = 0; x < bars.length; x++) {
    for (let y = x + 1; y < bars.length; y++) {
      const c = cross(bars[x].dir, bars[y].dir);
      if (len(c) < 0.3) continue;
      let n = unitVector(c);
      const k = [0, 1, 2].reduce((best, j) => (Math.abs(n[j]) > Math.abs(n[best]) ? j : best), 0);
      if (n[k] < 0) n = mul(n, -1);
      const [o1, o2] = [dot(bars[x].mid, n), dot(bars[y].mid, n)];
      if (Math.abs(o1 - o2) > Math.max(bars[x].half, bars[y].half) + 1) continue;
      const off = (o1 + o2) / 2;
      if (planes.some((q) => dot(q.n, n) > 0.999 && Math.abs(q.off - off) < 2)) continue;
      planes.push({ n, off, bars: [] });
    }
  }
  for (const q of planes) {
    q.bars = bars.filter((b) => Math.abs(dot(b.dir, q.n)) < 0.05 && Math.abs(dot(b.mid, q.n) - q.off) <= b.half + 1).map((b) => b.i);
  }
  const out = { byCode, bars, planes: planes.filter((q) => q.bars.length >= 3) };
  planesMemo.set(members, out);
  return out;
}

/**
 * The bars nearest point `p` on each of the four sides in the plane (along `e1` and `e2` both ways),
 * of `list`; null when `p` lies on a bar or fewer than three sides are closed.
 */
function ringAround(list: Bar[], p: Vec3, e1: Vec3, e2: Vec3): number[] | null {
  const P = [dot(p, e1), dot(p, e2)];
  const best: { d: number; i: number }[] = [
    { d: Infinity, i: -1 },
    { d: Infinity, i: -1 },
    { d: Infinity, i: -1 },
    { d: Infinity, i: -1 },
  ];
  for (const b of list) {
    const A = [dot(b.a, e1) - P[0], dot(b.a, e2) - P[1]];
    const B = [dot(b.b, e1) - P[0], dot(b.b, e2) - P[1]];
    const D = [B[0] - A[0], B[1] - A[1]];
    const L2 = D[0] * D[0] + D[1] * D[1];
    // The point lies on the bar itself: that is no opening.
    const s = L2 > 0 ? Math.max(0, Math.min(1, -(A[0] * D[0] + A[1] * D[1]) / L2)) : 0;
    if (Math.hypot(A[0] + D[0] * s, A[1] + D[1] * s) < b.half) return null;
    // Where the bar crosses the lines through the point along each axis.
    for (const axis of [0, 1] as const) {
      const other = 1 - axis;
      if (Math.abs(D[other]) < 1e-9) continue;
      const k = -A[other] / D[other];
      if (k < -0.001 || k > 1.001) continue;
      const at = A[axis] + D[axis] * k;
      const slot = axis * 2 + (at > 0 ? 0 : 1);
      if (Math.abs(at) < best[slot].d) best[slot] = { d: Math.abs(at), i: b.i };
    }
  }
  const sides = best.filter((x) => x.i >= 0);
  return sides.length >= 3 ? [...new Set(sides.map((x) => x.i))] : null;
}

/**
 * The frame opening a ray from the eye passes through first (nearer than `maxT`, where a part in
 * front would hide it): the bars around the point, or, between thin infill bars (a gate's pickets),
 * the opening of the frame of the strongest bars around it.
 */
export function openingAt(
  members: MemberDraft[],
  byCode: Map<string, ProfileLite>,
  ray: { o: Vec3; d: Vec3 },
  maxT = Infinity,
  skip?: ReadonlySet<number>,
): Opening | null {
  const { bars, planes } = planesOf(members, byCode);
  const byIndex = new Map(bars.map((b) => [b.i, b]));
  let found: Opening | null = null;
  for (const q of planes) {
    const dn = dot(ray.d, q.n);
    if (Math.abs(dn) < 0.08) continue;
    const t = (q.off - dot(ray.o, q.n)) / dn;
    if (t <= 0 || t >= maxT || (found && t >= found.t)) continue;
    const at = add(ray.o, mul(ray.d, t));
    const list = q.bars.flatMap((i) => (skip?.has(i) ? [] : [byIndex.get(i)!]));
    if (list.length < 3) continue;
    const e1 = unitVector(sub(list[0].dir, mul(q.n, dot(list[0].dir, q.n))));
    const e2 = cross(q.n, e1);
    const around = ringAround(list, at, e1, e2);
    if (!around) continue;
    const strong = Math.max(...around.map((i) => byIndex.get(i)!.size));
    const frame = ringAround(
      list.filter((b) => b.size >= strong),
      at,
      e1,
      e2,
    );
    const picked = frame ?? around;
    const plan = planFill(members, byCode, picked, at);
    if ("error" in plan) continue;
    found = { plan, bars: picked, at, t };
  }
  return found;
}

/** Where a plate filling an opening goes when nothing else is chosen: on top of a lying frame, in the middle of a standing one. */
export const fillPlace = (n: Vec3): PanelPlace => (Math.abs(n[1]) > 0.7 ? "over+" : "inside0");
