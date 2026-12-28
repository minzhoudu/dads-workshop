import type { Vec3 } from "@/lib/types";
import {
  AXES,
  barAt,
  drawPoints,
  drawStart,
  alongBar,
  EDGE_PX,
  freePlane,
  grabAt,
  guideAt,
  hit,
  movePoints,
  moveTo,
  nearRay,
  nearestEdge,
  nearestPoint,
  onPlane,
  pxFrom,
  stepAt,
  through,
  toStep,
  type Bar,
  type Eye,
  type Plate,
  type SnapScene,
} from "./infer";
import { add, cross, dot, len, mul, roundPoint, sub, turnVector, unitVector } from "./vec";

/*
 * What the pointer means for the tools that turn, pull, draw rectangles and lay construction lines.
 * Built on the snapping in `infer`, and like it free of three.js.
 */

// ---- planes ----

/** A plane to draw or turn in: its normal, and two axes in it with `e1` × `e2` = `n`. */
export interface Plane {
  n: Vec3;
  e1: Vec3;
  e2: Vec3;
}

/** The model's planes by the axis they face: from the side, lying, from the front. */
export const PLANES: [Plane, Plane, Plane] = [
  { n: [1, 0, 0], e1: [0, 0, -1], e2: [0, 1, 0] },
  { n: [0, 1, 0], e1: [1, 0, 0], e2: [0, 0, -1] },
  { n: [0, 0, 1], e1: [1, 0, 0], e2: [0, 1, 0] },
];

/** The plane facing `n` (either way for the model's own planes). */
export function planeFacing(n: Vec3): Plane {
  const k = [0, 1, 2].find((i) => Math.abs(n[i]) > 0.9999);
  if (k !== undefined) return PLANES[k];
  const e1 = unitVector(cross([0, 1, 0], n));
  return { n, e1, e2: cross(n, e1) };
}

/** A point clicked to turn around or to start a plate at: anything in the model, a line, or the floor. */
export interface Spot {
  p: Vec3;
  label: string;
  bar?: number;
  plate?: number;
  /** The plane of the side pointed at, or the one free points land on. */
  plane: Plane;
}

export function spotAt(eye: Eye, scene: SnapScene, x: number, y: number): Spot | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars) ?? hit(ray, scene.plates);
  const plane = planeFacing(front ? front.n : freePlane(eye, [0, 0, 0]).n);
  const line = guideAt(eye, ray, x, y, scene);
  const g = grabAt(eye, scene, x, y);
  if (g && !(line && g.label === "na površini")) return { ...g, p: roundPoint(g.p), plane };
  if (line) return { p: roundPoint(line.p), label: "na liniji", plane };
  const free = drawStart(eye, { ...scene, bars: [], plates: [], guides: [] }, x, y);
  return free && { p: free.p, label: free.label, plane };
}

// ---- turning ----

export interface TurnResult {
  /** Unit direction from the centre, in the plane of the turn. */
  dir: Vec3;
  /** Where the arm ends, for drawing it. */
  to: Vec3;
  /** Degrees from the zero arm, −180 to 180. */
  deg: number;
  label: string;
}

/** A pointed-at angle within this many degrees of a multiple of 15 becomes it. */
const ANGLE_CATCH = 3;

/**
 * The arm from centre `c` to the pointer, in the plane across `axis`; with `zero`, the angle from it.
 * A point of the model gives its exact angle, a free one is caught at every 15° and else rounded to 1°.
 */
export function turnTo(eye: Eye, scene: SnapScene, x: number, y: number, c: Vec3, axis: Vec3, zero: Vec3 | null): TurnResult | null {
  const ray = eye.ray(x, y);
  const point = nearestPoint(eye, ray, x, y, movePoints(scene), hit(ray, scene.bars));
  const flat = (p: Vec3) => {
    const v = sub(p, c);
    return sub(v, mul(axis, dot(v, axis)));
  };
  const usable = point && len(flat(point.p)) > 1 ? point : null;
  const p = usable ? usable.p : onPlane(ray, c, axis);
  if (!p) return null;
  const v = flat(p);
  const r = len(v);
  if (r < 1) return null;
  const from = zero ?? planeFacing(axis).e1;
  let deg = (Math.atan2(dot(cross(from, v), axis), dot(from, v)) * 180) / Math.PI;
  if (!usable) {
    const near = Math.round(deg / 15) * 15;
    deg = Math.abs(deg - near) < ANGLE_CATCH ? near : Math.round(deg);
  }
  const dir = usable ? unitVector(v) : turnVector(from, axis, deg);
  return { dir, to: add(c, mul(dir, r)), deg, label: usable ? usable.label : "" };
}

// ---- pulling ----

export type PlateEdge = "u+" | "u-" | "v+" | "v-";

/** An end of a bar or an edge of a plate that can be pulled, and which way out is. */
export type PullSpot = { p: Vec3; dir: Vec3; length: number } & (
  { kind: "bar"; index: number; end: "a" | "b" } | { kind: "plate"; index: number; edge: PlateEdge; line: [Vec3, Vec3] }
);

export function pullAt(eye: Eye, scene: SnapScene, x: number, y: number): PullSpot | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  const bar: Bar | null = front ? (front.s as Bar) : barAt(eye, ray, x, y, scene.bars, null);
  if (bar) {
    const half = bar.h[2];
    const t = front ? dot(sub(front.p, bar.a), bar.e[2]) : (nearRay(bar.a, bar.e[2], ray) ?? 0);
    return t > half
      ? { kind: "bar", index: bar.index, end: "b", p: bar.b, dir: bar.e[2], length: half * 2 }
      : { kind: "bar", index: bar.index, end: "a", p: bar.a, dir: mul(bar.e[2], -1), length: half * 2 };
  }
  // An edge is aimed at from just outside the plate as often as from inside.
  const near = EDGE_PX * (eye.reach ?? 1) * 0.7;
  const tries = [
    [0, 0],
    [near, 0],
    [-near, 0],
    [0, near],
    [0, -near],
  ];
  let on = null;
  for (const [dx, dy] of tries) on ??= hit(eye.ray(x + dx, y + dy), scene.plates);
  if (!on) return null;
  const s = on.s as Plate;
  const w = sub(on.p, s.c);
  const [a, b] = [dot(w, s.e[0]), dot(w, s.e[1])];
  // The edge nearest to where the plate is pointed at.
  const alongU = s.h[0] - Math.abs(a) < s.h[1] - Math.abs(b);
  const k = alongU ? 0 : 1;
  const sign = (alongU ? a : b) >= 0 ? 1 : -1;
  const mid = add(s.c, mul(s.e[k], sign * s.h[k]));
  const side = mul(s.e[1 - k], s.h[1 - k]);
  return {
    kind: "plate",
    index: s.index,
    edge: `${alongU ? "u" : "v"}${sign > 0 ? "+" : "-"}`,
    p: mid,
    dir: mul(s.e[k], sign),
    length: s.h[k] * 2,
    line: [sub(mid, side), add(mid, side)],
  };
}

export interface PullResult {
  /** How much longer (or shorter) it gets, mm. */
  delta: number;
  /** The new length, mm. */
  length: number;
  to: Vec3;
  label: string;
}

/** Nothing is pulled shorter than this, mm. */
export const MIN_PULL = 10;

/** How far `spot` is pulled to the pointer. `scene` is the model without the piece; `length` its length now as the cut list counts it. */
export function pullTo(eye: Eye, scene: SnapScene, x: number, y: number, spot: PullSpot, length: number): PullResult | null {
  const r = moveTo(eye, scene, x, y, spot.p, spot.dir);
  if (!r) return null;
  let delta = dot(r.d, spot.dir);
  // A free pull comes to a round length, not a round change of an odd one.
  if (r.free) {
    const ray = eye.ray(x, y);
    const t = nearRay(spot.p, spot.dir, ray);
    if (t === null) return null;
    delta = toStep(length + t, stepAt(eye, spot.p)) - length;
  }
  delta = Math.max(delta, MIN_PULL - length);
  return { delta, length: length + delta, to: add(spot.p, mul(spot.dir, delta)), label: r.free ? "" : r.label };
}

// ---- rectangles ----

/** The first corner of a rectangle: the point, and the bar it lies on when a frame should fit against that bar. */
export interface Corner extends Spot {
  /** A point of a bar's surface (a corner of it), not of its centreline. */
  outside?: boolean;
}

/**
 * Where a rectangle starts. A frame (`bars`) takes points on the centrelines of bars, to be fitted
 * between or over them; a plate takes points of their surfaces.
 */
export function cornerAt(eye: Eye, scene: SnapScene, x: number, y: number, bars: boolean): Corner | null {
  if (!bars) return spotAt(eye, scene, x, y);
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  // From afar a bar's end and its corners are the same spot: the end is meant. Up close the corners can be had.
  const point =
    nearestPoint(eye, ray, x, y, drawPoints(scene), front) ??
    nearestPoint(
      eye,
      ray,
      x,
      y,
      movePoints(scene).filter((c) => c.label === "ugao"),
      front,
    );
  const plane = planeFacing(freePlane(eye, [0, 0, 0]).n);
  if (point) return { p: roundPoint(point.p), label: point.label, bar: point.bar, outside: point.label === "ugao", plane };
  const bar = barAt(eye, ray, x, y, scene.bars, front);
  if (bar) return { p: roundPoint(alongBar(eye, ray, bar, front)), label: "na šipki", bar: bar.index, plane };
  return spotAt(eye, { ...scene, bars: [] }, x, y);
}

export interface RectResult {
  plane: Plane;
  /** One corner, and the signed sides along the plane's `e1` and `e2`. */
  o: Vec3;
  w: number;
  h: number;
  /** For a frame: which way along the normal it moves by half its own depth, to sit on the bars or flush with them. */
  lift: number;
  label: string;
}

/** Spots on a surface or the floor that are nowhere in particular. */
const LOOSE: ReadonlySet<string> = new Set(["na podu", "slobodna tačka", "na površini", "na ploči"]);

/**
 * The rectangle from corner `from` to the pointer. Without `facing` it lies in the plane the two
 * corners share, when they are points of the model, and else in the start's own.
 */
export function rectTo(eye: Eye, scene: SnapScene, x: number, y: number, from: Corner, facing: number | null, bars: boolean): RectResult | null {
  const ray = eye.ray(x, y);
  const there = cornerAt(eye, scene, x, y, bars);
  // Only a point that means something is taken from the model; elsewhere the far corner slides over the plane.
  const caught = there && !LOOSE.has(there.label) ? there : null;
  const F = from.p;
  let plane = facing === null ? from.plane : PLANES[facing];
  if (facing === null && caught) {
    const v = sub(caught.p, F).map(Math.abs);
    // A corner on one bar's edge and one on another's centreline are off by half a section: still that plane.
    const k = [0, 1, 2].find((i) => {
      const least = Math.min(v[(i + 1) % 3], v[(i + 2) % 3]);
      return least > 10 && v[i] <= Math.max(1, Math.min(60, least / 10));
    });
    if (k !== undefined) plane = PLANES[k];
  }
  const { n, e1, e2 } = plane;
  const loose = caught ? null : onPlane(ray, F, n);
  if (!caught && !loose) return null;
  const v = sub(caught ? caught.p : loose!, F);
  const step = stepAt(eye, F);
  let w = dot(v, e1);
  let h = dot(v, e2);
  if (!caught) [w, h] = [toStep(w, step), toStep(h, step)];
  if (Math.abs(w) < 10 || Math.abs(h) < 10) return null;
  if (!bars) return { plane, o: F, w, h, lift: 0, label: caught?.label ?? "" };

  // A frame fits against the bars its corners are on: between two posts, or over the ends of legs.
  const barOf = (c: Corner | null) => (c?.bar === undefined ? undefined : scene.bars.find((b) => b.index === c.bar));
  /** How far the corner `c` moves along `e` (a unit vector into the rectangle). */
  const fit = (c: Corner | null, e: Vec3): number => {
    const b = barOf(c);
    if (!b || !c || c.outside || Math.abs(dot(b.e[2], e)) > 0.5) return 0;
    const x0 = through(c.p, e, { ...b, h: [b.h[0], b.h[1], b.h[2] + 1] });
    return x0 ? (onEnd(b, c) ? x0.in.t : x0.out.t) : 0;
  };
  /** The corner is on the very end of a bar standing on the plane, like the top of a leg: the frame goes over it. */
  const onEnd = (b: Bar, c: Corner) => Math.abs(dot(b.e[2], n)) > 0.9 && Math.abs(dot(sub(c.p, b.c), b.e[2])) > b.h[2] - 1;
  const [sw, sh] = [Math.sign(w), Math.sign(h)];
  const [w0, w1] = [fit(from, mul(e1, sw)), fit(caught, mul(e1, -sw))];
  const [h0, h1] = [fit(from, mul(e2, sh)), fit(caught, mul(e2, -sh))];
  const W = Math.abs(w) - w0 - w1;
  const H = Math.abs(h) - h0 - h1;
  if (W < 10 || H < 10) return null;
  const b = barOf(from);
  let lift = 0;
  if (b && onEnd(b, from)) lift = Math.sign(dot(sub(F, b.c), n));
  else if (b && from.outside) lift = Math.sign(dot(sub(b.c, F), n));
  return { plane, o: add(F, add(mul(e1, sw * w0), mul(e2, sh * h0))), w: sw * W, h: sh * H, lift, label: caught?.label ?? "" };
}

// ---- construction lines ----

/** What a construction line is laid beside: an edge, a bar's axis or another line. */
export interface GuideStart {
  p: Vec3;
  dir: Vec3;
  label: string;
}

export function guideStart(eye: Eye, scene: SnapScene, x: number, y: number): GuideStart | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  const edge = nearestEdge(eye, ray, x, y, scene, front);
  if (edge) return { p: edge.p, dir: edge.dir, label: edge.label };
  const bar = barAt(eye, ray, x, y, scene.bars, front);
  if (bar) return { p: alongBar(eye, ray, bar, front), dir: bar.e[2], label: "osa šipke" };
  const line = guideAt(eye, ray, x, y, scene);
  return line && { p: line.p, dir: line.g.dir, label: "linija" };
}

export interface GuideResult {
  p: Vec3;
  /** Which way from the start, square to it, and how far. */
  off: Vec3;
  length: number;
  axis: number | null;
  label: string;
}

/** The line parallel to `from` at the pointer. `lock` holds the direction it moves off in. */
export function guideTo(eye: Eye, scene: SnapScene, x: number, y: number, from: GuideStart, lock: Vec3 | null): GuideResult | null {
  const ray = eye.ray(x, y);
  const square = (v: Vec3) => Math.abs(dot(v, from.dir)) < 0.02;
  let ways = lock && square(lock) ? [lock] : AXES.map((a) => a.dir).filter(square);
  // Beside a slanted bar only one of the axes is square to it; the other way lies in its own plane.
  if (ways.length === 1 && !lock) ways = [ways[0], unitVector(cross(from.dir, ways[0]))];
  if (!ways.length) {
    const s = unitVector(cross(from.dir, [0, 1, 0]));
    ways = [s, unitVector(cross(from.dir, s))];
  }
  const point = nearestPoint(eye, ray, x, y, movePoints({ ...scene, guides: [] }), hit(ray, scene.bars));
  let best: { off: Vec3; t: number } | null = null;
  if (point) {
    const v = sub(point.p, from.p);
    for (const off of ways) if (!best || Math.abs(dot(v, off)) > Math.abs(best.t)) best = { off, t: dot(v, off) };
  } else {
    let bestD = Infinity;
    for (const off of ways) {
      const t = nearRay(from.p, off, ray);
      if (t === null) continue;
      const d = pxFrom(eye, add(from.p, mul(off, t)), x, y);
      if (d < bestD) {
        bestD = d;
        best = { off, t: toStep(t, stepAt(eye, from.p)) };
      }
    }
    if (bestD > 40 * EDGE_PX) return null;
  }
  if (!best || Math.abs(best.t) < 0.5) return null;
  const off = best.t < 0 ? mul(best.off, -1) : best.off;
  const length = Math.abs(best.t);
  const axis = AXES.findIndex((a) => Math.abs(dot(a.dir, off)) > 0.9999);
  return { p: add(from.p, mul(off, length)), off, length, axis: axis < 0 ? null : axis, label: point ? `u ravni: ${point.label}` : "" };
}
