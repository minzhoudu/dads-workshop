import { key, tr } from "@/lib/i18n";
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
  {
    key: "front",
    get title() {
      return tr("Izgled spreda");
    },
    get short() {
      return tr("Spreda");
    },
    u: 0,
    v: 1,
    depth: 2,
    flipV: true,
  },
  {
    key: "top",
    get title() {
      return tr("Pogled odozgo");
    },
    get short() {
      return tr("Odozgo");
    },
    u: 0,
    v: 2,
    depth: 1,
    flipV: false,
  },
  {
    key: "side",
    get title() {
      return tr("Bočni izgled");
    },
    get short() {
      return tr("Sa strane");
    },
    u: 2,
    v: 1,
    depth: 0,
    flipV: true,
  },
];

/**
 * How the three model axes are shown to the user: X runs left–right (width), Y up (height), Z front–back (depth).
 * Arrows label a point's three measures; words name the direction a view looks along.
 */
export const AXIS_ARROWS = ["↔", "↕", "⤢"] as const;
export const AXIS_DIMS = [key("širina"), key("visina"), key("dubina")] as const;

/** A point as "↔ 0 · ↕ 1000 · ⤢ 0" (mm right, up and front–back from the model's zero point). */
export function formatPoint(p: Vec3, fmt: (v: number) => string): string {
  return p.map((v, k) => `${AXIS_ARROWS[k]} ${fmt(v)}`).join(" · ");
}

export function getView(key: ViewKey): ViewDef {
  return VIEWS.find((v) => v.key === key) ?? VIEWS[0];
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

/** A movement in view coordinates expressed in 3D. */
export function worldDelta(view: ViewDef, d: P2): Vec3 {
  const out: Vec3 = [0, 0, 0];
  out[view.u] = d[0];
  out[view.v] = view.flipV ? -d[1] : d[1];
  return out;
}

export const round1 = (n: number) => Math.round(n * 10) / 10 || 0;
export const roundVec = (v: Vec3): Vec3 => [round1(v[0]), round1(v[1]), round1(v[2])];
export const roundP = (p: P2): P2 => [round1(p[0]), round1(p[1])];
export const dist2 = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Direction of a→b in degrees, 0° = right, 90° = up on screen, in [0, 360). */
export function angleOf(a: P2, b: P2): number {
  const deg = (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI;
  return round1((deg + 360) % 360) % 360;
}
