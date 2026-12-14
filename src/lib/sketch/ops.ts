import { number } from "@/lib/format";
import { distance, faceSize } from "@/lib/geometry";
import { isSlanted, sectionFrame, sectionReach, type MemberCut } from "@/lib/joints";
import { fittingsOnLength } from "@/lib/fittings";
import { mirrorMember, mirrorPanel } from "@/lib/mirror";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { angleOf, project, roundVec, unproject, worldDelta, type P2, type ViewDef } from "./views";

export type End = "a" | "b";
export type ScreenDir = "right" | "left" | "up" | "down";

const other = (end: End): End => (end === "a" ? "b" : "a");

export function translate(m: MemberDraft, d: Vec3): MemberDraft {
  return {
    ...m,
    a: roundVec([m.a[0] + d[0], m.a[1] + d[1], m.a[2] + d[2]]),
    b: roundVec([m.b[0] + d[0], m.b[1] + d[1], m.b[2] + d[2]]),
  };
}

/** Changes the cut length, keeping the `anchor` end in place. */
export function setLength(m: MemberDraft, length: number, anchor: End): MemberDraft {
  const len = distance(m.a, m.b);
  const dir: Vec3 = len < 1e-6 ? [1, 0, 0] : [(m.b[0] - m.a[0]) / len, (m.b[1] - m.a[1]) / len, (m.b[2] - m.a[2]) / len];
  const from = m[anchor];
  const sign = anchor === "a" ? 1 : -1;
  const moved = roundVec([from[0] + sign * dir[0] * length, from[1] + sign * dir[1] * length, from[2] + sign * dir[2] * length]);
  // Holes are measured from A: when A is the end that moves, they keep their place from B.
  const holes = anchor === "b" && m.holes ? m.holes.map((h) => ({ ...h, at: Math.round((h.at + length - len) * 10) / 10 })) : m.holes;
  const fittings = fittingsOnLength(m.fittings, len, length, anchor === "b");
  return { ...m, [other(anchor)]: moved, ...(holes && { holes }), ...(fittings && { fittings }) };
}

/** Rotates the piece in the plane of the view around its `anchor` end; positive is counter-clockwise on screen. */
export function rotate(m: MemberDraft, view: ViewDef, deg: number, anchor: End): MemberDraft {
  const pivot = project(view, m[anchor]);
  const free = other(anchor);
  const q = project(view, m[free]);
  const dx = q[0] - pivot[0];
  const up = -(q[1] - pivot[1]);
  const t = (deg * Math.PI) / 180;
  const nx = dx * Math.cos(t) - up * Math.sin(t);
  const nUp = dx * Math.sin(t) + up * Math.cos(t);
  return { ...m, [free]: roundVec(unproject(view, [pivot[0] + nx, pivot[1] - nUp], m[free])) };
}

export function setAngle(m: MemberDraft, view: ViewDef, deg: number, anchor: End): MemberDraft {
  const current = angleOf(project(view, m.a), project(view, m.b));
  return rotate(m, view, deg - current, anchor);
}

const axisVec = (k: number): Vec3 => [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];

/**
 * How wide the piece shows in the view, as half-widths: `across` its drawn centreline (its section's
 * reach across the bar within the view plane), and for a piece seen end-on `u`/`v` along the view's
 * two axes. A 60×40 rail standing upright is 60 high from the front and 40 wide from above.
 */
export function viewHalf(view: ViewDef, m: MemberDraft, profile: ProfileLite): { across: number; u: number; v: number } {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) {
    const h = faceSize(profile) / 2;
    return { across: h, u: h, v: h };
  }
  const look = axisVec(view.depth);
  const n: Vec3 = [f.dir[1] * look[2] - f.dir[2] * look[1], f.dir[2] * look[0] - f.dir[0] * look[2], f.dir[0] * look[1] - f.dir[1] * look[0]];
  const nl = Math.hypot(n[0], n[1], n[2]);
  return {
    across: nl < 1e-6 ? faceSize(profile) / 2 : sectionReach([n[0] / nl, n[1] / nl, n[2] / nl], f, profile),
    u: sectionReach(axisVec(view.u), f, profile),
    v: sectionReach(axisVec(view.v), f, profile),
  };
}

/** Whether turning the piece's section a quarter changes anything: a rectangular (not square, not round) section. */
export function canTurn(profile: ProfileLite | undefined): boolean {
  return !!profile && profile.kind !== "round_tube" && profile.kind !== "round_bar" && Math.abs(profile.widthMm - profile.heightMm) > 0.01;
}

/** How the piece's section lies, in words: where its larger side points ("uspravno" for a rail standing on edge). */
export function lieWord(m: MemberDraft): string {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return "";
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(f.ex[i]) > Math.abs(f.ex[best]) ? i : best), 0);
  const along = [0, 1, 2].reduce((best, i) => (Math.abs(f.dir[i]) > Math.abs(f.dir[best]) ? i : best), 0);
  const tilt = m.roll ? `, nagnuto ${number(Math.round(m.roll * 10) / 10, 1)}°` : "";
  if (along !== 1) return (k === 1 ? "uspravno (veća strana gore–dole)" : "položeno (veća strana vodoravno)") + tilt;
  return (k === 0 ? "veća strana levo–desno" : "veća strana napred–nazad") + tilt;
}

/** Half the piece's thickness along the view's line of sight (how far it reaches in front of and behind its centreline). */
export function depthHalf(view: ViewDef, m: MemberDraft, profile: ProfileLite): number {
  const f = sectionFrame(m.a, m.b, m);
  return f ? sectionReach(axisVec(view.depth), f, profile) : faceSize(profile) / 2;
}

/** Bounding box of the drawn pieces (outer faces) in view coordinates. */
export function boundsOf(view: ViewDef, members: MemberDraft[], byCode: Map<string, ProfileLite>) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of members) {
    const p = byCode.get(m.profileCode);
    const h = p ? viewHalf(view, m, p) : { across: 0, u: 0, v: 0 };
    const a = project(view, m.a);
    const b = project(view, m.b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // The profile only widens the piece sideways; its ends are the cut ends.
    const ox = len < 0.5 ? h.u : (Math.abs(b[1] - a[1]) / len) * h.across;
    const oy = len < 0.5 ? h.v : (Math.abs(b[0] - a[0]) / len) * h.across;
    for (const q of [a, b]) {
      minX = Math.min(minX, q[0] - ox);
      maxX = Math.max(maxX, q[0] + ox);
      minY = Math.min(minY, q[1] - oy);
      maxY = Math.max(maxY, q[1] + oy);
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Mirror copies of the pieces and the plates on them, placed so that they touch the originals at their outer face. */
export function mirrorCopies(
  view: ViewDef,
  members: MemberDraft[],
  byCode: Map<string, ProfileLite>,
  axis: "h" | "v",
  plates: PanelDraft[] = [],
): { members: MemberDraft[]; panels: PanelDraft[] } {
  const b = boundsOf(view, members, byCode);
  // The view's x is the model's u axis; its y is the v axis, upside down when the view flips it.
  const [along, at] = axis === "h" ? [view.u, b.maxX] : [view.v, view.flipV ? -b.minY : b.minY];
  return { members: members.map((m) => mirrorMember(m, along, at)), panels: plates.map((p) => mirrorPanel(p, along, at)) };
}

/**
 * Corners of the piece's outline as drawn in the view: as wide as the side it shows there (`viewHalf`),
 * a rectangle of its section for a piece seen end-on. With `cut`, a mitered end is drawn slanted, as
 * the saw cuts it.
 */
export function outline(view: ViewDef, m: MemberDraft, profile: ProfileLite, cut?: MemberCut): P2[] {
  const half = viewHalf(view, m, profile);
  const t = half.across * 2;
  const a = project(view, m.a);
  const b = project(view, m.b);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 0.5) {
    // Seen end-on, a leaning (rolled) section shows as the tilted rectangle it is.
    const f = m.roll ? sectionFrame(m.a, m.b, m) : null;
    if (f && profile.kind !== "round_tube" && profile.kind !== "round_bar") {
      const big = Math.max(profile.widthMm, profile.heightMm) / 2;
      const small = Math.min(profile.widthMm, profile.heightMm) / 2;
      return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, j]) =>
        project(view, [
          m.a[0] + i * big * f.ex[0] + j * small * f.ey[0],
          m.a[1] + i * big * f.ex[1] + j * small * f.ey[1],
          m.a[2] + i * big * f.ex[2] + j * small * f.ey[2],
        ]),
      );
    }
    return [
      [a[0] - half.u, a[1] - half.v],
      [a[0] + half.u, a[1] - half.v],
      [a[0] + half.u, a[1] + half.v],
      [a[0] - half.u, a[1] + half.v],
    ];
  }
  if (cut && isSlanted(cut)) return slanted(view, m, t, cut);
  const nx = (-dy / len) * (t / 2);
  const ny = (dx / len) * (t / 2);
  return [
    [a[0] + nx, a[1] + ny],
    [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny],
    [a[0] - nx, a[1] - ny],
  ];
}

/**
 * The outline of a mitered piece, built in 3D and projected: the drawn edges lie t/2 to either side
 * of the centreline, across the piece and the view's line of sight, and each reaches as far past its
 * end as the cut there does.
 */
function slanted(view: ViewDef, m: MemberDraft, t: number, cut: MemberCut): P2[] {
  const len3 = distance(m.a, m.b);
  const dir: Vec3 = [(m.b[0] - m.a[0]) / len3, (m.b[1] - m.a[1]) / len3, (m.b[2] - m.a[2]) / len3];
  const look: Vec3 = [0, 0, 0];
  look[view.depth] = 1;
  const n: Vec3 = [dir[1] * look[2] - dir[2] * look[1], dir[2] * look[0] - dir[0] * look[2], dir[0] * look[1] - dir[1] * look[0]];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const at = (p: Vec3, side: number, end: "a" | "b"): P2 => {
    const s: Vec3 = [(n[0] / nl) * side * (t / 2), (n[1] / nl) * side * (t / 2), (n[2] / nl) * side * (t / 2)];
    const k = cut[end].k;
    const reach = (k[0] * s[0] + k[1] * s[1] + k[2] * s[2]) * (end === "a" ? -1 : 1);
    return project(view, [p[0] + s[0] + dir[0] * reach, p[1] + s[1] + dir[1] * reach, p[2] + s[2] + dir[2] * reach]);
  };
  return [at(m.a, 1, "a"), at(m.b, 1, "b"), at(m.b, -1, "b"), at(m.a, -1, "a")];
}

/** Lowest and highest depth (the axis the view looks along) of the piece's centreline. */
export function depthRange(view: ViewDef, m: MemberDraft): [number, number] {
  const d1 = m.a[view.depth];
  const d2 = m.b[view.depth];
  return [Math.min(d1, d2), Math.max(d1, d2)];
}

/**
 * The pieces mirrored to the opposite side of the whole model along the view's depth axis:
 * e.g. in the side view, a leg on the left side lands at the same spot on the right side.
 */
export function mirrorDepth(view: ViewDef, all: MemberDraft[], pieces: MemberDraft[]): MemberDraft[] {
  const ds = all.flatMap((m) => [m.a[view.depth], m.b[view.depth]]);
  const mid = (Math.min(...ds) + Math.max(...ds)) / 2;
  return pieces.map((m) => mirrorMember(m, view.depth, mid));
}

/** Moves the pieces along the depth axis so the first of them sits at `depth`. */
export function toDepth(view: ViewDef, pieces: MemberDraft[], depth: number): MemberDraft[] {
  if (!pieces.length) return pieces;
  const [lo, hi] = depthRange(view, pieces[0]);
  const d: Vec3 = [0, 0, 0];
  d[view.depth] = depth - (lo + hi) / 2;
  return pieces.map((m) => translate(m, d));
}

export function screenVector(dir: ScreenDir): P2 {
  return dir === "right" ? [1, 0] : dir === "left" ? [-1, 0] : dir === "up" ? [0, -1] : [0, 1];
}

/** How far each of `count` more copies is moved, every one `spacing` mm further in `dir`. */
export function arraySteps(view: ViewDef, count: number, spacing: number, dir: ScreenDir): Vec3[] {
  const v = screenVector(dir);
  return Array.from({ length: count }, (_, k) => worldDelta(view, [v[0] * spacing * (k + 1), v[1] * spacing * (k + 1)]));
}
