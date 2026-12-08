import { number } from "./format";
import { depthSize, distance } from "./geometry";
import type { MemberDraft, ProfileLite, Vec3 } from "./types";

/**
 * Corner joints between pieces. A piece's ends `a`/`b` are always where its centreline is cut.
 * - Butt (sučeono): both ends are square; one piece runs through the corner and the other stops at its face.
 * - Miter (gerung): both centrelines end at the same corner point, each end flagged `miterA`/`miterB`;
 *   the cut bisects the angle between the pieces, so the outer edge is longer than the centreline
 *   and the inner edge shorter.
 * - Where three or more pieces meet (the corner of a table or a box), only two can be mitered to each
 *   other: the two flattest (the frame), as it is welded; the rest stop square against their sides.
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

interface FlaggedEnd {
  i: number;
  end: "a" | "b";
  p: Vec3;
}

/** Flagged ends gathered by the point they meet at (within `JOIN_TOLERANCE`), pieces of no length left out. */
function meetings(members: MemberDraft[]): FlaggedEnd[][] {
  const groups: FlaggedEnd[][] = [];
  members.forEach((m, i) => {
    if (distance(m.a, m.b) < 0.5) return;
    for (const end of ["a", "b"] as const) {
      if (!m[flagKey(end)]) continue;
      const f = { i, end, p: m[end] };
      const g = groups.find((x) => distance(x[0].p, f.p) <= JOIN_TOLERANCE);
      if (g) g.push(f);
      else groups.push([f]);
    }
  });
  return groups;
}

/** How upright a piece is: 0 lying flat, 1 standing. */
const upright = (m: MemberDraft) => Math.abs(m.b[1] - m.a[1]) / (distance(m.a, m.b) || 1);

/**
 * The two ends of a meeting that are mitered to each other: `prefer` when both are there, otherwise
 * the flattest pair (the frame of a table top, not its leg), then the longest. Parallel pieces
 * never pair. Null when no two can.
 */
function mitrePair(members: MemberDraft[], g: FlaggedEnd[], prefer?: [number, number]): [FlaggedEnd, FlaggedEnd] | null {
  let best: [FlaggedEnd, FlaggedEnd] | null = null;
  let bestScore = Infinity;
  for (let x = 0; x < g.length; x++) {
    for (let y = x + 1; y < g.length; y++) {
      const [f1, f2] = [g[x], g[y]];
      if (f1.i === f2.i) continue;
      const m1 = members[f1.i];
      const m2 = members[f2.i];
      if (Math.abs(dot(inward(m1, f1.end), inward(m2, f2.end))) > 0.9998) continue;
      const preferred = prefer && prefer.includes(f1.i) && prefer.includes(f2.i);
      const score = preferred ? -Infinity : (upright(m1) + upright(m2)) * 1e6 - distance(m1.a, m1.b) - distance(m2.a, m2.b);
      if (score < bestScore) {
        bestScore = score;
        best = [f1, f2];
      }
    }
  }
  return best;
}

/**
 * The cut of every piece: flagged ends that meet at one point are mitered in pairs, two to a
 * point (see `mitrePair`); an end without a partner is cut square.
 */
export function resolveCuts(members: MemberDraft[], byCode: Map<string, ProfileLite>): MemberCut[] {
  const partner = new Map<string, { j: number; end: "a" | "b" }>();
  for (const g of meetings(members)) {
    const pair = mitrePair(members, g);
    if (!pair) continue;
    const [f1, f2] = pair;
    partner.set(`${f1.i}${f1.end}`, { j: f2.i, end: f2.end });
    partner.set(`${f2.i}${f2.end}`, { j: f1.i, end: f1.end });
  }

  const endCut = (i: number, end: "a" | "b"): EndCut => {
    const other = partner.get(`${i}${end}`);
    if (!other) return SQUARE;
    const u1 = inward(members[i], end);
    const u2 = inward(members[other.j], other.end);
    const cos = dot(u1, u2);
    // The cut plane bisects the corner; past the centreline end it reaches k·s at section offset s.
    const perp = sub(u2, mul(u1, cos));
    const k = mul(perp, -1 / (1 - cos));
    return { k, angle: (Math.atan(len(k)) * 180) / Math.PI, partner: other.j };
  };

  return members.map((m, i) => {
    const centre = distance(m.a, m.b);
    const a = endCut(i, "a");
    const b = endCut(i, "b");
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

interface CornerPoint {
  p: Vec3;
  cos: number;
  ends: ["a" | "b", "a" | "b"];
}

function cornerOf(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): CornerPoint | { error: string } {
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
  // A mitered end at the corner point counts as running through: its outer side covers the corner.
  const past = (m: MemberDraft, e: "a" | "b") =>
    dot(sub(m[e], c.p), inward(m, e)) < -0.5 || (!!m[flagKey(e)] && distance(m[e], c.p) <= JOIN_TOLERANCE);
  const short = (m: MemberDraft, e: "a" | "b") => dot(sub(m[e], c.p), inward(m, e)) > 0.5;
  if (past(m1, e1) && short(m2, e2)) return { angle, kind: "butt", through: i };
  if (past(m2, e2) && short(m1, e1)) return { angle, kind: "butt", through: j };
  return { angle, kind: "other", through: null };
}

/** Most pieces whose corners are looked for at once (a frame of a few dozen pieces); pairs grow with the square. */
export const MAX_JOINT_PIECES = 40;

/** A corner between two pieces, as `describeCorner` sees it. */
export interface Corner {
  i: number;
  j: number;
  info: CornerInfo;
}

/** Corners among the given pieces (every pair that meets), and why the last pair that does not, does not. */
export function cornersAmong(members: MemberDraft[], selected: number[], byCode: Map<string, ProfileLite>): { corners: Corner[]; reason: string } {
  const corners: Corner[] = [];
  let reason = "";
  for (let p = 0; p < selected.length; p++) {
    for (let q = p + 1; q < selected.length; q++) {
      const info = describeCorner(members, selected[p], selected[q], byCode);
      if ("error" in info) reason = info.error;
      else corners.push({ i: selected[p], j: selected[q], info });
    }
  }
  return { corners, reason };
}

/** A butt joint needs a right angle (within 10°). */
export const isSquareCorner = (c: Corner) => Math.abs(c.info.angle - 90) < 10;

/** For "all butt": the more upright piece runs through, as stiles do on a gate; otherwise the longer one. */
export function throughOf(members: MemberDraft[], i: number, j: number): number {
  if (Math.abs(upright(members[i]) - upright(members[j])) > 0.01) return upright(members[i]) > upright(members[j]) ? i : j;
  return distance(members[i].a, members[i].b) >= distance(members[j].a, members[j].b) ? i : j;
}

/** Butt-joins every given corner, with `throughOf` deciding which piece runs through. */
export function makeButts(
  members: MemberDraft[],
  corners: { i: number; j: number }[],
  byCode: Map<string, ProfileLite>,
): MemberDraft[] | { error: string; pair: [number, number] } {
  let next = members;
  for (const { i, j } of corners) {
    const r = makeButt(next, i, j, throughOf(next, i, j), byCode);
    if ("error" in r) return { error: r.error, pair: [i, j] };
    next = r;
  }
  return next;
}

/** Joins two pieces at their corner with a miter: both centrelines end at the corner point, cut at half the angle. */
export function makeMiter(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): MemberDraft[] | { error: string } {
  const next = miterPair(members, i, j, byCode);
  return "error" in next ? next : settleMeetings(next, byCode, [i, j]);
}

/**
 * Miters every given corner, then settles the points where three or more pieces now meet: the
 * flattest two stay mitered and the rest stop against them (see `settleMeetings`). A corner that
 * cannot be mitered stops it with an error, or with `skipErrors` is left as it was.
 */
export function makeMiters(
  members: MemberDraft[],
  pairs: [number, number][],
  byCode: Map<string, ProfileLite>,
  skipErrors = false,
): MemberDraft[] | { error: string; pair: [number, number] } {
  let next = members;
  for (const pair of pairs) {
    const r = miterPair(next, pair[0], pair[1], byCode);
    if (!("error" in r)) next = r;
    else if (!skipErrors) return { error: r.error, pair };
  }
  return settleMeetings(next, byCode);
}

/**
 * Where three or more mitered ends meet, only two can be mitered to each other (`mitrePair`, with
 * `prefer` winning when both are there). Every other piece there loses its miter and is shortened
 * to stop square against the side of those two, like a table leg under a mitered top frame.
 */
function settleMeetings(members: MemberDraft[], byCode: Map<string, ProfileLite>, prefer?: [number, number]): MemberDraft[] {
  let next = members;
  for (const g of meetings(members)) {
    if (g.length < 3) continue;
    const pair = mitrePair(members, g, prefer);
    if (!pair) continue;
    const frames = pair.map((f) => ({ frame: sectionFrame(members[f.i].a, members[f.i].b), profile: byCode.get(members[f.i].profileCode) }));
    for (const f of g) {
      if (f === pair[0] || f === pair[1]) continue;
      const m = next[f.i];
      const far = f.end === "a" ? m.b : m.a;
      const out = unit(sub(f.p, far));
      const back = Math.max(0, ...frames.map((x) => (x.frame && x.profile ? reach(out, x.frame, x.profile) : 0)));
      const end = roundV(sub(f.p, mul(out, back)));
      if (distance(far, end) < 1) continue;
      if (next === members) next = [...members];
      next[f.i] = { ...m, [f.end]: end, [flagKey(f.end)]: false };
    }
  }
  return next;
}

/** `makeMiter` without settling the corner: both ends moved to the crossing point and flagged. */
function miterPair(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): MemberDraft[] | { error: string } {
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
