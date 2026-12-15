import type { MemberDraft, Vec3 } from "@/lib/types";
import { nextBarLabel } from "./labels";

/** A bar just drawn from `a` to `b`: named, and in the open assembly. */
export function drawnBar(members: MemberDraft[], profileCode: string, a: Vec3, b: Vec3, open: string | null): MemberDraft {
  return {
    group: "",
    ...(open && { assembly: open }),
    label: nextBarLabel(members),
    profileCode,
    a,
    b,
  };
}
