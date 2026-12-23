import { toUnit } from "@/lib/format";
import { tr } from "@/lib/i18n";
import { fittingsOnLength } from "@/lib/fittings";
import { distance } from "@/lib/geometry";
import type { MemberDraft, Vec3 } from "@/lib/types";
import { roundVec } from "./views";

/** Ends closer than this along the stretch direction count as one node. */
const NODE_TOL = 0.5;
/** What a stretch must leave between the parts that stay and the parts that move, in mm. */
export const MIN_GAP = 10;

const dot = (p: Vec3, d: Vec3) => p[0] * d[0] + p[1] * d[1] + p[2] * d[2];

export interface Stretched {
  members: MemberDraft[];
  /** Pieces moved whole and pieces made longer or shorter. */
  moved: number;
  stretched: number;
}

/**
 * Where a stretch cuts the model: in the gap between piece ends (along `dir`) that holds `at`, or the
 * gap just past `at` when an end lies right there. `lo` is the last end that stays, `hi` the first that moves.
 */
export function stretchGap(members: MemberDraft[], dir: Vec3, at: number): { lo: number; hi: number } | null {
  const ts = members.flatMap((m) => [dot(m.a, dir), dot(m.b, dir)]).sort((x, y) => x - y);
  let lo = -Infinity;
  let hi = Infinity;
  for (const t of ts) {
    if (t <= at + NODE_TOL) lo = t;
    else {
      hi = t;
      break;
    }
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? { lo, hi } : null;
}

/**
 * Where to cut when a piece at `from` (its nearest coordinate along `dir`) is pulled away from the
 * model's middle `centre`: the widest empty gap between piece ends that lies wholly before the piece,
 * preferring its half of the model and, among equal gaps, the one nearest the piece. So pulling a
 * table's leg lengthens the frame rails, not the few millimetres between a rail's end and the leg.
 * Returns a coordinate inside that gap, to pass to `stretch` as `at`; null when nothing lies before.
 */
export function pullCut(members: MemberDraft[], dir: Vec3, from: number, centre: number): number | null {
  const ts = [...new Set(members.flatMap((m) => [dot(m.a, dir), dot(m.b, dir)]).map((t) => Math.round(t / NODE_TOL) * NODE_TOL))].sort((x, y) => x - y);
  const gaps: { lo: number; hi: number }[] = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    if (ts[k + 1] <= from + NODE_TOL && ts[k + 1] - ts[k] > NODE_TOL) gaps.push({ lo: ts[k], hi: ts[k + 1] });
  }
  if (!gaps.length) return null;
  const half = gaps.filter((g) => (g.lo + g.hi) / 2 >= centre - NODE_TOL);
  const pool = half.length ? half : gaps;
  let best = pool[0];
  for (const g of pool) {
    const w = g.hi - g.lo;
    const bw = best.hi - best.lo;
    if (w > bw + 1 || (Math.abs(w - bw) <= 1 && g.hi > best.hi)) best = g;
  }
  return (best.lo + best.hi) / 2;
}

/**
 * Stretches the model like pulling a frame apart by hand: every end past a cut across `dir` moves
 * `delta` mm along `dir` (a unit vector), so pieces wholly past it shift and pieces crossing it get
 * longer (or shorter, with a negative `delta`). Ends that met still meet, so joints and miters hold.
 * The cut goes through the gap that holds `at` (see `stretchGap`).
 */
export function stretch(members: MemberDraft[], dir: Vec3, at: number, delta: number): Stretched | { error: string } {
  const gap = stretchGap(members, dir, at);
  if (!gap) return { error: tr("Ovde nema šta da se razvuče: sa jedne strane nema nijednog dela.") };
  const room = gap.hi - gap.lo - MIN_GAP;
  if (delta < -room) {
    return { error: room >= 1 ? tr("Odavde može da se skrati najviše {0} mm.", toUnit(Math.floor(room))) : tr("Ovde ne može da se skrati.") };
  }
  const cut = (gap.lo + gap.hi) / 2;
  const shift = (p: Vec3): Vec3 => (dot(p, dir) > cut ? roundVec([p[0] + dir[0] * delta, p[1] + dir[1] * delta, p[2] + dir[2] * delta]) : p);
  let moved = 0;
  let stretched = 0;
  const next = members.map((m) => {
    const a = shift(m.a);
    const b = shift(m.b);
    if (a === m.a && b === m.b) return m;
    if (a !== m.a && b !== m.b) moved++;
    else stretched++;
    const out = { ...m, a, b };
    if (a !== m.a && b === m.b) {
      // Holes and hardware are measured from A: when A is the end that moves, they keep their place from B.
      const [was, now] = [distance(m.a, m.b), distance(a, b)];
      if (m.holes) out.holes = m.holes.map((h) => ({ ...h, at: Math.round((h.at + now - was) * 10) / 10 }));
      if (m.fittings) out.fittings = fittingsOnLength(m.fittings, was, now, true);
    }
    return out;
  });
  return { members: next, moved, stretched };
}
