import { number } from "./format";
import { depthSize, distance } from "./geometry";
import type { MemberDraft, ProfileLite, Vec3 } from "./types";

/**
 * Corner joints between pieces. A piece's ends `a`/`b` are always where its centreline is cut.
 * - Butt (sučeono): both ends are square; one piece runs through the corner and the other stops at its face.
 * - Miter (gerung): both centrelines end at the same corner point, each end flagged `miterA`/`miterB`;
 *   the cut bisects the angle between the pieces, so the outer edge is longer than the centreline
 *   and the inner edge shorter.
 */

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
const r1 = (v: number) => Math.round(v * 10) / 10;
const roundV = (v: Vec3): Vec3 => [r1(v[0]), r1(v[1]), r1(v[2])];

/** Two flagged ends closer than this (mm) meet in a miter. */
export const JOIN_TOLERANCE = 1.5;
/** Centrelines further apart than this (mm) do not meet. */
const SKEW_TOLERANCE = 2;

export interface SectionFrame {
  /** Unit vector along the piece, from a to b. */
  dir: Vec3;
  /** The larger side of the section points along `ex`, the smaller along `ey`. */
  ex: Vec3;
  ey: Vec3;
  length: number;
}

/**
 * How the section of the piece from `a` to `b` is turned: the larger side points along the model's
 * depth (Z), as the 2D views assume; a piece that itself runs along Z turns it to X. The 3D view
 * places profiles with the same frame. Null for a piece of no length.
 */
export function sectionFrame(a: Vec3, b: Vec3): SectionFrame | null {
  const d = sub(b, a);
  const length = len(d);
  if (length < 0.5) return null;
  const dir = mul(d, 1 / length);
  const ref: Vec3 = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const ex = unit(sub(ref, mul(dir, dot(ref, dir))));
  const ey = cross(dir, ex);
  return { dir, ex, ey, length };
}

type Section = Pick<ProfileLite, "kind" | "widthMm" | "heightMm">;

const isRound = (p: Section) => p.kind === "round_tube" || p.kind === "round_bar";

/** The furthest the section reaches in direction `v` (scaled by |v|): max of v·s over the section's points s. */
function reach(v: Vec3, f: SectionFrame, p: Section): number {
  const big = Math.max(p.widthMm, p.heightMm) / 2;
  const small = Math.min(p.widthMm, p.heightMm) / 2;
  const vx = dot(v, f.ex);
  const vy = dot(v, f.ey);
  return isRound(p) ? big * Math.hypot(vx, vy) : Math.abs(vx) * big + Math.abs(vy) * small;
}

export interface EndCut {
  /**
   * How far the cut reaches past the centreline end, per mm of offset from the centreline:
   * at section point s (perpendicular to the piece) the piece ends `k·s` mm further out.
   * Zero for a square cut.
   */
  k: Vec3;
  /** Saw angle from square, in degrees: 0 for a square cut, 45 for the corner of a rectangular frame. */
  angle: number;
  /** The piece this end is mitered to, or null. */
  partner: number | null;
}

export interface MemberCut {
  a: EndCut;
  b: EndCut;
  /** Length along the centreline, mm. */
  centreMm: number;
  /** Length at the longest and shortest edge, mm; both equal the centreline length for square ends. */
  longMm: number;
  shortMm: number;
}

const SQUARE: EndCut = { k: [0, 0, 0], angle: 0, partner: null };

export const isMitered = (c: MemberCut) => c.a.partner !== null || c.b.partner !== null;

/** The end cuts in words, e.g. "gerung 45° / 45° · unutra 920 mm", or null for square ends. */
export function cutSummary(c: MemberCut): string | null {
  if (!isMitered(c)) return null;
  const [x, y] = [c.a.angle, c.b.angle].map((v) => Math.round(v * 10) / 10).sort((p, q) => q - p);
  const ends = y > 0 ? `gerung ${number(x)}° / ${number(y)}°` : `gerung ${number(x)}° / ravno`;
  const short = Math.round(c.shortMm);
  return short < Math.round(c.longMm) ? `${ends} · unutra ${number(short)} mm` : ends;
}

/** Unit vector from the end `end` into the piece. */
function inward(m: MemberDraft, end: "a" | "b"): Vec3 {
  return unit(end === "a" ? sub(m.b, m.a) : sub(m.a, m.b));
}

/**
 * The cut of every piece: each flagged end is paired with the nearest flagged end of another,
 * non-parallel piece at the same point; an end without a partner is cut square.
 */
export function resolveCuts(members: MemberDraft[], byCode: Map<string, ProfileLite>): MemberCut[] {
  const flagged: { i: number; end: "a" | "b"; p: Vec3 }[] = [];
  members.forEach((m, i) => {
    if (m.miterA) flagged.push({ i, end: "a", p: m.a });
    if (m.miterB) flagged.push({ i, end: "b", p: m.b });
  });

  const endCut = (i: number, end: "a" | "b", p: Vec3): EndCut => {
    const m = members[i];
    if (distance(m.a, m.b) < 0.5) return SQUARE;
    const u1 = inward(m, end);
    let best: { j: number; u2: Vec3; cos: number; d: number } | null = null;
    for (const f of flagged) {
      if (f.i === i) continue;
      const d = distance(f.p, p);
      if (d > JOIN_TOLERANCE || (best && d >= best.d)) continue;
      const o = members[f.i];
      if (distance(o.a, o.b) < 0.5) continue;
      const u2 = inward(o, f.end);
      const cos = dot(u1, u2);
      if (Math.abs(cos) > 0.9998) continue;
      best = { j: f.i, u2, cos, d };
    }
    if (!best) return SQUARE;
    // The cut plane bisects the corner; past the centreline end it reaches k·s at section offset s.
    const perp = sub(best.u2, mul(u1, best.cos));
    const k = mul(perp, -1 / (1 - best.cos));
    return { k, angle: (Math.atan(len(k)) * 180) / Math.PI, partner: best.j };
  };

  return members.map((m, i) => {
    const centre = distance(m.a, m.b);
    const a = m.miterA ? endCut(i, "a", m.a) : SQUARE;
    const b = m.miterB ? endCut(i, "b", m.b) : SQUARE;
    const profile = byCode.get(m.profileCode);
    const frame = sectionFrame(m.a, m.b);
    const spread = profile && frame && (a.partner !== null || b.partner !== null) ? reach(add(a.k, b.k), frame, profile) : 0;
    return { a, b, centreMm: centre, longMm: centre + spread, shortMm: centre - spread };
  });
}

/** Where the centrelines of two pieces cross, or why they do not. */
function crossing(m1: MemberDraft, m2: MemberDraft): { p: Vec3; cos: number } | { error: string } {
  const d1 = unit(sub(m1.b, m1.a));
  const d2 = unit(sub(m2.b, m2.a));
  const b = dot(d1, d2);
  const den = 1 - b * b;
  if (den < 1e-6) return { error: "Šipke su paralelne – nemaju ugao koji bi se spojio." };
  const w0 = sub(m1.a, m2.a);
  const d = dot(d1, w0);
  const e = dot(d2, w0);
  const q1 = add(m1.a, mul(d1, (b * e - d) / den));
  const q2 = add(m2.a, mul(d2, (e - b * d) / den));
  if (distance(q1, q2) > SKEW_TOLERANCE) return { error: "Šipke nisu u istoj ravni, pa se ne seku." };
  return { p: mul(add(q1, q2), 0.5), cos: b };
}

/** The end of `m` nearest to the point `p`, if `p` lies within `reachMm` of it; otherwise null (a T, not a corner). */
function endNear(m: MemberDraft, p: Vec3, reachMm: number): "a" | "b" | null {
  const end = distance(m.a, p) <= distance(m.b, p) ? "a" : "b";
  return distance(m[end], p) <= reachMm ? end : null;
}

const flagKey = (end: "a" | "b") => (end === "a" ? "miterA" : "miterB");

interface Corner {
  p: Vec3;
  cos: number;
  ends: ["a" | "b", "a" | "b"];
}

function cornerOf(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): Corner | { error: string } {
  const m1 = members[i];
  const m2 = members[j];
  const c = crossing(m1, m2);
  if ("error" in c) return c;
  const p1 = byCode.get(m1.profileCode);
  const p2 = byCode.get(m2.profileCode);
  const reachMm = Math.max(p1 ? depthSize(p1) : 0, p2 ? depthSize(p2) : 0) + SKEW_TOLERANCE;
  const e1 = endNear(m1, c.p, reachMm);
  const e2 = endNear(m2, c.p, reachMm);
  if (!e1 || !e2) return { error: "Šipke se ne sustižu krajevima (spoj je u obliku slova T), pa ugao ne može da se napravi." };
  return { p: c.p, cos: c.cos, ends: [e1, e2] };
}

export type JointKind = "miter" | "butt" | "other";

export interface CornerInfo {
  /** Angle between the two pieces at the corner, degrees (90 for a rectangular frame). */
  angle: number;
  kind: JointKind;
  /** For a butt joint: the piece that runs through the corner. */
  through: number | null;
}

/** What kind of corner two pieces form, or why they form none. */
export function describeCorner(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): CornerInfo | { error: string } {
  const c = cornerOf(members, i, j, byCode);
  if ("error" in c) return c;
  const [e1, e2] = c.ends;
  const m1 = members[i];
  const m2 = members[j];
  const angle = (Math.acos(Math.max(-1, Math.min(1, dot(inward(m1, e1), inward(m2, e2))))) * 180) / Math.PI;
  if (m1[flagKey(e1)] && m2[flagKey(e2)] && distance(m1[e1], m2[e2]) <= JOIN_TOLERANCE) return { angle, kind: "miter", through: null };
  // A butt joint: one end reaches past the corner point and the other stops short of it.
  const past = (m: MemberDraft, e: "a" | "b") => dot(sub(m[e], c.p), inward(m, e)) < -0.5;
  const short = (m: MemberDraft, e: "a" | "b") => dot(sub(m[e], c.p), inward(m, e)) > 0.5;
  if (past(m1, e1) && short(m2, e2)) return { angle, kind: "butt", through: i };
  if (past(m2, e2) && short(m1, e1)) return { angle, kind: "butt", through: j };
  return { angle, kind: "other", through: null };
}

/** Joins two pieces at their corner with a miter: both centrelines end at the corner point, cut at half the angle. */
export function makeMiter(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): MemberDraft[] | { error: string } {
  const c = cornerOf(members, i, j, byCode);
  if ("error" in c) return c;
  const p = roundV(c.p);
  const next = [...members];
  for (const [idx, end] of [
    [i, c.ends[0]],
    [j, c.ends[1]],
  ] as const) {
    const m = next[idx];
    const other = end === "a" ? m.b : m.a;
    if (distance(other, p) < 1) return { error: "Šipka bi ostala bez dužine." };
    next[idx] = { ...m, [end]: p, [flagKey(end)]: true };
  }
  return next;
}

/**
 * Joins two pieces at a right-angle corner with a butt joint: `through` runs to the outer face of the
 * other piece and the other piece stops at its side; both ends are cut square.
 */
export function makeButt(
  members: MemberDraft[],
  i: number,
  j: number,
  through: number,
  byCode: Map<string, ProfileLite>,
): MemberDraft[] | { error: string } {
  const c = cornerOf(members, i, j, byCode);
  if ("error" in c) return c;
  if (Math.abs(c.cos) > 0.18) return { error: "Sučeoni spoj ovde ide samo za pravi ugao (90°). Za kose uglove koristi gerung." };
  const tIdx = through === i ? i : j;
  const oIdx = through === i ? j : i;
  const tEnd = c.ends[tIdx === i ? 0 : 1];
  const oEnd = c.ends[oIdx === i ? 0 : 1];
  const t = members[tIdx];
  const o = members[oIdx];
  const tProfile = byCode.get(t.profileCode);
  const oProfile = byCode.get(o.profileCode);
  const tFar = tEnd === "a" ? t.b : t.a;
  const oFar = oEnd === "a" ? o.b : o.a;
  const tOut = unit(sub(c.p, tFar));
  const oOut = unit(sub(c.p, oFar));
  const oFrame = sectionFrame(o.a, o.b);
  const tFrame = sectionFrame(t.a, t.b);
  if (!tProfile || !oProfile || !oFrame || !tFrame) return { error: "Nepoznat profil." };

  const tNew = roundV(add(c.p, mul(tOut, reach(tOut, oFrame, oProfile))));
  const oNew = roundV(sub(c.p, mul(oOut, reach(oOut, tFrame, tProfile))));
  if (distance(oFar, oNew) < 1) return { error: "Šipka bi ostala bez dužine." };

  const next = [...members];
  next[tIdx] = { ...t, [tEnd]: tNew, [flagKey(tEnd)]: false };
  next[oIdx] = { ...o, [oEnd]: oNew, [flagKey(oEnd)]: false };
  return next;
}
