import type { MemberDraft, ProfileLite } from "@/lib/types";
import { boundsOf, translate } from "./ops";
import { round1, worldDelta, type P2, type ViewDef } from "./views";

/** Axis-aligned box in view coordinates (y down). */
export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type GapDir = "left" | "right" | "up" | "down";

/** Clear distance from a box to the nearest piece on one side, with where to draw it. */
export interface Gap {
  dir: GapDir;
  /** Clear distance between the facing faces, in mm. */
  gap: number;
  from: P2;
  to: P2;
  /** Index of the neighbouring piece. */
  neighbor: number;
  /** Same as the gap on the opposite side, or as the next gap in the same direction. */
  equal?: boolean;
  /** A gap further along a row of pieces, shown because it equals the first one. */
  chained?: boolean;
}

export interface Placed {
  i: number;
  r: Rect;
}

/** Below this, two gaps count as equal and a piece counts as touching its neighbour. */
export const EQUAL_MM = 0.5;

export function rectOf(view: ViewDef, m: MemberDraft, byCode: Map<string, ProfileLite>): Rect {
  return boundsOf(view, [m], byCode);
}

export function unionRect(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    minY: Math.min(...rects.map((r) => r.minY)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    maxY: Math.max(...rects.map((r) => r.maxY)),
  };
}

export const shiftRect = (r: Rect, d: P2): Rect => ({ minX: r.minX + d[0], maxX: r.maxX + d[0], minY: r.minY + d[1], maxY: r.maxY + d[1] });

const horizontal = (dir: GapDir) => dir === "left" || dir === "right";
export const opposite = (dir: GapDir): GapDir => ({ left: "right", right: "left", up: "down", down: "up" })[dir] as GapDir;

/** The nearest piece on one side of `t` that faces it (overlaps it across the gap), and the gap. */
export function nearest(t: Rect, others: Placed[], dir: GapDir): Gap | null {
  let best: Gap | null = null;
  for (const { i, r } of others) {
    let gap: number;
    let lo: number;
    let hi: number;
    if (horizontal(dir)) {
      lo = Math.max(t.minY, r.minY);
      hi = Math.min(t.maxY, r.maxY);
      gap = dir === "right" ? r.minX - t.maxX : t.minX - r.maxX;
    } else {
      lo = Math.max(t.minX, r.minX);
      hi = Math.min(t.maxX, r.maxX);
      gap = dir === "down" ? r.minY - t.maxY : t.minY - r.maxY;
    }
    // Must face the box across a real gap. Pieces that touch or cross it (welded infill bars,
    // a post through a rail) are looked past, to the next piece with an opening in between.
    if (hi - lo < EQUAL_MM || gap < EQUAL_MM) continue;
    if (best && gap >= best.gap) continue;
    const mid = (lo + hi) / 2;
    const [from, to]: [P2, P2] = horizontal(dir)
      ? dir === "right"
        ? [[t.maxX, mid], [r.minX, mid]]
        : [[t.minX, mid], [r.maxX, mid]]
      : dir === "down"
        ? [[mid, t.maxY], [mid, r.minY]]
        : [[mid, t.minY], [mid, r.maxY]];
    best = { dir, gap, from, to, neighbor: i };
  }
  return best;
}

/**
 * Gaps from the box to its nearest neighbours on all four sides. Two gaps are marked equal when
 * opposite gaps match, or when a gap matches the next one along the same row (then that one is
 * included too, as a chained gap), the way spacing guides work in drawing programs.
 */
export function neighborGaps(t: Rect, others: Placed[]): Gap[] {
  const out: Gap[] = [];
  const found = new Map<GapDir, Gap>();
  for (const dir of ["left", "right", "up", "down"] as const) {
    const g = nearest(t, others, dir);
    if (g) found.set(dir, g);
  }
  for (const [dir, g] of found) {
    const opp = found.get(opposite(dir));
    if (opp && Math.abs(opp.gap - g.gap) < EQUAL_MM) g.equal = true;
    const n = others.find((o) => o.i === g.neighbor);
    const next = n ? nearest(n.r, others.filter((o) => o.i !== g.neighbor), dir) : null;
    if (next && next.gap >= EQUAL_MM && Math.abs(next.gap - g.gap) < EQUAL_MM) {
      g.equal = true;
      out.push({ ...next, equal: true, chained: true });
    }
    out.push(g);
  }
  return out;
}

/**
 * Nudges a moving box so its gaps come out equal: centred between its neighbours, or matching
 * the next gap along a row. Only corrections smaller than `tol` are made, so the box "clicks"
 * into place near the spot and moves freely elsewhere.
 */
export function snapEqualGaps(t: Rect, others: Placed[], tol: number): { d: P2; axes: { h: boolean; v: boolean } } {
  const d: P2 = [0, 0];
  const axes = { h: false, v: false };
  for (const [neg, pos, k] of [
    ["left", "right", 0],
    ["up", "down", 1],
  ] as const) {
    const a = nearest(t, others, neg);
    const b = nearest(t, others, pos);
    const options: number[] = [];
    // Centred between both neighbours: moving by c makes gap(a) + c = gap(b) − c.
    if (a && b) options.push((b.gap - a.gap) / 2);
    // Same gap as the next one along the row, on either side. Moving by c grows the gap on the
    // negative side (left/up) by c and shrinks the one on the positive side by c.
    for (const [g, dir, sign] of [
      [a, neg, 1],
      [b, pos, -1],
    ] as const) {
      if (!g) continue;
      const n = others.find((o) => o.i === g.neighbor);
      const next = n ? nearest(n.r, others.filter((o) => o.i !== g.neighbor), dir) : null;
      if (next && next.gap >= EQUAL_MM) options.push(sign * (next.gap - g.gap));
    }
    const best = options.filter((c) => Math.abs(c) <= tol).sort((x, y) => Math.abs(x) - Math.abs(y))[0];
    if (best !== undefined) {
      d[k] = best;
      if (k === 0) axes.h = true;
      else axes.v = true;
    }
  }
  return { d, axes };
}

export type Axis2 = "h" | "v";

/**
 * Spreads the pieces so the clear gaps between them are equal along one screen axis. The two
 * outermost pieces stay where they are. Returns all members, with the middle ones moved.
 */
export function distribute(
  view: ViewDef,
  members: MemberDraft[],
  indices: number[],
  byCode: Map<string, ProfileLite>,
  axis: Axis2,
): MemberDraft[] {
  if (indices.length < 3) return members;
  const k = axis === "h" ? 0 : 1;
  const lo = (r: Rect) => (k === 0 ? r.minX : r.minY);
  const hi = (r: Rect) => (k === 0 ? r.maxX : r.maxY);
  const items = indices
    .map((i) => ({ i, r: rectOf(view, members[i], byCode) }))
    .sort((p, q) => lo(p.r) + hi(p.r) - (lo(q.r) + hi(q.r)));
  const first = items[0].r;
  const last = items[items.length - 1].r;
  const sizes = items.reduce((s, it) => s + hi(it.r) - lo(it.r), 0);
  const gap = (hi(last) - lo(first) - sizes) / (items.length - 1);
  const moved = new Map<number, MemberDraft>();
  let cursor = hi(first) + gap;
  for (const it of items.slice(1, -1)) {
    const shift = round1(cursor - lo(it.r));
    moved.set(it.i, translate(members[it.i], worldDelta(view, k === 0 ? [shift, 0] : [0, shift])));
    cursor += hi(it.r) - lo(it.r) + gap;
  }
  return members.map((m, i) => moved.get(i) ?? m);
}

/** How far to move a box along one axis to centre it between its two neighbours, if it has both. */
export function centerShift(t: Rect, others: Placed[], axis: Axis2): number | null {
  const a = nearest(t, others, axis === "h" ? "left" : "up");
  const b = nearest(t, others, axis === "h" ? "right" : "down");
  return a && b ? round1((b.gap - a.gap) / 2) : null;
}

/**
 * Lines a moving box up with the other pieces: its left/right/centre (and top/bottom/centre)
 * onto theirs, when within `tol`. Returns the correction per axis, if any.
 */
export function snapAlign(t: Rect, others: Placed[], tol: number): { d: [number | null, number | null] } {
  const out: [number | null, number | null] = [null, null];
  for (const k of [0, 1] as const) {
    const lines = (r: Rect) => (k === 0 ? [r.minX, r.maxX, (r.minX + r.maxX) / 2] : [r.minY, r.maxY, (r.minY + r.maxY) / 2]);
    const mine = lines(t);
    let best: number | null = null;
    for (const { r } of others) {
      for (const o of lines(r)) {
        for (const v of mine) {
          const c = o - v;
          if (Math.abs(c) <= tol && (best === null || Math.abs(c) < Math.abs(best))) best = c;
        }
      }
    }
    out[k] = best;
  }
  return { d: out };
}
