import type { MemberDraft, ProfileLite, Vec3 } from "./types";

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

export function memberLength(m: Pick<MemberDraft, "a" | "b">): number {
  return Math.round(distance(m.a, m.b));
}

/** Size of the profile face drawn in the blueprint (the smaller side). */
export function faceSize(p: Pick<ProfileLite, "widthMm" | "heightMm">): number {
  return Math.min(p.widthMm, p.heightMm);
}

/** The larger side of the profile. */
export function depthSize(p: Pick<ProfileLite, "widthMm" | "heightMm">): number {
  return Math.max(p.widthMm, p.heightMm);
}
