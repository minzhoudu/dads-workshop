import { assemblyIndices, pathTitle, unitOf, within, type AssemblyRow } from "@/lib/assembly";
import { sectionFrame, type MemberCut } from "@/lib/joints";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { carryMember, carryPanel, type Motion } from "@/lib/viewer3d/change";
import { add, cross, dot, len, mul, unitVector } from "@/lib/viewer3d/vec";

/*
 * What the dimensioned drawing shows: the whole project, one assembly, or one piece of the cut list.
 * An assembly that stands at an angle in the model is laid square to the paper, so its measures are
 * the true ones.
 */

export type DrawingScope = { kind: "all" } | { kind: "assembly"; path: string } | { kind: "position"; no: number };

export const WHOLE: DrawingScope = { kind: "all" };

export interface AssemblyDrawing {
  members: MemberDraft[];
  panels: PanelDraft[];
  cuts: MemberCut[];
  /** Where each piece is in the project. */
  indices: number[];
  /** It stands at an angle in the model and was straightened for the drawing. */
  turned: boolean;
}

const IDENTITY: [Vec3, Vec3, Vec3] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** A bar this near an axis counts as lying along it, as the cosine of the angle (half a degree). */
const ALONG = 0.99996;

/** How much of the length of the bars lies along the axes of a frame, or at least in one of its planes. */
function fitOf(dirs: { d: Vec3; l: number }[], frame: Vec3[]): number {
  let sum = 0;
  for (const { d, l } of dirs) {
    const c = frame.map((e) => Math.abs(dot(d, e)));
    if (c.some((x) => x > ALONG)) sum += l;
    else if (c.some((x) => x < 0.009)) sum += l * 0.3;
  }
  return sum;
}

/** The three axes of the frame in the order and signs nearest to the model's own, right-handed. */
function nearestToModel(frame: [Vec3, Vec3, Vec3]): [Vec3, Vec3, Vec3] {
  let best = frame;
  let bestScore = -Infinity;
  for (const [i, j] of [
    [0, 1],
    [1, 0],
    [0, 2],
    [2, 0],
    [1, 2],
    [2, 1],
  ]) {
    for (const si of [1, -1])
      for (const sj of [1, -1]) {
        const x = mul(frame[i], si);
        const y = mul(frame[j], sj);
        const z = cross(x, y);
        // Up stays up before anything else.
        const score = x[0] + 1.5 * y[1] + z[2];
        if (score > bestScore + 1e-9) {
          bestScore = score;
          best = [x, y, z];
        }
      }
  }
  return best;
}

/** The axes an assembly is square to: the model's own when it stands straight, else those of its bars. */
export function straightAxes(members: MemberDraft[]): [Vec3, Vec3, Vec3] {
  const dirs: { d: Vec3; l: number }[] = [];
  for (const m of members) {
    const v: Vec3 = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]];
    const l = len(v);
    if (l < 1) continue;
    const d = unitVector(v);
    const same = dirs.find((x) => Math.abs(dot(x.d, d)) > ALONG);
    if (same) same.l += l;
    else dirs.push({ d, l });
  }
  if (!dirs.length) return IDENTITY;
  dirs.sort((a, b) => b.l - a.l);
  const total = dirs.reduce((s, x) => s + x.l, 0);
  let best: [Vec3, Vec3, Vec3] = IDENTITY;
  // A turned frame has to be clearly better than the model's own axes.
  let bestFit = fitOf(dirs, IDENTITY) + total * 0.02;
  const main = dirs.slice(0, 8);
  const tryFrame = (d: Vec3, other: Vec3) => {
    const n = cross(d, other);
    if (len(n) < 0.02) return;
    const z = unitVector(n);
    const frame: [Vec3, Vec3, Vec3] = [d, cross(z, d), z];
    const fit = fitOf(dirs, frame);
    if (fit > bestFit) {
      bestFit = fit;
      best = frame;
    }
  };
  for (const { d } of main) {
    for (const x of main) if (x.d !== d) tryFrame(d, x.d);
    tryFrame(d, [0, 1, 0]);
    tryFrame(d, [0, 0, 1]);
  }
  return best === IDENTITY ? IDENTITY : nearestToModel(best);
}

/** One assembly out of the project, square to the paper. The cuts are those it has in the whole project. */
export function assemblyDrawing(
  members: MemberDraft[],
  panels: PanelDraft[],
  byCode: Map<string, ProfileLite>,
  cuts: MemberCut[],
  path: string,
): AssemblyDrawing {
  const indices = assemblyIndices(members, path);
  const own = indices.map((i) => members[i]);
  const plates = panels.filter((p) => within(p.assembly, path));
  const axes = straightAxes(own);
  const part = indices.map((i) => cuts[i]);
  if (axes === IDENTITY) return { members: own, panels: plates, cuts: part, indices, turned: false };
  const turn = (v: Vec3): Vec3 => [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])];
  const motion: Motion = { at: turn, turn };
  return {
    members: own.map((m) => carryMember(m, motion, byCode.get(m.profileCode)?.kind)),
    panels: plates.map((p) => carryPanel(p, motion)),
    cuts: part.map((c) => ({ ...c, a: { ...c.a, k: turn(c.a.k) }, b: { ...c.b, k: turn(c.b.k) } })),
    indices,
    turned: true,
  };
}

/** The drawing to open for the pieces chosen in 3D: their assembly when they are in one, the piece itself, or everything. */
export function scopeOf(members: MemberDraft[], memberPos: number[], indices: number[]): DrawingScope {
  const list = indices.filter((i) => members[i]);
  if (!list.length) return WHOLE;
  if (list.length === 1 || new Set(list.map((i) => memberPos[i])).size === 1) {
    const no = memberPos[list[0]];
    const alone = list.length === 1 || !members[list[0]].assembly;
    if (no && alone) return { kind: "position", no };
  }
  // The innermost assembly that holds them all.
  let path: string | null = null;
  for (;;) {
    const next = unitOf(members[list[0]].assembly, path);
    if (!next || !list.every((i) => within(members[i].assembly, next))) break;
    path = next;
  }
  return path ? { kind: "assembly", path } : WHOLE;
}

/** The scope as it can be shown now: an assembly renamed or a position gone falls back to the whole project. */
export function liveScope(scope: DrawingScope, rows: AssemblyRow[], positions: { no: number }[]): DrawingScope {
  if (scope.kind === "assembly") {
    const row = rows.find((r) => r.paths.includes(scope.path));
    return row ? { kind: "assembly", path: row.paths[0] } : WHOLE;
  }
  return scope.kind === "position" && !positions.some((p) => p.no === scope.no) ? WHOLE : scope;
}

export const assemblyCaption = (r: AssemblyRow) => (r.names.length === 1 ? pathTitle(r.paths[0]) : r.names.join(", "));

// ---- one piece ----

/** A side of a piece as the drill sees it: A to the left, `up` towards the top of the paper. */
export interface BarSide {
  axis: "x" | "y";
  side: 1 | -1;
  /** The way this side looks in the model. */
  n: Vec3;
  /** Width of the side, mm. */
  width: number;
  /** How far each end runs past the centreline's end at the top and the bottom edge of the side, mm. */
  ends: { a: [number, number]; b: [number, number] };
  /** `y` is up from the middle of the side. `far` holes come through from the other side. */
  holes: { at: number; y: number; d: number; through: boolean; far: boolean }[];
  fittings: { at: number; code: string }[];
}

/** The sides of a piece worth drawing: each one something is done from, or the widest when there is nothing. */
export function barSides(m: MemberDraft, p: ProfileLite, cut: MemberCut): BarSide[] {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return [];
  const round = p.kind === "round_tube" || p.kind === "round_bar";
  const big = Math.max(p.widthMm, p.heightMm) / 2;
  const small = round ? big : Math.min(p.widthMm, p.heightMm) / 2;
  const all = (["x", "y"] as const).flatMap((axis) =>
    ([1, -1] as const).map((side): BarSide => {
      const n = mul(axis === "x" ? f.ex : f.ey, side);
      const o = axis === "x" ? f.ey : f.ex;
      const up = cross(n, f.dir);
      const [deep, wide] = axis === "x" ? [big, small] : [small, big];
      const sign = Math.sign(dot(o, up)) || 1;
      const past = (k: Vec3, y: number) => dot(k, add(mul(n, deep), mul(up, y)));
      return {
        axis,
        side,
        n,
        width: wide * 2,
        ends: { a: [past(cut.a.k, wide), past(cut.a.k, -wide)], b: [past(cut.b.k, wide), past(cut.b.k, -wide)] },
        holes: (m.holes ?? [])
          .filter((h) => h.axis === axis && (h.side === side || h.through))
          .map((h) => ({ at: h.at, y: (h.off ?? 0) * sign, d: h.d, through: !!h.through, far: h.side !== side }))
          .sort((a, b) => a.at - b.at),
        fittings: (m.fittings ?? []).filter((x) => x.axis === axis && x.side === side).map((x) => ({ at: x.at, code: x.code })),
      };
    }),
  );
  const worked = all.filter((s) => s.holes.some((h) => !h.far) || s.fittings.length);
  if (worked.length) return worked;
  // Nothing to drill: one side, the one that shows the slant of the ends, else the widest.
  const slant = (s: BarSide) => Math.abs(s.ends.a[0] - s.ends.a[1]) + Math.abs(s.ends.b[0] - s.ends.b[1]);
  return [all.reduce((b, s) => (slant(s) > slant(b) + 0.1 || (Math.abs(slant(s) - slant(b)) <= 0.1 && s.width > b.width) ? s : b))];
}
