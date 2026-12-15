import { distance } from "@/lib/geometry";
import { turnMember, type Change } from "@/lib/viewer3d/change";
import { cross } from "@/lib/viewer3d/vec";
import type { MemberDraft, ProfileKind, Vec3 } from "@/lib/types";
import { setLength, type End } from "./ops";
import { angleOf, project, roundVec, unproject, worldDelta, type P2, type ViewDef } from "./views";

/** The axis a turn seen in the view goes about: counter-clockwise on screen for positive angles. */
const turnAxis = (view: ViewDef): Vec3 => cross(worldDelta(view, [1, 0]), worldDelta(view, [0, -1]));

/** A turn by `deg` (counter-clockwise on screen) about the point `c`, as the 3D turn tool makes it. */
export const turnInView = (view: ViewDef, c: Vec3, deg: number): Change => ({ kind: "turn", c, axis: turnAxis(view), deg });

/**
 * The piece with its end `end` dragged to `p` in the view. Holes and hardware keep their place from
 * the end that stands still, and the section turns with the bar. Null when the bar would have no length.
 */
export function dragEnd(m: MemberDraft, view: ViewDef, end: End, p: P2, kind?: ProfileKind): MemberDraft | null {
  const fixed: End = end === "a" ? "b" : "a";
  const tip = roundVec(unproject(view, p, m[end]));
  const length = distance(tip, m[fixed]);
  if (length < 1) return null;
  // Only a bar lying in the plane of the view turns in it; a sloping one keeps its section's numbers.
  const flat = Math.abs(m.a[view.depth] - m.b[view.depth]) < 0.05 && distance(m.a, m.b) >= 1;
  const deg = flat ? angleOf(project(view, m[fixed]), p) - angleOf(project(view, m[fixed]), project(view, m[end])) : 0;
  const turned = Math.abs(deg) > 0.05 ? turnMember(m, m[fixed], turnAxis(view), deg, kind) : m;
  return { ...setLength(turned, length, fixed), [end]: tip, [fixed]: m[fixed] };
}
