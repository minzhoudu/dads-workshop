import type { Vec3 } from "@/lib/types";

export type Axis = 0 | 1 | 2;
export type ViewKey = "front" | "top" | "side";
/** A point in view (SVG) coordinates: x to the right, y down, in mm. */
export type P2 = [number, number];

export interface ViewDef {
  key: ViewKey;
  title: string;
  short: string;
  u: Axis;
  v: Axis;
  depth: Axis;
  flipV: boolean;
}

export const VIEWS: ViewDef[] = [
  { key: "front", title: "Izgled spreda", short: "Spreda", u: 0, v: 1, depth: 2, flipV: true },
  { key: "top", title: "Pogled odozgo", short: "Odozgo", u: 0, v: 2, depth: 1, flipV: false },
  { key: "side", title: "Bočni izgled", short: "Sa strane", u: 2, v: 1, depth: 0, flipV: true },
];

/**
 * How the three model axes are shown to the user: X runs left–right (width), Y up (height), Z front–back (depth).
 * Arrows label a point's three measures; words name the direction a view looks along.
 */
export const AXIS_ARROWS = ["↔", "↕", "⤢"] as const;

/** A point as "↔ 0 · ↕ 1000 · ⤢ 0" (mm right, up and front–back from the model's zero point). */
export function formatPoint(p: Vec3, fmt: (v: number) => string): string {
  return p.map((v, k) => `${AXIS_ARROWS[k]} ${fmt(v)}`).join(" · ");
}

export function project(view: ViewDef, p: Vec3): P2 {
  return [p[view.u], view.flipV ? -p[view.v] : p[view.v]];
}

/** Moves `base` to the view point `s`, keeping its depth coordinate. */
export function unproject(view: ViewDef, s: P2, base: Vec3): Vec3 {
  const out = [...base] as Vec3;
  out[view.u] = s[0];
  out[view.v] = view.flipV ? -s[1] : s[1];
  return out;
}

export function pointAt(view: ViewDef, s: P2, depth: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  out[view.depth] = depth;
  return unproject(view, s, out);
}

export const round1 = (n: number) => Math.round(n * 10) / 10 || 0;
export const roundVec = (v: Vec3): Vec3 => [round1(v[0]), round1(v[1]), round1(v[2])];
