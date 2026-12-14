import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { nextBarLabel } from "./labels";

/** Group of a drawn bar that touches nothing. */
export const NEW_GROUP = "Novi delovi";

/** Distance from `p` to the segment `a`–`b`. */
function pointSegment3(p: Vec3, a: Vec3, b: Vec3): number {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]);
}

/**
 * The group of the bar a newly drawn end touches (on its axis or against its side), so a brace drawn
 * onto the frame joins the frame. Nothing touched: none, and the bar goes to `NEW_GROUP`.
 */
export function touchedGroup(members: MemberDraft[], byCode: Map<string, ProfileLite>, p: Vec3): string | undefined {
  let best: { d: number; group: string } | undefined;
  for (const o of members) {
    const prof = byCode.get(o.profileCode);
    const reach = (prof ? Math.max(prof.widthMm, prof.heightMm) / 2 : 20) + 2;
    const d = pointSegment3(p, o.a, o.b);
    if (d <= reach && (!best || d < best.d)) best = { d, group: o.group };
  }
  return best?.group;
}

/** A bar just drawn from `a` to `b`: named, in the group it touches and in the open assembly. */
export function drawnBar(members: MemberDraft[], byCode: Map<string, ProfileLite>, profileCode: string, a: Vec3, b: Vec3, open: string | null): MemberDraft {
  return {
    group: touchedGroup(members, byCode, a) ?? touchedGroup(members, byCode, b) ?? NEW_GROUP,
    ...(open && { assembly: open }),
    label: nextBarLabel(members),
    profileCode,
    a,
    b,
  };
}
