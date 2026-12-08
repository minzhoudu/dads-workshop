import { distance, faceSize } from "@/lib/geometry";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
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
  return { ...m, [other(anchor)]: moved };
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

/** Bounding box of the drawn pieces (outer faces) in view coordinates. */
export function boundsOf(view: ViewDef, members: MemberDraft[], byCode: Map<string, ProfileLite>) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of members) {
    const p = byCode.get(m.profileCode);
    const h = p ? faceSize(p) / 2 : 0;
    const a = project(view, m.a);
    const b = project(view, m.b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // The profile only widens the piece sideways; its ends are the cut ends.
    const ox = len < 0.5 ? h : (Math.abs(b[1] - a[1]) / len) * h;
    const oy = len < 0.5 ? h : (Math.abs(b[0] - a[0]) / len) * h;
    for (const q of [a, b]) {
      minX = Math.min(minX, q[0] - ox);
      maxX = Math.max(maxX, q[0] + ox);
      minY = Math.min(minY, q[1] - oy);
      maxY = Math.max(maxY, q[1] + oy);
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Mirror copies, placed so that they touch the originals at their outer face. */
export function mirrorCopies(
  view: ViewDef,
  members: MemberDraft[],
  byCode: Map<string, ProfileLite>,
  axis: "h" | "v",
): MemberDraft[] {
  const b = boundsOf(view, members, byCode);
  const flip = (p: P2): P2 => (axis === "h" ? [2 * b.maxX - p[0], p[1]] : [p[0], 2 * b.minY - p[1]]);
  return members.map((m) => ({
    ...m,
    a: roundVec(unproject(view, flip(project(view, m.a)), m.a)),
    b: roundVec(unproject(view, flip(project(view, m.b)), m.b)),
  }));
}

export function screenVector(dir: ScreenDir): P2 {
  return dir === "right" ? [1, 0] : dir === "left" ? [-1, 0] : dir === "up" ? [0, -1] : [0, 1];
}

/** `count` more copies of the pieces, each `spacing` mm further in `dir`. */
export function arrayCopies(view: ViewDef, members: MemberDraft[], count: number, spacing: number, dir: ScreenDir): MemberDraft[] {
  const v = screenVector(dir);
  const out: MemberDraft[] = [];
  for (let k = 1; k <= count; k++) {
    const d = worldDelta(view, [v[0] * spacing * k, v[1] * spacing * k]);
    for (const m of members) out.push(translate(m, d));
  }
  return out;
}
