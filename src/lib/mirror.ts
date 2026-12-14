import { mirroredPath } from "@/lib/assembly";
import { sectionFrame } from "@/lib/joints";
import { panelCorners } from "@/lib/panels";
import type { MemberDraft, PanelDraft, PanelPlace, Vec3 } from "@/lib/types";

type Axis = 0 | 1 | 2;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const r1 = (n: number) => Math.round(n * 10) / 10 || 0;

/**
 * The piece reflected in the plane where coordinate `axis` is `at`: its ends, and also its section,
 * so an angle's legs point the mirrored way (a left bracket becomes a right one), with its holes,
 * hardware and slanted ends on the mirrored side.
 *
 * A section can only be turned about the bar, never mirrored. So the bar is reversed (b to a) and
 * rolled until its section axes are the mirror images of the original's. Reversing turns the
 * reflection's change of handedness back, so the legs (on the section's −x and −y sides) land
 * exactly mirrored.
 */
export function mirrorMember(m: MemberDraft, axis: Axis, at: number): MemberDraft {
  const refl = (p: Vec3): Vec3 => {
    const out = p.map(r1) as Vec3;
    out[axis] = r1(2 * at - p[axis]);
    return out;
  };
  const a = refl(m.b);
  const b = refl(m.a);
  const out: MemberDraft = { ...m, a, b };
  delete out.miterA;
  delete out.miterB;
  delete out.fitA;
  delete out.fitB;
  if (m.miterB) out.miterA = true;
  if (m.miterA) out.miterB = true;
  if (m.fitB) out.fitA = true;
  if (m.fitA) out.fitB = true;

  const f = sectionFrame(m.a, m.b, m);
  const f0 = sectionFrame(a, b, { turned: m.turned, roll: 0 });
  if (!f || !f0) return out;
  const want = [...f.ex] as Vec3;
  want[axis] = -want[axis];
  let roll = (Math.atan2(dot(want, f0.ey), dot(want, f0.ex)) * 180) / Math.PI;
  roll = Math.round(roll * 100) / 100;
  if (roll <= -180) roll += 360;
  if (Math.abs(roll) < 0.01) delete out.roll;
  else out.roll = roll;

  if (m.holes?.length) out.holes = m.holes.map((h) => ({ ...h, at: r1(f.length - h.at) }));
  if (m.fittings?.length) out.fittings = m.fittings.map((x) => ({ ...x, at: r1(f.length - x.at) }));
  return out;
}

/** The pieces reflected in the plane `axis` = `at`; by default the middle of their own extent. */
export function mirrorPieces(pieces: MemberDraft[], axis: Axis, at?: number): MemberDraft[] {
  if (!pieces.length) return pieces;
  let mid = at;
  if (mid === undefined) {
    const vs = pieces.flatMap((m) => [m.a[axis], m.b[axis]]);
    mid = (Math.min(...vs) + Math.max(...vs)) / 2;
  }
  return pieces.map((m) => mirrorMember(m, axis, mid));
}

export const FLIP_PLACE: Record<PanelPlace, PanelPlace> = { "over+": "over-", "over-": "over+", inside0: "inside0", "inside+": "inside-", "inside-": "inside+" };

/**
 * A plate reflected in the plane `axis` = `at`. Its corner and edges are reflected, which keeps a cut
 * plate's outline and holes in place on the mirrored plate; u × v then points against the reflected
 * normal, so the side the thickness grows to flips too.
 */
export function mirrorPanel(p: PanelDraft, axis: Axis, at: number): PanelDraft {
  const point = (q: Vec3): Vec3 => {
    const out = q.map(r1) as Vec3;
    out[axis] = r1(2 * at - q[axis]);
    return out;
  };
  const vec = (q: Vec3): Vec3 => {
    const out = q.map(r1) as Vec3;
    out[axis] = r1(-q[axis]);
    return out;
  };
  const out: PanelDraft = { ...p, origin: point(p.origin), u: vec(p.u), v: vec(p.v), side: p.side === 0 ? 0 : p.side === 1 ? -1 : 1 };
  if (p.place) out.place = FLIP_PLACE[p.place];
  return out;
}

/** `list` after it was mirrored: the linked assemblies whole in it are copies of the other hand now. `open` is the one it is in. */
export const otherHand = <T extends { assembly?: string }>(list: T[], open: string | null = null): T[] => list.map((x) => (x.assembly ? { ...x, assembly: mirroredPath(x.assembly, open) } : x));

/** A part (pieces and plates) reflected in the middle of its own extent along `axis`. */
export function mirrorPart(pieces: MemberDraft[], panels: PanelDraft[], axis: Axis): { pieces: MemberDraft[]; panels: PanelDraft[] } {
  const vs = [...pieces.flatMap((m) => [m.a[axis], m.b[axis]]), ...panels.flatMap((p) => panelCorners(p).map((c) => c[axis]))];
  if (!vs.length) return { pieces, panels };
  const mid = (Math.min(...vs) + Math.max(...vs)) / 2;
  return { pieces: otherHand(pieces.map((m) => mirrorMember(m, axis, mid))), panels: otherHand(panels.map((q) => mirrorPanel(q, axis, mid))) };
}
