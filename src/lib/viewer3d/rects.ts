import { sectionFrame, sectionReach } from "@/lib/joints";
import { plateAssembly } from "@/lib/assembly";
import { nextPanelLabel } from "@/lib/panels";
import { rectCut } from "@/lib/plates";
import { drawnBar } from "@/lib/sketch/draw";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import type { RectResult } from "./aims";
import { lieToward } from "./change";
import { add, cross, dot, mul, r1, roundPoint } from "./vec";

/**
 * The four bars of a frame filling rectangle `r`, outer edge to outer edge, mitered at the corners.
 * The section stands on the frame's plane (its larger side along the normal), or lies in it with `flat`.
 */
export function frameBars(r: RectResult, profile: ProfileLite, flat: boolean): Pick<MemberDraft, "a" | "b" | "turned" | "roll" | "miterA" | "miterB">[] | null {
  const { n, e1, e2 } = r.plane;
  const round = profile.kind === "round_tube" || profile.kind === "round_bar";
  const inset = (flat || round ? Math.max(profile.widthMm, profile.heightMm) : Math.min(profile.widthMm, profile.heightMm)) / 2;
  const [w, h] = [Math.abs(r.w), Math.abs(r.h)];
  if (w < 4 * inset + 10 || h < 4 * inset + 10) return null;
  const lo = add(r.o, add(mul(e1, Math.min(r.w, 0)), mul(e2, Math.min(r.h, 0))));
  // Clockwise seen against the normal, so an angle's upright leg is on the outside and its flange inside, at the back.
  const corners = [
    [inset, inset],
    [inset, h - inset],
    [w - inset, h - inset],
    [w - inset, inset],
  ].map(([x, y]) => add(lo, add(mul(e1, x), mul(e2, y))));
  const bars = corners.map((a, k) => {
    const b = corners[(k + 1) % 4];
    const along = roundPoint(a);
    const to = roundPoint(b);
    const dir = mul(add(b, mul(a, -1)), 1 / (k % 2 ? w - 2 * inset : h - 2 * inset));
    return { a: along, b: to, ...lieToward(a, b, flat ? cross(dir, n) : n, profile.kind), miterA: true, miterB: true };
  });
  const f = sectionFrame(bars[0].a, bars[0].b, bars[0]);
  const lift = f && r.lift ? r.lift * sectionReach(n, f, profile) : 0;
  return lift ? bars.map((b) => ({ ...b, a: roundPoint(add(b.a, mul(n, lift))), b: roundPoint(add(b.b, mul(n, lift))) })) : bars;
}

/** The drawing with the bars of a frame added, named and in the open assembly. */
export function withFrame(members: MemberDraft[], profileCode: string, bars: NonNullable<ReturnType<typeof frameBars>>, open: string | null): MemberDraft[] {
  let out = members;
  for (const b of bars) out = [...out, { ...drawnBar(out, profileCode, b.a, b.b, open), ...b }];
  return out;
}

/** A plate filling rectangle `r`, its thickness growing towards `out` (the viewer's side). */
export function rectPlate(r: RectResult, material: string, out: Vec3): PanelDraft {
  const { n, e1, e2 } = r.plane;
  const [w, h] = [r1(Math.abs(r.w)), r1(Math.abs(r.h))];
  return {
    group: "",
    label: "",
    material,
    origin: roundPoint(add(r.o, add(mul(e1, Math.min(r.w, 0)), mul(e2, Math.min(r.h, 0))))),
    u: roundPoint(mul(e1, w)),
    v: roundPoint(mul(e2, h)),
    side: dot(n, out) >= 0 ? 1 : -1,
    cut: rectCut(w, h),
  };
}

/** The plates with `plate` added, named, in the open assembly or the one it lies on. */
export function withPlate(members: MemberDraft[], panels: PanelDraft[], plate: PanelDraft, open: string | null): PanelDraft[] {
  const assembly = open ?? plateAssembly(members, plate, null);
  return [...panels, { ...plate, label: nextPanelLabel(panels), ...(assembly && { assembly }) }];
}
