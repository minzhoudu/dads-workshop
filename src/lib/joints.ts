import { tr } from "@/lib/i18n";
import { number, roundLength, toUnit } from "./format";
import { depthSize, distance } from "./geometry";
import type { MemberDraft, ProfileLite, Vec3 } from "./types";

/**
 * Corner joints between pieces. A piece's ends `a`/`b` are always where its centreline is cut.
 * - Butt (sučeono): one piece runs through the corner (or past it, in a T) and the other stops at its
 *   side. At a right angle both ends are square; at any other angle the stopping end is flagged
 *   `fitA`/`fitB` and cut slanted so it lies flat against that side (a drawbar's diagonals against
 *   its spine). The cut follows whatever side the end touches, so it updates when pieces move.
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
/** A fitted end within this (mm) of another piece's side is cut against it. */
const FIT_TOLERANCE = 2;
/** A butt joint needs at least this angle between the pieces, degrees; sharper cuts would be all slant. */
const MIN_BUTT_ANGLE = 15;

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
 * depth (Z); a piece that itself runs along Z turns it to X. With `turned` (the piece's own flag) it
 * is a quarter turn from that, so a frame rail stands upright, and `roll` turns it further by that many
 * degrees (a purlin leaning with a sloping roof). The 2D outlines and the 3D view use the same frame.
 * Null for a piece of no length.
 */
export function sectionFrame(a: Vec3, b: Vec3, lie: SectionLie | boolean = false): SectionFrame | null {
  const d = sub(b, a);
  const length = len(d);
  if (length < 0.5) return null;
  const dir = mul(d, 1 / length);
  const ref: Vec3 = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const ex = unit(sub(ref, mul(dir, dot(ref, dir))));
  const ey = cross(dir, ex);
  const { turned = false, roll = 0 } = typeof lie === "boolean" ? { turned: lie } : lie;
  // A quarter turn about the axis puts the larger side where the smaller one was; the roll turns on.
  const t = ((turned ? 90 : 0) + roll) * (Math.PI / 180);
  if (t === 0) return { dir, ex, ey, length };
  const c = Math.cos(t);
  const s = Math.sin(t);
  const clean = (v: Vec3): Vec3 => v.map((x) => (Math.abs(x) < 1e-12 ? 0 : x)) as Vec3;
  return { dir, ex: clean(add(mul(ex, c), mul(ey, s))), ey: clean(add(mul(ex, -s), mul(ey, c))), length };
}

/** How a piece's section is turned about its axis: a quarter (`turned`) and a further `roll` in degrees. */
export interface SectionLie {
  turned?: boolean;
  roll?: number;
}

type Section = Pick<ProfileLite, "kind" | "widthMm" | "heightMm">;

const isRound = (p: Section) => p.kind === "round_tube" || p.kind === "round_bar";

/** The furthest the section reaches in direction `v` (scaled by |v|): max of v·s over the section's points s. */
export function sectionReach(v: Vec3, f: SectionFrame, p: Section): number {
  return reach(v, f, p);
}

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
  /** The piece whose side this end is cut to lie against (a slanted butt joint), or null. */
  host: number | null;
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

const SQUARE: EndCut = { k: [0, 0, 0], angle: 0, partner: null, host: null };

const slantedEnd = (e: EndCut) => e.angle > 0.05;
/** Whether either end is cut at an angle (a miter or a slanted butt), so it is drawn slanted. */
export const isSlanted = (c: MemberCut) => slantedEnd(c.a) || slantedEnd(c.b);

/** The end cuts in words, e.g. "gerung 45° / 45° · unutra 920 mm" or "kosi rez 45° / ravno", or null for square ends. */
export function cutSummary(c: MemberCut): string | null {
  if (!isSlanted(c)) return null;
  const ends = [c.a, c.b].filter(slantedEnd);
  const miter = ends.some((e) => e.partner !== null);
  const fit = ends.some((e) => e.host !== null);
  const word = miter && !fit ? tr("gerung") : fit && !miter ? tr("kosi rez") : tr("rez");
  const [x, y] = [c.a.angle, c.b.angle].map((v) => Math.round(v * 10) / 10).sort((p, q) => q - p);
  const text = `${word} ${number(x)}° / ${y > 0 ? `${number(y)}°` : tr("ravno")}`;
  const short = roundLength(c.shortMm);
  return short < roundLength(c.longMm) ? tr("{0} · unutra {1} mm", text, toUnit(short)) : text;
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

/** The sides of a section: outward normal and how far it lies from the centreline; a round section has one, facing `toward`. */
function sides(f: SectionFrame, p: Section, toward: Vec3): { n: Vec3; half: number; across: Vec3; acrossHalf: number }[] {
  const big = Math.max(p.widthMm, p.heightMm) / 2;
  const small = Math.min(p.widthMm, p.heightMm) / 2;
  if (isRound(p)) {
    const w = sub(toward, mul(f.dir, dot(toward, f.dir)));
    return len(w) < 1e-9 ? [] : [{ n: unit(w), half: big, across: [0, 0, 0], acrossHalf: Infinity }];
  }
  return [
    { n: f.ex, half: big, across: f.ey, acrossHalf: small },
    { n: mul(f.ex, -1), half: big, across: f.ey, acrossHalf: small },
    { n: f.ey, half: small, across: f.ex, acrossHalf: big },
    { n: mul(f.ey, -1), half: small, across: f.ex, acrossHalf: big },
  ];
}

/** The cut of an end with inward direction `u` lying against a side with outward normal `n`: `k` and the saw angle. */
function fitTo(u: Vec3, n: Vec3): { k: Vec3; angle: number } {
  const un = dot(u, n);
  const k = mul(sub(n, mul(u, un)), 1 / un);
  return { k, angle: (Math.atan(len(k)) * 180) / Math.PI };
}

/** The side of another piece that the end `end` of piece `i` lies on, facing the piece; null if none. */
function hostOf(members: MemberDraft[], byCode: Map<string, ProfileLite>, i: number, end: "a" | "b"): { j: number; n: Vec3 } | null {
  const m = members[i];
  const p = m[end];
  const u = inward(m, end);
  let best: { j: number; n: Vec3; err: number } | null = null;
  members.forEach((h, j) => {
    if (j === i) return;
    const prof = byCode.get(h.profileCode);
    const f = sectionFrame(h.a, h.b, h);
    if (!prof || !f || Math.abs(dot(u, f.dir)) > 0.999) return;
    const v = sub(p, h.a);
    const t = dot(v, f.dir);
    if (t < -FIT_TOLERANCE || t > f.length + FIT_TOLERANCE) return;
    const r = sub(v, mul(f.dir, t));
    for (const s of sides(f, prof, r)) {
      if (dot(s.n, u) < 0.02) continue;
      const err = Math.abs(dot(r, s.n) - s.half);
      if (err > FIT_TOLERANCE || Math.abs(dot(r, s.across)) > s.acrossHalf + FIT_TOLERANCE) continue;
      if (!best || err < best.err) best = { j, n: s.n, err };
    }
  });
  return best;
}

/**
 * The cut of every piece: flagged ends that meet at one point are mitered in pairs, two to a
 * point (see `mitrePair`); a fitted end is cut to lie against the side it touches; any other end is square.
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
    if (!other) {
      if (!members[i][fitKey(end)] || distance(members[i].a, members[i].b) < 0.5) return SQUARE;
      const host = hostOf(members, byCode, i, end);
      if (!host) return SQUARE;
      return { ...fitTo(inward(members[i], end), host.n), partner: null, host: host.j };
    }
    const u1 = inward(members[i], end);
    const u2 = inward(members[other.j], other.end);
    const cos = dot(u1, u2);
    // The cut plane bisects the corner; past the centreline end it reaches k·s at section offset s.
    const perp = sub(u2, mul(u1, cos));
    const k = mul(perp, -1 / (1 - cos));
    return { k, angle: (Math.atan(len(k)) * 180) / Math.PI, partner: other.j, host: null };
  };

  return members.map((m, i) => {
    const centre = distance(m.a, m.b);
    const a = endCut(i, "a");
    const b = endCut(i, "b");
    const profile = byCode.get(m.profileCode);
    const frame = sectionFrame(m.a, m.b, m);
    const spread = profile && frame && (slantedEnd(a) || slantedEnd(b)) ? reach(add(a.k, b.k), frame, profile) : 0;
    return { a, b, centreMm: centre, longMm: centre + spread, shortMm: centre - spread };
  });
}

/** Where the centrelines of two pieces cross, or why they do not. */
function crossing(m1: MemberDraft, m2: MemberDraft): { p: Vec3; cos: number } | { error: string } {
  const d1 = unit(sub(m1.b, m1.a));
  const d2 = unit(sub(m2.b, m2.a));
  const b = dot(d1, d2);
  const den = 1 - b * b;
  if (den < 1e-6) return { error: tr("Šipke su paralelne – nemaju ugao koji bi se spojio.") };
  const w0 = sub(m1.a, m2.a);
  const d = dot(d1, w0);
  const e = dot(d2, w0);
  const q1 = add(m1.a, mul(d1, (b * e - d) / den));
  const q2 = add(m2.a, mul(d2, (e - b * d) / den));
  if (distance(q1, q2) > SKEW_TOLERANCE) return { error: tr("Šipke nisu u istoj ravni, pa se ne seku.") };
  return { p: mul(add(q1, q2), 0.5), cos: b };
}

/** The end of `m` nearest to the point `p`, if `p` lies within `reachMm` of it; otherwise null (a T, not a corner). */
function endNear(m: MemberDraft, p: Vec3, reachMm: number): "a" | "b" | null {
  const end = distance(m.a, p) <= distance(m.b, p) ? "a" : "b";
  return distance(m[end], p) <= reachMm ? end : null;
}

/** Whether the point `p` on the line of `m` lies along the piece itself, give or take `tol`. */
function alongPiece(m: MemberDraft, p: Vec3, tol: number): boolean {
  const l = distance(m.a, m.b);
  if (l < 1e-6) return false;
  const t = dot(sub(p, m.a), sub(m.b, m.a)) / l;
  return t >= -tol && t <= l + tol;
}

const flagKey = (end: "a" | "b") => (end === "a" ? "miterA" : "miterB");
const fitKey = (end: "a" | "b") => (end === "a" ? "fitA" : "fitB");

/**
 * Where two pieces meet: their ends near the crossing point, or null for the piece that runs on past
 * it (a T, where only a butt joint fits).
 */
interface CornerPoint {
  p: Vec3;
  cos: number;
  ends: ["a" | "b" | null, "a" | "b" | null];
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
  if (!e1 && !e2) return { error: tr("Šipke se ukrštaju sredinom, pa tu nema spoja.") };
  // A piece without an end there must run past the spot itself, not just along its line.
  if ((!e1 && !alongPiece(m1, c.p, reachMm)) || (!e2 && !alongPiece(m2, c.p, reachMm))) return { error: tr("Šipke se ne dodiruju.") };
  return { p: c.p, cos: c.cos, ends: [e1, e2] };
}

export type JointKind = "miter" | "butt" | "other";

export interface CornerInfo {
  /** Angle between the two pieces at the corner, degrees (90 for a rectangular frame). */
  angle: number;
  kind: JointKind;
  /** For a butt joint: the piece that runs through the corner. */
  through: number | null;
  /** The piece that runs on past the joint (a T), which only a butt joint fits; null at a corner. */
  tee: number | null;
}

/** What kind of corner two pieces form, or why they form none. */
export function describeCorner(members: MemberDraft[], i: number, j: number, byCode: Map<string, ProfileLite>): CornerInfo | { error: string } {
  const c = cornerOf(members, i, j, byCode);
  if ("error" in c) return c;
  const [e1, e2] = c.ends;
  const m1 = members[i];
  const m2 = members[j];
  const short = (m: MemberDraft, e: "a" | "b") => dot(sub(m[e], c.p), inward(m, e)) > 0.5;
  if (!e1 || !e2) {
    // A T: the piece with an end there can only stop against the one running past.
    const [t, o, oe] = e1 ? [j, m1, e1] : [i, m2, e2!];
    const along = unit(sub(members[t].b, members[t].a));
    const angle = (Math.acos(Math.min(1, Math.abs(dot(along, inward(o, oe))))) * 180) / Math.PI;
    return { angle, kind: short(o, oe) ? "butt" : "other", through: short(o, oe) ? t : null, tee: t };
  }
  const angle = (Math.acos(Math.max(-1, Math.min(1, dot(inward(m1, e1), inward(m2, e2))))) * 180) / Math.PI;
  if (m1[flagKey(e1)] && m2[flagKey(e2)] && distance(m1[e1], m2[e2]) <= JOIN_TOLERANCE) return { angle, kind: "miter", through: null, tee: null };
  // A butt joint: one end reaches past the corner point and the other stops short of it.
  // A mitered end at the corner point counts as running through: its outer side covers the corner.
  const past = (m: MemberDraft, e: "a" | "b") => dot(sub(m[e], c.p), inward(m, e)) < -0.5 || (!!m[flagKey(e)] && distance(m[e], c.p) <= JOIN_TOLERANCE);
  if (past(m1, e1) && short(m2, e2)) return { angle, kind: "butt", through: i, tee: null };
  if (past(m2, e2) && short(m1, e1)) return { angle, kind: "butt", through: j, tee: null };
  return { angle, kind: "other", through: null, tee: null };
}

/** Most pieces whose corners are looked for at once (a frame of a few dozen pieces); pairs grow with the square. */
export const MAX_JOINT_PIECES = 40;

/** A corner between two pieces, as `describeCorner` sees it. */
export interface Corner {
  i: number;
  j: number;
  info: CornerInfo;
}

/**
 * Corners among the given pieces (every pair that meets), and why the last pair that does not, does not.
 * Two pieces that both meet a third running past them at that spot (the two diagonals of a drawbar
 * against its spine) are joined to it, not to each other, so their own corner is left out.
 */
export function cornersAmong(members: MemberDraft[], selected: number[], byCode: Map<string, ProfileLite>): { corners: Corner[]; reason: string } {
  const all: Corner[] = [];
  let reason = "";
  for (let p = 0; p < selected.length; p++) {
    for (let q = p + 1; q < selected.length; q++) {
      const info = describeCorner(members, selected[p], selected[q], byCode);
      if ("error" in info) reason = info.error;
      else all.push({ i: selected[p], j: selected[q], info });
    }
  }
  const teeOn = (x: number, k: number) => all.some((c) => c.info.tee === k && (c.i === x || c.j === x));
  const corners = all.filter((c) => c.info.tee !== null || !selected.some((k) => k !== c.i && k !== c.j && teeOn(c.i, k) && teeOn(c.j, k)));
  return { corners, reason };
}

/** Whether a butt joint here is cut square (a right angle, within 10°); otherwise the stopping piece gets a slanted cut. */
export const isSquareCorner = (c: Corner) => Math.abs(c.info.angle - 90) < 10;

/** The saw angle of the stopping piece in a butt joint at this corner, degrees from square. */
export const buttCutAngle = (c: Corner) => Math.round(Math.abs(90 - c.info.angle) * 10) / 10;

/** For "all butt": the more upright piece runs through, as stiles do on a gate; otherwise the longer one. */
export function throughOf(members: MemberDraft[], i: number, j: number): number {
  if (Math.abs(upright(members[i]) - upright(members[j])) > 0.01) return upright(members[i]) > upright(members[j]) ? i : j;
  return distance(members[i].a, members[i].b) >= distance(members[j].a, members[j].b) ? i : j;
}

/** Butt-joins every given corner: in a T the piece running past goes through, elsewhere `throughOf` decides. */
export function makeButts(
  members: MemberDraft[],
  corners: { i: number; j: number }[],
  byCode: Map<string, ProfileLite>,
): MemberDraft[] | { error: string; pair: [number, number] } {
  let next = members;
  // T joints first: pieces stopping against one running past settle before any corner between them.
  const tees = (c: { i: number; j: number }) => {
    const p = cornerOf(next, c.i, c.j, byCode);
    return "error" in p ? null : !p.ends[0] ? c.i : !p.ends[1] ? c.j : null;
  };
  const ordered = [...corners].sort((x, y) => Number(tees(y) !== null) - Number(tees(x) !== null));
  for (const { i, j } of ordered) {
    const tee = tees({ i, j });
    const r = makeButt(next, i, j, tee ?? throughOf(next, i, j), byCode);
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
    const frames = pair.map((f) => ({ frame: sectionFrame(members[f.i].a, members[f.i].b, members[f.i]), profile: byCode.get(members[f.i].profileCode) }));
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
  if (!c.ends[0] || !c.ends[1]) return { error: tr("Kod spoja u obliku slova T ide samo sučeono: jedna šipka prolazi, druga staje uz nju.") };
  const p = roundV(c.p);
  const next = [...members];
  for (const [idx, end] of [
    [i, c.ends[0]],
    [j, c.ends[1]],
  ] as const) {
    const m = next[idx];
    const other = end === "a" ? m.b : m.a;
    if (distance(other, p) < 1) return { error: tr("Šipka bi ostala bez dužine.") };
    next[idx] = { ...m, [end]: p, [flagKey(end)]: true, [fitKey(end)]: false };
  }
  return next;
}

/** Points around a section's outline, as offsets from the centreline (corners, or a circle's rim). */
export function sectionPoints(f: SectionFrame, p: Section): Vec3[] {
  const big = Math.max(p.widthMm, p.heightMm) / 2;
  const small = Math.min(p.widthMm, p.heightMm) / 2;
  if (isRound(p)) {
    return Array.from({ length: 16 }, (_, k) => add(mul(f.ex, big * Math.cos((k * Math.PI) / 8)), mul(f.ey, big * Math.sin((k * Math.PI) / 8))));
  }
  return [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([x, y]) => add(mul(f.ex, x * big), mul(f.ey, y * small)));
}

/**
 * Joins two pieces with a butt joint: `through` runs on and the other piece stops against its side.
 * At a right angle the stopping end is square; at any other angle it is flagged to be cut slanted,
 * lying flat against that side. At a corner the through piece is lengthened or shortened to cover the
 * other's end; in a T (it runs on past the joint) it is left as it is.
 */
export function makeButt(members: MemberDraft[], i: number, j: number, through: number, byCode: Map<string, ProfileLite>): MemberDraft[] | { error: string } {
  const c = cornerOf(members, i, j, byCode);
  if ("error" in c) return c;
  const tIdx = through === i ? i : j;
  const oIdx = through === i ? j : i;
  const tEnd = c.ends[tIdx === i ? 0 : 1];
  const oEnd = c.ends[oIdx === i ? 0 : 1];
  const t = members[tIdx];
  const o = members[oIdx];
  if (!oEnd) return { error: tr("{0} prolazi dalje, pa ona mora da bude ta koja prolazi.", o.label || tr("Ova šipka")) };
  const tProfile = byCode.get(t.profileCode);
  const oProfile = byCode.get(o.profileCode);
  const tFrame = sectionFrame(t.a, t.b, t);
  const oFrame = sectionFrame(o.a, o.b, o);
  if (!tProfile || !oProfile || !oFrame || !tFrame) return { error: tr("Nepoznat profil.") };
  const oFar = oEnd === "a" ? o.b : o.a;
  const oOut = unit(sub(c.p, oFar));
  const sin = Math.sqrt(Math.max(0, 1 - dot(oOut, tFrame.dir) ** 2));
  if (sin < Math.sin((MIN_BUTT_ANGLE * Math.PI) / 180)) return { error: tr("Ugao je preoštar za sučeoni spoj (manje od {0}°).", MIN_BUTT_ANGLE) };

  // The side of the through piece that faces the other piece, and where the other's centreline meets it.
  const toward = sub(oFar, c.p);
  const side = sides(tFrame, tProfile, toward).reduce<{ n: Vec3; half: number } | null>(
    (best, s) => (!best || dot(s.n, toward) > dot(best.n, toward) ? s : best),
    null,
  );
  if (!side || dot(oOut, side.n) > -1e-6) return { error: tr("Šipke se ne sustižu.") };
  const s = (side.half - dot(toward, side.n)) / dot(oOut, side.n);
  const oNew = roundV(add(oFar, mul(oOut, s)));
  if (distance(oFar, oNew) < 1) return { error: tr("Šipka bi ostala bez dužine.") };
  const square = -dot(oOut, side.n) > 0.9998;

  const next = [...members];
  next[oIdx] = { ...o, [oEnd]: oNew, [flagKey(oEnd)]: false, [fitKey(oEnd)]: !square };
  if (tEnd) {
    // At a corner the through piece reaches just past the other's end, wherever its cut lies.
    const tFar = tEnd === "a" ? t.b : t.a;
    const tOut = unit(sub(c.p, tFar));
    const k = square ? ([0, 0, 0] as Vec3) : fitTo(mul(oOut, -1), side.n).k;
    const covered = Math.max(0, ...sectionPoints(oFrame, oProfile).map((q) => dot(sub(add(add(oNew, q), mul(oOut, dot(k, q))), c.p), tOut)));
    const tNew = roundV(add(c.p, mul(tOut, covered)));
    if (distance(tFar, tNew) < 1) return { error: tr("Šipka bi ostala bez dužine.") };
    next[tIdx] = { ...t, [tEnd]: tNew, [flagKey(tEnd)]: false, [fitKey(tEnd)]: false };
  }
  return next;
}

/** Where `endsTo` puts an end that stops in the side of a piece running past: its near face, its centreline, or its far face. */
export type EndTo = "face" | "centre" | "outer";

/**
 * Moves every end of the pieces `indices` that stops in the side of another piece running past it
 * (a T, like a gate's infill bars between its rails) to that piece's near face, its centreline or
 * its far face. `moved` counts the pieces changed. Mitered ends and corners (where both pieces end)
 * are left alone and counted in `skipped`; free ends are not counted.
 */
export function endsTo(
  members: MemberDraft[],
  indices: number[],
  to: EndTo,
  byCode: Map<string, ProfileLite>,
): { members: MemberDraft[]; moved: number; skipped: number } {
  let next = members;
  const changed = new Set<number>();
  let skipped = 0;
  for (const i of indices) {
    for (const end of ["a", "b"] as const) {
      const m = next[i];
      if (!m) continue;
      if (m[flagKey(end)]) {
        skipped++;
        continue;
      }
      // The piece this end runs into: the nearest one it meets in a T; a corner partner only counts as skipped.
      let host: { j: number; p: Vec3 } | null = null;
      let corner = false;
      next.forEach((_, j) => {
        if (j === i) return;
        const c = cornerOf(next, i, j, byCode);
        if ("error" in c || c.ends[0] !== end) return;
        if (c.ends[1]) {
          corner = true;
          return;
        }
        if (!host || distance(m[end], c.p) < distance(m[end], host.p)) host = { j, p: c.p };
      });
      const h = host as { j: number; p: Vec3 } | null;
      // An end that also forms a corner (another piece ends there too) belongs to that corner's joint.
      if (corner) {
        skipped++;
        continue;
      }
      if (!h) continue;
      const far = end === "a" ? m.b : m.a;
      let out: MemberDraft | null = null;
      if (to === "face") {
        const r = makeButt(next, i, h.j, h.j, byCode);
        if (!("error" in r)) out = r[i];
      } else if (to === "centre") {
        out = { ...m, [end]: roundV(h.p), [flagKey(end)]: false, [fitKey(end)]: false };
      } else {
        const t = next[h.j];
        const tProfile = byCode.get(t.profileCode);
        const tFrame = sectionFrame(t.a, t.b, t);
        const oOut = unit(sub(h.p, far));
        const side =
          tProfile && tFrame
            ? sides(tFrame, tProfile, oOut).reduce<{ n: Vec3; half: number } | null>(
                (best, s) => (!best || dot(s.n, oOut) > dot(best.n, oOut) ? s : best),
                null,
              )
            : null;
        if (side && dot(oOut, side.n) > 0.05) {
          const s = (side.half - dot(sub(far, h.p), side.n)) / dot(oOut, side.n);
          out = { ...m, [end]: roundV(add(far, mul(oOut, s))), [flagKey(end)]: false, [fitKey(end)]: false };
        }
      }
      if (!out || distance(out.a, out.b) < 1) {
        skipped++;
        continue;
      }
      if (distance(out[end], m[end]) < 0.05 && !!out[fitKey(end)] === !!m[fitKey(end)]) continue;
      if (next === members) next = [...members];
      next[i] = out;
      changed.add(i);
    }
  }
  return { members: next, moved: changed.size, skipped };
}

/** How far (mm) above the piece it should rest on a bar may be, and still be leaned on it. */
const LEAN_REACH = 300;

/**
 * Leans each of the bars at `indices` on the bar it lies across underneath (a purlin on a sloping
 * rafter): its section is rolled about its own axis so a side lies flat on that bar's top side, and
 * the bar is moved straight off (or onto) that side until the two touch. Bars in `indices` are not
 * leaned on each other. `done` counts the bars changed; `missing` those with nothing under them.
 */
export function leanOn(members: MemberDraft[], indices: number[], byCode: Map<string, ProfileLite>): { members: MemberDraft[]; done: number; missing: number } {
  const chosen = new Set(indices);
  const up: Vec3 = [0, 1, 0];
  const next = [...members];
  let done = 0;
  let missing = 0;
  for (const i of indices) {
    const p = members[i];
    const pProf = byCode.get(p.profileCode);
    const lp = distance(p.a, p.b);
    if (!pProf || isRound(pProf) || lp < 0.5) {
      missing++;
      continue;
    }
    const dP = unit(sub(p.b, p.a));
    const pFrame = sectionFrame(p.a, p.b, p)!;
    let best: { n: Vec3; gap: number; w: Vec3; half: number } | null = null;
    members.forEach((h, j) => {
      if (j === i || chosen.has(j)) return;
      const hProf = byCode.get(h.profileCode);
      const lh = distance(h.a, h.b);
      if (!hProf || isRound(hProf) || lh < 0.5) return;
      const dH = unit(sub(h.b, h.a));
      const c = dot(dP, dH);
      if (Math.abs(c) > 0.98) return;
      // Closest points of the two centrelines; both must fall on the bars.
      const w0 = sub(p.a, h.a);
      const d = dot(dP, w0);
      const e = dot(dH, w0);
      const tP = (c * e - d) / (1 - c * c);
      const tH = (e - c * d) / (1 - c * c);
      const slack = Math.max(pProf.widthMm, pProf.heightMm, hProf.widthMm, hProf.heightMm);
      if (tP < -slack || tP > lp + slack || tH < -slack || tH > lh + slack) return;
      const w = sub(add(p.a, mul(dP, tP)), add(h.a, mul(dH, tH)));
      const hFrame = sectionFrame(h.a, h.b, h)!;
      const look = len(w) > 1e-6 ? unit(w) : up;
      // The side of the lower bar facing this one, which must face upwards.
      const n = [hFrame.ex, mul(hFrame.ex, -1), hFrame.ey, mul(hFrame.ey, -1)].reduce((b, f) => (dot(f, look) > dot(b, look) ? f : b));
      if (dot(n, up) < 0.2 || dot(w, n) <= 0) return;
      const half = reach(n, hFrame, hProf);
      const gap = dot(w, n) - half - reach(mul(n, -1), pFrame, pProf);
      if (gap > LEAN_REACH || gap < -(half + Math.max(pProf.widthMm, pProf.heightMm))) return;
      if (!best || Math.abs(gap) < Math.abs(best.gap)) best = { n, gap, w, half };
    });
    if (!best) {
      missing++;
      continue;
    }
    const { n, w, half } = best as { n: Vec3; gap: number; w: Vec3; half: number };
    // Roll so that one side of the section faces straight down onto that side: the one needing the
    // least change from how the bar lies now.
    const down = unit(mul(sub(n, mul(dP, dot(n, dP))), -1));
    const f0 = sectionFrame(p.a, p.b, { turned: p.turned })!;
    const x = dot(down, f0.ex);
    const y = dot(down, f0.ey);
    const deg = (r: number) => (r * 180) / Math.PI;
    const now = p.roll ?? 0;
    const norm = (a: number) => ((((a - now + 180) % 360) + 360) % 360) - 180 + now;
    const roll = [deg(Math.atan2(y, x)), deg(Math.atan2(-y, -x)), deg(Math.atan2(-x, y)), deg(Math.atan2(x, -y))]
      .map(norm)
      .reduce((b, a) => (Math.abs(a - now) < Math.abs(b - now) ? a : b));
    let r = Math.round(((((roll % 360) + 540) % 360) - 180) * 100) / 100;
    if (r === -180) r = 180;
    const rolled: MemberDraft = { ...p, roll: Math.abs(r) < 0.005 ? undefined : r };
    if (rolled.roll === undefined) delete rolled.roll;
    const newFrame = sectionFrame(p.a, p.b, rolled)!;
    const shift = half + reach(mul(n, -1), newFrame, pProf) - dot(w, n);
    const moved: MemberDraft = { ...rolled, a: roundV(add(p.a, mul(n, shift))), b: roundV(add(p.b, mul(n, shift))) };
    next[i] = moved;
    done++;
  }
  return { members: next, done, missing };
}
