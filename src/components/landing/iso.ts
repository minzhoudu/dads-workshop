/*
 * A tiny drawing of boxes in space for the start page: a workbench made of bars and plates, seen from
 * above and in front, painted back to front. No three.js, so the page stays light; the editor itself
 * draws the real thing.
 */

export type V3 = [number, number, number];

/** A box between two corners, with what it is: a bar or a plate (they are painted differently). */
export interface Part {
  id: string;
  min: V3;
  max: V3;
  kind: "bar" | "wood" | "sheet";
  /** Which step of the story brings it in, and from where (mm away, it slides from there). */
  step: number;
  from: V3;
  /** When in its step it starts and ends, 0–1, so the pieces of one step come one after another. */
  at: [number, number];
}

const L = 1400;
const W = 700;
const H = 850;
const S = 40;
const SHELF = 150;

const bar = (id: string, min: V3, max: V3, step: number, from: V3, at: [number, number]): Part => ({ id, min, max, kind: "bar", step, from, at });

/** A workbench 1400 × 700 × 850: four legs, a frame at the top and one near the floor, a wooden top and a steel shelf. */
export const BENCH: Part[] = [
  bar("leg-1", [0, 0, 0], [S, H, S], 0, [0, -900, 0], [0, 0.3]),
  bar("leg-2", [L - S, 0, 0], [L, H, S], 0, [0, -900, 0], [0.1, 0.4]),
  bar("leg-3", [0, 0, W - S], [S, H, W], 0, [0, -900, 0], [0.2, 0.5]),
  bar("leg-4", [L - S, 0, W - S], [L, H, W], 0, [0, -900, 0], [0.3, 0.6]),
  bar("top-back", [S, H - S, 0], [L - S, H, S], 0, [0, 0, -900], [0.45, 0.75]),
  bar("top-front", [S, H - S, W - S], [L - S, H, W], 0, [0, 0, 900], [0.5, 0.8]),
  bar("top-left", [0, H - S, S], [S, H, W - S], 0, [-900, 0, 0], [0.6, 0.9]),
  bar("top-right", [L - S, H - S, S], [L, H, W - S], 0, [900, 0, 0], [0.65, 0.95]),
  bar("low-back", [S, SHELF, 0], [L - S, SHELF + S, S], 1, [0, 0, -900], [0, 0.3]),
  bar("low-front", [S, SHELF, W - S], [L - S, SHELF + S, W], 1, [0, 0, 900], [0.05, 0.35]),
  bar("low-left", [0, SHELF, S], [S, SHELF + S, W - S], 1, [-900, 0, 0], [0.1, 0.4]),
  bar("low-right", [L - S, SHELF, S], [L, SHELF + S, W - S], 1, [900, 0, 0], [0.15, 0.45]),
  { id: "shelf", min: [S, SHELF + S, S], max: [L - S, SHELF + S + 3, W - S], kind: "sheet", step: 1, from: [1600, 0, 0], at: [0.4, 0.75] },
  { id: "top", min: [-20, H, -20], max: [L + 20, H + 30, W + 20], kind: "wood", step: 1, from: [0, 900, 0], at: [0.6, 1] },
];

/** The bench's size, for the dimension lines. */
export const BENCH_SIZE = { L, W, H: H + 30 };

export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** How a view looks at the model: turned about the upright axis, tilted down, scaled and placed. */
export interface View {
  yaw: number;
  pitch: number;
  scale: number;
  cx: number;
  cy: number;
}

export function project(v: View, [x, y, z]: V3): [number, number] {
  const cy = Math.cos(v.yaw);
  const sy = Math.sin(v.yaw);
  const xr = x * cy - z * sy;
  const zr = x * sy + z * cy;
  return [v.cx + xr * v.scale, v.cy + (-y * Math.cos(v.pitch) + zr * Math.sin(v.pitch)) * v.scale];
}

/** How near to the eye a point is: bigger is nearer. */
function depth(v: View, [x, y, z]: V3): number {
  const zr = x * Math.sin(v.yaw) + z * Math.cos(v.yaw);
  return zr * Math.cos(v.pitch) + y * Math.sin(v.pitch);
}

/** The six sides of a box: its corners in order, and the way the side faces. */
const SIDES: { corners: [number, number, number][]; n: V3 }[] = [
  {
    corners: [
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ],
    n: [0, 1, 0],
  },
  {
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [1, 0, 1],
      [1, 0, 0],
    ],
    n: [0, -1, 0],
  },
  {
    corners: [
      [0, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
      [1, 0, 1],
    ],
    n: [0, 0, 1],
  },
  {
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    n: [0, 0, -1],
  },
  {
    corners: [
      [1, 0, 0],
      [1, 0, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
    n: [1, 0, 0],
  },
  {
    corners: [
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
    n: [-1, 0, 0],
  },
];

interface Box {
  min: V3;
  max: V3;
  near: number;
}

/**
 * Whether `a` can hide part of `b`: boxes that do not overlap are apart along some axis, and the one on the
 * eye's side of that gap is in front. Boxes apart along two axes, one on the eye's side on one and the other
 * on the other, cannot hide each other at all (a line towards the eye from one never reaches the other), so
 * neither is in front; counting either way there made both "in front" and broke the order, painting bars
 * over the edges of the top. Ordering by centres alone goes wrong for a long board over short bars.
 */
function inFront(a: Box, b: Box, eye: V3): boolean {
  let front = false;
  for (let k = 0; k < 3; k++) {
    if (a.min[k] >= b.max[k] - 1e-6) {
      if (eye[k] < -1e-6) return false;
      if (eye[k] > 1e-6) front = true;
    } else if (a.max[k] <= b.min[k] + 1e-6) {
      if (eye[k] > 1e-6) return false;
      if (eye[k] < -1e-6) front = true;
    }
  }
  return front;
}

/** The boxes in painting order: each one after every box it stands in front of; ties go by distance. */
function backToFront<T extends Box>(boxes: T[], eye: V3): T[] {
  const left = [...boxes].sort((a, b) => a.near - b.near);
  const out: T[] = [];
  while (left.length) {
    // The farthest box that nothing still unpainted is behind.
    const i = left.findIndex((a) => !left.some((b) => b !== a && inFront(a, b, eye)));
    out.push(...left.splice(i < 0 ? 0 : i, 1));
  }
  return out;
}

export interface Face {
  key: string;
  points: string;
  /** Which way it faces, for the light: 0 top, 1 front, 2 side. */
  shade: 0 | 1 | 2;
  kind: Part["kind"];
  opacity: number;
}

/** The sides that can be seen, back to front, with each part moved by `shift` (mm) and faded by `fade`. */
export function faces(v: View, parts: Part[], shift: (p: Part) => V3, fade: (p: Part) => number): Face[] {
  const eye: V3 = [Math.sin(v.yaw) * Math.cos(v.pitch), Math.sin(v.pitch), Math.cos(v.yaw) * Math.cos(v.pitch)];
  const boxes = parts.flatMap((p) => {
    const opacity = fade(p);
    if (opacity <= 0.01) return [];
    const d = shift(p);
    const min: V3 = [p.min[0] + d[0], p.min[1] + d[1], p.min[2] + d[2]];
    const max: V3 = [p.max[0] + d[0], p.max[1] + d[1], p.max[2] + d[2]];
    const mid: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    return [{ p, min, max, opacity, near: depth(v, mid) }];
  });
  return backToFront(boxes, eye).flatMap(({ p, min, max, opacity }) =>
    SIDES.filter((s) => s.n[0] * eye[0] + s.n[1] * eye[1] + s.n[2] * eye[2] > 1e-6).map((s, i) => ({
      key: `${p.id}-${i}`,
      points: s.corners
        .map((c) =>
          project(v, [c[0] ? max[0] : min[0], c[1] ? max[1] : min[1], c[2] ? max[2] : min[2]])
            .map((q) => q.toFixed(1))
            .join(","),
        )
        .join(" "),
      shade: s.n[1] ? 0 : s.n[2] ? 1 : 2,
      kind: p.kind,
      opacity,
    })),
  );
}

/** Fill colours: steel, a wooden top and a steel sheet, lit from above and the left. */
export const COLORS: Record<Part["kind"], [string, string, string]> = {
  bar: ["#c6d0d6", "#75838d", "#4f5d67"],
  wood: ["#e0a96d", "#b07a45", "#8a5c30"],
  sheet: ["#9aa7b0", "#5d6a73", "#4f5d67"],
};
