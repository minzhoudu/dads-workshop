import { unitOf, within } from "@/lib/assembly";
import { sectionFrame, sectionReach } from "@/lib/joints";
import { mirrorMember, mirrorPanel, otherHand } from "@/lib/mirror";
import { platesWith } from "@/lib/parts";
import { MIN_GAP, stretch, stretchGap } from "@/lib/sketch/stretch";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import type { Drawing } from "./change";
import { add, dot, r1, roundPoint } from "./vec";

/*
 * Laying pieces out along the model's axes: how big the selection is, how far from its neighbours,
 * spread evenly, centred, mirrored. Axis 0 runs left to right, 1 up, 2 from back to front.
 */

export type Axis = 0 | 1 | 2;
export type Sign = 1 | -1;
type Profiles = Map<string, ProfileLite>;

/** A box along the model's axes. */
export interface Box {
  min: Vec3;
  max: Vec3;
}

/** Below this a gap counts as touching, and two sizes as the same. */
const TOUCH = 0.5;

export const unitAxis = (k: Axis, sign: Sign = 1): Vec3 => [0, 1, 2].map((i) => (i === k ? sign : 0)) as Vec3;

const around = (points: Vec3[]): Box | null =>
  points.length
    ? { min: [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k]))) as Vec3, max: [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k]))) as Vec3 }
    : null;

const union = (boxes: Box[]): Box | null => around(boxes.flatMap((b) => [b.min, b.max]));

/** The box of a piece to its outer faces (its ends where they are cut square). */
export function memberBox(m: MemberDraft, byCode: Profiles): Box {
  const f = sectionFrame(m.a, m.b, m);
  const p = byCode.get(m.profileCode);
  const half = [0, 1, 2].map((k) => (f && p ? sectionReach(unitAxis(k as Axis), f, p) : 0));
  return { min: [0, 1, 2].map((k) => Math.min(m.a[k], m.b[k]) - half[k]) as Vec3, max: [0, 1, 2].map((k) => Math.max(m.a[k], m.b[k]) + half[k]) as Vec3 };
}

/** The box around pieces `indices`. */
export const boxOf = (members: MemberDraft[], indices: number[], byCode: Profiles): Box | null => union(indices.map((i) => memberBox(members[i], byCode)));

/** The clear distance from the pieces to the nearest one facing them on a side. */
export interface Gap {
  axis: Axis;
  sign: Sign;
  gap: number;
  /** The neighbour, by index. */
  neighbor: number;
}

function nearest(box: Box, others: { i: number; box: Box }[], axis: Axis, sign: Sign): Gap | null {
  let best: Gap | null = null;
  for (const o of others) {
    // It has to stand across the gap; what touches or crosses the box is looked past.
    if ([0, 1, 2].some((k) => k !== axis && Math.min(box.max[k], o.box.max[k]) - Math.max(box.min[k], o.box.min[k]) < TOUCH)) continue;
    const gap = sign > 0 ? o.box.min[axis] - box.max[axis] : box.min[axis] - o.box.max[axis];
    if (gap >= TOUCH && (!best || gap < best.gap)) best = { axis, sign, gap, neighbor: o.i };
  }
  return best;
}

const othersOf = (members: MemberDraft[], indices: number[], byCode: Profiles) => {
  const own = new Set(indices);
  return members.flatMap((m, i) => (own.has(i) ? [] : [{ i, box: memberBox(m, byCode) }]));
};

/** The neighbours of the pieces on all six sides, those there are. */
export function gapsAround(members: MemberDraft[], indices: number[], byCode: Profiles): Gap[] {
  const box = boxOf(members, indices, byCode);
  if (!box) return [];
  const others = othersOf(members, indices, byCode);
  return ([0, 1, 2] as const).flatMap((axis) => ([-1, 1] as const).flatMap((sign) => nearest(box, others, axis, sign) ?? []));
}

/** How far to move the pieces along `axis` to stand in the middle between their two neighbours. */
export function centreShift(gaps: Gap[], axis: Axis): number | null {
  const before = gaps.find((g) => g.axis === axis && g.sign < 0);
  const after = gaps.find((g) => g.axis === axis && g.sign > 0);
  return before && after ? r1((after.gap - before.gap) / 2) : null;
}

/** The selected pieces as they move: each assembly whole, each other piece on its own. */
export function unitsIn(members: MemberDraft[], indices: number[], open: string | null): number[][] {
  const units = new Map<string, number[]>();
  for (const i of indices) {
    const key = unitOf(members[i].assembly, open) ?? `#${i}`;
    units.set(key, [...(units.get(key) ?? []), i]);
  }
  return [...units.values()];
}

/** How far each piece moves so that the clear gaps between the units come out equal along `axis`; the outermost two stay. */
export function distributeShifts(members: MemberDraft[], indices: number[], byCode: Profiles, axis: Axis, open: string | null): Map<number, Vec3> | null {
  const units = unitsIn(members, indices, open).map((list) => ({ list, box: boxOf(members, list, byCode)! }));
  if (units.length < 3) return null;
  units.sort((p, q) => p.box.min[axis] + p.box.max[axis] - q.box.min[axis] - q.box.max[axis]);
  const first = units[0].box;
  const last = units[units.length - 1].box;
  if (last.max[axis] + last.min[axis] - first.max[axis] - first.min[axis] < TOUCH) return null;
  const sizes = units.reduce((s, u) => s + u.box.max[axis] - u.box.min[axis], 0);
  const gap = (last.max[axis] - first.min[axis] - sizes) / (units.length - 1);
  const out = new Map<number, Vec3>();
  let at = first.max[axis] + gap;
  for (const u of units.slice(1, -1)) {
    const d = unitAxis(axis).map((c) => r1(c * (at - u.box.min[axis]))) as Vec3;
    for (const i of u.list) out.set(i, d);
    at += u.box.max[axis] - u.box.min[axis] + gap;
  }
  return out;
}

/** The pieces moved, each by its own distance. */
export const shifted = (members: MemberDraft[], by: Map<number, Vec3>): MemberDraft[] =>
  members.map((m, i) => {
    const d = by.get(i);
    return d ? { ...m, a: roundPoint(add(m.a, d)), b: roundPoint(add(m.b, d)) } : m;
  });

/** The pieces and the plates on them, reflected in the plane where `axis` is `at`, ready to be added as copies. */
function reflected(
  { members, panels }: Drawing,
  indices: number[],
  axis: Axis,
  at: number,
  open: string | null,
): { pieces: MemberDraft[]; plates: PanelDraft[]; platesAt: number[] } {
  const platesAt = platesWith(members, panels, indices);
  return {
    pieces: otherHand(
      indices.map((i) => mirrorMember(members[i], axis, at)),
      open,
    ),
    plates: otherHand(
      platesAt.map((k) => mirrorPanel(panels[k], axis, at)),
      open,
    ),
    platesAt,
  };
}

/** A mirror image of the pieces right beside them, touching on side `sign` of `axis`. */
export function mirrorBeside(d: Drawing, indices: number[], byCode: Profiles, axis: Axis, sign: Sign, open: string | null) {
  const box = boxOf(d.members, indices, byCode);
  return box && reflected(d, indices, axis, sign > 0 ? box.max[axis] : box.min[axis], open);
}

/** The middle of the model along `axis`, or of the open assembly: between the centrelines of its outermost pieces. */
function middle(members: MemberDraft[], axis: Axis, open: string | null): number {
  const xs = members.filter((m) => open === null || within(m.assembly, open)).flatMap((m) => [m.a[axis], m.b[axis]]);
  return (Math.min(...xs) + Math.max(...xs)) / 2;
}

/** A mirror image of the pieces at the same place on the other side of the model, e.g. a left leg on the right. */
export const mirrorAcross = (d: Drawing, indices: number[], axis: Axis, open: string | null) =>
  reflected(d, indices, axis, middle(d.members, axis, open), open);

/** Whether the mirror image across the model would land on the pieces themselves. */
export function inMiddle(members: MemberDraft[], indices: number[], axis: Axis, open: string | null): boolean {
  const at = middle(members, axis, open);
  const xs = indices.flatMap((i) => [members[i].a[axis], members[i].b[axis]]);
  return Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - at) < TOUCH;
}

/** Whether the pieces can be pulled longer along an axis: something has to lie between its two ends. */
export function canStretch(members: MemberDraft[], indices: number[], axis: Axis): boolean {
  const list = indices.map((i) => members[i]);
  const xs = list.flatMap((m) => [m.a[axis], m.b[axis]]);
  const gap = xs.length ? stretchGap(list, unitAxis(axis), (Math.min(...xs) + Math.max(...xs)) / 2) : null;
  return !!gap && gap.hi - gap.lo > MIN_GAP;
}

/** The pieces `indices` pulled `delta` mm longer along `axis` toward `sign`, cut across the middle: what is past it moves, what crosses it grows. */
export function stretchPart(
  members: MemberDraft[],
  indices: number[],
  axis: Axis,
  sign: Sign,
  delta: number,
): { members: MemberDraft[]; moved: number; stretched: number } | { error: string } {
  const list = indices.map((i) => members[i]);
  const dir = unitAxis(axis, sign);
  const ts = list.flatMap((m) => [dot(m.a, dir), dot(m.b, dir)]);
  const r = stretch(list, dir, (Math.min(...ts) + Math.max(...ts)) / 2, delta);
  if ("error" in r) return r;
  const at = new Map(indices.map((i, k) => [i, r.members[k]]));
  return { ...r, members: members.map((m, i) => at.get(i) ?? m) };
}
