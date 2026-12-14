import { sectionFrame, sectionPoints, type MemberCut } from "@/lib/joints";
import { panelCorners, panelNormal } from "@/lib/panels";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";

/*
 * Snapping in the 3D view: from where the pointer is on screen to the point in space the user most
 * likely means. Works on plain data (bars as boxes or cylinders, plates as boxes) and an `Eye` that
 * knows the camera, so it has no three.js in it.
 *
 * Distances to the pointer are compared in screen pixels, so snapping feels the same at any zoom.
 */

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unitVector = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
const unit = unitVector;
const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
export const roundPoint = (v: Vec3): Vec3 => [r1(v[0]), r1(v[1]), r1(v[2])];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** How near the pointer has to be to a point, an edge or an axis to snap to it, in pixels. */
const POINT_PX = 13;
const EDGE_PX = 7;
const AXIS_PX = 11;
/** Points further than this from the model's zero are not offered (the view runs into the horizon), mm. */
const FAR = 200_000;

export interface Ray {
  o: Vec3;
  d: Vec3;
}

/** The camera, as snapping needs it. */
export interface Eye {
  /** Where a point shows, in pixels from the view's top left; null behind the camera. */
  toScreen: (p: Vec3) => [number, number] | null;
  ray: (x: number, y: number) => Ray;
  /** How many millimetres one pixel covers at the depth of `p`. */
  mmPerPx: (p: Vec3) => number;
  /** Unit vector the camera looks along. */
  look: Vec3;
  /** How much wider than for a mouse to reach, for a finger. */
  reach?: number;
}

/** The model's axes as the view colours them: X red (width), Y blue (height), Z green (depth). */
export const AXES: { dir: Vec3; name: string; color: string }[] = [
  { dir: [1, 0, 0], name: "po širini", color: "#ff6b6b" },
  { dir: [0, 1, 0], name: "po visini", color: "#6ba8ff" },
  { dir: [0, 0, 1], name: "po dubini", color: "#6bdc7d" },
];

/** A bar or a plate as a solid: a box around `c`, or a cylinder along `e[2]` when `round`. */
interface Solid {
  kind: "bar" | "plate";
  index: number;
  c: Vec3;
  /** Unit axes and the half size along each; a bar runs along `e[2]`. */
  e: [Vec3, Vec3, Vec3];
  h: [number, number, number];
  round: boolean;
}

interface Bar extends Solid {
  kind: "bar";
  a: Vec3;
  b: Vec3;
  /** The corners of the end faces as cut; empty for a round bar. */
  corners: Vec3[];
}

interface Plate extends Solid {
  kind: "plate";
  corners: Vec3[];
}

/** What can be snapped to. */
export interface SnapScene {
  bars: Bar[];
  plates: Plate[];
  /** Height of the plane free points land on when the camera looks down. */
  floorY: number;
}

/** The solids of the pieces in `bars` and plates in `plates` (indices into the drawing), the visible ones. */
export function snapScene(
  members: MemberDraft[],
  panels: PanelDraft[],
  byCode: Map<string, ProfileLite>,
  cuts: MemberCut[],
  bars: Iterable<number>,
  plates: Iterable<number>,
): SnapScene {
  const out: SnapScene = { bars: [], plates: [], floorY: members.length ? Math.min(...members.flatMap((m) => [m.a[1], m.b[1]])) : 0 };
  for (const i of bars) {
    const m = members[i];
    const p = m && byCode.get(m.profileCode);
    const f = m && sectionFrame(m.a, m.b, m);
    if (!p || !f) continue;
    const round = p.kind === "round_tube" || p.kind === "round_bar";
    const big = Math.max(p.widthMm, p.heightMm) / 2;
    const small = round ? big : Math.min(p.widthMm, p.heightMm) / 2;
    const cut = cuts[i];
    const corners = round
      ? []
      : sectionPoints(f, p).flatMap((s) => [add(add(m.a, s), mul(f.dir, cut ? -dot(cut.a.k, s) : 0)), add(add(m.b, s), mul(f.dir, cut ? dot(cut.b.k, s) : 0))]);
    out.bars.push({ kind: "bar", index: i, a: m.a, b: m.b, c: mul(add(m.a, m.b), 0.5), e: [f.ex, f.ey, f.dir], h: [big, small, f.length / 2], round, corners });
  }
  for (const k of plates) {
    const p = panels[k];
    if (!p || len(p.u) < 0.5 || len(p.v) < 0.5) continue;
    const corners = panelCorners(p);
    const c = mul(corners.reduce(add), 1 / corners.length);
    const n = panelNormal(p);
    out.plates.push({ kind: "plate", index: k, c, e: [unit(p.u), unit(p.v), n], h: [len(p.u) / 2, len(p.v) / 2, Math.abs(dot(sub(corners[4], corners[0]), n)) / 2], round: false, corners });
  }
  return out;
}

interface Crossing {
  t: number;
  /** Outward normal of the side crossed. */
  n: Vec3;
  /** The side is an end face of a bar, not one of its long sides. */
  cap: boolean;
}

/** Where the line `o` + t·`d` goes into and comes out of a solid, or null when it misses it. */
function through(o: Vec3, d: Vec3, s: Solid): { in: Crossing; out: Crossing } | null {
  let a: Crossing = { t: -Infinity, n: [0, 0, 0], cap: false };
  let b: Crossing = { t: Infinity, n: [0, 0, 0], cap: false };
  const w = sub(o, s.c);
  if (s.round) {
    // The round side: |w + t·d| across the axis equals the radius.
    const wx = dot(w, s.e[0]);
    const wy = dot(w, s.e[1]);
    const dx = dot(d, s.e[0]);
    const dy = dot(d, s.e[1]);
    const A = dx * dx + dy * dy;
    const C = wx * wx + wy * wy - s.h[0] * s.h[0];
    if (A < 1e-12) {
      if (C > 0) return null;
    } else {
      const B = wx * dx + wy * dy;
      const D = B * B - A * C;
      if (D < 0) return null;
      const at = (t: number): Crossing => ({ t, n: unit(add(mul(s.e[0], wx + t * dx), mul(s.e[1], wy + t * dy))), cap: false });
      a = at((-B - Math.sqrt(D)) / A);
      b = at((-B + Math.sqrt(D)) / A);
    }
  }
  for (const k of s.round ? ([2] as const) : ([0, 1, 2] as const)) {
    const q = dot(w, s.e[k]);
    const v = dot(d, s.e[k]);
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(q) > s.h[k] + 0.05) return null;
      continue;
    }
    const sign = Math.sign(v);
    const t0 = (-sign * s.h[k] - q) / v;
    const t1 = (sign * s.h[k] - q) / v;
    const cap = s.kind === "bar" && k === 2;
    if (t0 > a.t) a = { t: t0, n: mul(s.e[k], -sign), cap };
    if (t1 < b.t) b = { t: t1, n: mul(s.e[k], sign), cap };
  }
  return a.t < b.t ? { in: a, out: b } : null;
}

interface Hit {
  s: Solid;
  t: number;
  p: Vec3;
  n: Vec3;
}

/** The nearest solid of `list` under the pointer. */
function hit(ray: Ray, list: Solid[]): Hit | null {
  let best: Hit | null = null;
  for (const s of list) {
    const x = through(ray.o, ray.d, s);
    if (!x || x.in.t <= 0 || (best && best.t <= x.in.t)) continue;
    best = { s, t: x.in.t, p: add(ray.o, mul(ray.d, x.in.t)), n: x.in.n };
  }
  return best;
}

/** Parameter on the line `o` + t·`d` (unit `d`) nearest to the pointer's ray; null when the two run nearly the same way. */
function nearRay(o: Vec3, d: Vec3, ray: Ray): number | null {
  const c = dot(d, ray.d);
  const den = 1 - c * c;
  if (den < 0.002) return null;
  const w = sub(o, ray.o);
  const t = (c * dot(ray.d, w) - dot(d, w)) / den;
  // Behind the camera the nearest point means nothing.
  return dot(sub(add(o, mul(d, t)), ray.o), ray.d) > 0 ? t : null;
}

const pxFrom = (eye: Eye, p: Vec3, x: number, y: number) => {
  const q = eye.toScreen(p);
  return q ? Math.hypot(q[0] - x, q[1] - y) : Infinity;
};

interface Candidate {
  p: Vec3;
  label: string;
  /** How far in front of the point something may be without hiding it, mm (the inside of its own bar). */
  slack: number;
  bar?: number;
  /** The point is a spot along the bar, not its end: a piece drawn from here stops at the bar's side. */
  along?: boolean;
  plate?: number;
}

/** The candidate nearest the pointer, of those in reach and not hidden behind a bar. */
function nearestPoint(eye: Eye, ray: Ray, x: number, y: number, list: Candidate[], front: Hit | null): Candidate | null {
  let best: Candidate | null = null;
  let bestD = POINT_PX * (eye.reach ?? 1);
  for (const c of list) {
    const d = pxFrom(eye, c.p, x, y);
    if (d >= bestD) continue;
    if (front && dot(sub(c.p, ray.o), ray.d) - c.slack > front.t) continue;
    bestD = d;
    best = c;
  }
  return best;
}

/** The bar under the pointer, or one the pointer almost touches (thin bars seen from afar). */
function barAt(eye: Eye, ray: Ray, x: number, y: number, bars: Bar[], front: Hit | null): Bar | null {
  if (front) return front.s as Bar;
  let best: Bar | null = null;
  let bestD = EDGE_PX * (eye.reach ?? 1);
  for (const b of bars) {
    const t = nearRay(b.a, b.e[2], ray);
    if (t === null) continue;
    const p = add(b.a, mul(b.e[2], clamp(t, 0, b.h[2] * 2)));
    const d = pxFrom(eye, p, x, y) - Math.max(b.h[0], b.h[1]) / eye.mmPerPx(p);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** Steps free lengths are rounded to: 10 mm, or 1 mm zoomed in close. */
const stepAt = (eye: Eye, p: Vec3) => (eye.mmPerPx(p) < 0.5 ? 1 : 10);
const toStep = (v: number, step: number) => Math.round(v / step) * step;

/** The plane free points land on: level with `at`, or upright and facing the camera when it looks along the floor. */
function freePlane(eye: Eye, at: Vec3): { o: Vec3; n: Vec3; e1: Vec3; e2: Vec3 } {
  if (Math.abs(eye.look[1]) > 0.3) return { o: at, n: [0, 1, 0], e1: [1, 0, 0], e2: [0, 0, 1] };
  return Math.abs(eye.look[2]) >= Math.abs(eye.look[0]) ? { o: at, n: [0, 0, 1], e1: [1, 0, 0], e2: [0, 1, 0] } : { o: at, n: [1, 0, 0], e1: [0, 0, 1], e2: [0, 1, 0] };
}

function onPlane(ray: Ray, o: Vec3, n: Vec3): Vec3 | null {
  const v = dot(ray.d, n);
  if (Math.abs(v) < 1e-4) return null;
  const t = dot(sub(o, ray.o), n) / v;
  const p = add(ray.o, mul(ray.d, t));
  return t > 0 && len(p) < FAR ? p : null;
}

/** The axis through `from` the pointer is nearest to on screen, and the spot on it; null when none is close. */
function nearAxis(eye: Eye, ray: Ray, x: number, y: number, from: Vec3): { axis: number; t: number } | null {
  let best: { axis: number; t: number } | null = null;
  let bestD = AXIS_PX * (eye.reach ?? 1);
  AXES.forEach(({ dir }, axis) => {
    const t = nearRay(from, dir, ray);
    if (t === null || Math.abs(t) > FAR) return;
    const d = pxFrom(eye, add(from, mul(dir, t)), x, y);
    if (d < bestD) {
      bestD = d;
      best = { axis, t };
    }
  });
  return best;
}

/** The axis a direction runs along, or null. */
export function axisOf(d: Vec3): number | null {
  const k = AXES.findIndex((a) => Math.abs(dot(a.dir, d)) > 0.99999);
  return k < 0 ? null : k;
}

/** A free spot seen from `from`: its direction caught at 45° on the plane, its length rounded. */
function freeFrom(eye: Eye, ray: Ray, from: Vec3): Vec3 | null {
  const pl = freePlane(eye, from);
  const p = onPlane(ray, pl.o, pl.n);
  if (!p) return null;
  const v = sub(p, from);
  let ang = Math.atan2(dot(v, pl.e2), dot(v, pl.e1));
  const near = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
  if (Math.abs(ang - near) < (4 * Math.PI) / 180) ang = near;
  const l = toStep(len(v), stepAt(eye, p));
  return add(from, add(mul(pl.e1, l * Math.cos(ang)), mul(pl.e2, l * Math.sin(ang))));
}

// ---- drawing a bar ----

/** Where a bar being drawn starts. */
export interface Anchor {
  /** The point its centreline runs through: on the axis of the bar it starts from, or the very spot. */
  p: Vec3;
  /** Where the marker shows: on the surface clicked. */
  at: Vec3;
  label: string;
  /** The bar it starts from, when it should start at that bar's side. */
  bar?: number;
  /** Snapped to something in the model, not a free point. */
  snapped: boolean;
}

/** The points of bars and plates a drawn bar can start or end at. */
function drawPoints(scene: SnapScene): Candidate[] {
  return [
    ...scene.bars.flatMap((b): Candidate[] => {
      const slack = 2 * (b.h[0] + b.h[1]);
      return [
        { p: b.a, label: "kraj šipke", slack, bar: b.index },
        { p: b.b, label: "kraj šipke", slack, bar: b.index },
        { p: b.c, label: "sredina šipke", slack, bar: b.index, along: true },
      ];
    }),
    ...platePoints(scene),
  ];
}

const platePoints = (scene: SnapScene): Candidate[] =>
  scene.plates.flatMap((p): Candidate[] => [
    ...p.corners.map((c) => ({ p: c, label: "ugao ploče", slack: 3, plate: p.index })),
    { p: p.c, label: "sredina ploče", slack: 2 * p.h[2] + 5, plate: p.index },
  ]);

/** The spot along bar `b` the pointer is at, on its centreline, measured in round steps from its nearer end. */
function alongBar(eye: Eye, ray: Ray, b: Bar, front: Hit | null): Vec3 {
  const l = b.h[2] * 2;
  const raw = front && front.s === b ? dot(sub(front.p, b.a), b.e[2]) : (nearRay(b.a, b.e[2], ray) ?? 0);
  const t = clamp(raw, 0, l);
  const step = stepAt(eye, b.c);
  const s = t <= l / 2 ? toStep(t, step) : l - toStep(l - t, step);
  return add(b.a, mul(b.e[2], clamp(s, 0, l)));
}

/** Where a click would start a bar. */
export function drawStart(eye: Eye, scene: SnapScene, x: number, y: number): Anchor | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  const point = nearestPoint(eye, ray, x, y, drawPoints(scene), front);
  if (point) return { p: point.p, at: point.p, label: point.label, bar: point.along ? point.bar : undefined, snapped: true };
  const bar = barAt(eye, ray, x, y, scene.bars, front);
  if (bar) {
    const p = alongBar(eye, ray, bar, front);
    // The marker sits on the side looked at, in the middle of its width.
    const at = front && !bar.round ? add(p, mul(front.n, Math.abs(dot(front.n, bar.e[2])) > 0.5 ? 0 : Math.abs(dot(front.n, bar.e[0])) > 0.5 ? bar.h[0] : bar.h[1])) : p;
    return { p, at, label: "na šipki", bar: bar.index, snapped: true };
  }
  const plate = hit(ray, scene.plates);
  if (plate) return { p: plate.p, at: plate.p, label: "na ploči", snapped: true };
  const pl = freePlane(eye, [0, scene.floorY, 0]);
  const p = onPlane(ray, pl.o, pl.n);
  if (!p) return null;
  const step = stepAt(eye, p);
  const q = p.map((c, k) => (Math.abs(pl.n[k]) > 0.5 ? pl.o[k] : toStep(c, step))) as Vec3;
  return { p: q, at: q, label: pl.n[1] ? "na podu" : "slobodna tačka", snapped: false };
}

export interface DrawResult {
  a: Vec3;
  b: Vec3;
  /** The end stops at a slant against the side of a bar, to be cut to lie flat against it. */
  fitA: boolean;
  fitB: boolean;
  dir: Vec3;
  length: number;
  axis: number | null;
  label: string;
  /** The end landed on something in the model; a free end can be drawn on from. */
  snapped: boolean;
  /** The bars it starts and stops at, to show the cut. */
  hosts: number[];
}

/** A bar meeting another at a smaller angle than this is not stopped at its side. */
const MIN_ANGLE_SIN = Math.sin((15 * Math.PI) / 180);

/** The end of a piece running along `d` at the side of `s` crossed at `c`: flat against it when slanted. */
const slanted = (d: Vec3, c: Crossing) => !c.cap && Math.abs(dot(d, c.n)) < 0.9998;

/**
 * The bar drawn from `from` to where the pointer is. From and to another bar it runs from side to
 * side (its own length, ready to cut); near an axis it runs along it; `lock` holds a direction and
 * takes only the distance from what the pointer is on; `length` (typed) sets the exact length.
 */
export function drawEnd(eye: Eye, scene: SnapScene, x: number, y: number, from: Anchor, lock: Vec3 | null, length?: number): DrawResult | null {
  const ray = eye.ray(x, y);
  const others: SnapScene = { ...scene, bars: scene.bars.filter((b) => b.index !== from.bar) };
  const front = hit(ray, others.bars);
  const F = from.p;
  const point = nearestPoint(
    eye,
    ray,
    x,
    y,
    drawPoints(others).filter((c) => len(sub(c.p, F)) > 1),
    front,
  );
  const bar = point ? (point.along ? (others.bars.find((b) => b.index === point.bar) ?? null) : null) : barAt(eye, ray, x, y, others.bars, front);
  const plate = point || bar ? null : hit(ray, others.plates);

  /** The end: a point on the line, the bar it stops at, or a free spot whose length is rounded. */
  let to: Vec3 | null = null;
  let host: Bar | null = null;
  let free = false;
  let label = "";

  if (lock) {
    const alongLock = (p: Vec3) => add(F, mul(lock, dot(sub(p, F), lock)));
    if (point && !point.along) {
      to = alongLock(point.p);
      label = `u ravni: ${point.label}`;
    } else if (bar) {
      const x0 = through(F, lock, bar);
      if (x0 && Math.abs(dot(lock, bar.e[2])) < 0.97) {
        to = add(F, mul(lock, (x0.in.t + x0.out.t) / 2));
        host = bar;
        label = "na šipki";
      } else {
        to = alongLock(point ? point.p : alongBar(eye, ray, bar, front));
        label = `u ravni: ${point ? point.label : "šipka"}`;
      }
    } else if (plate && Math.abs(dot(plate.n, lock)) > 0.05) {
      to = add(F, mul(lock, dot(sub(plate.p, F), plate.n) / dot(lock, plate.n)));
      label = "na ploči";
    } else {
      const t = nearRay(F, lock, ray);
      if (t === null || Math.abs(t) > FAR) return null;
      to = add(F, mul(lock, t));
      free = true;
    }
  } else if (point && !bar) {
    to = point.p;
    label = point.label;
  } else {
    const ax = nearAxis(eye, ray, x, y, F);
    if (bar) {
      // Along an axis straight into the bar, else square to it, else to the spot pointed at.
      const x0 = ax && Math.abs(dot(AXES[ax.axis].dir, bar.e[2])) < 0.97 ? through(F, AXES[ax.axis].dir, bar) : null;
      if (ax && x0) to = add(F, mul(AXES[ax.axis].dir, (x0.in.t + x0.out.t) / 2));
      else if (point) to = point.p;
      else {
        const foot = dot(sub(F, bar.a), bar.e[2]);
        const square = add(bar.a, mul(bar.e[2], foot));
        if (foot > 0 && foot < bar.h[2] * 2 && len(sub(square, F)) > 1 && pxFrom(eye, square, x, y) < POINT_PX + bar.h[0] / eye.mmPerPx(square)) {
          to = square;
          label = "upravno na šipku";
        } else to = alongBar(eye, ray, bar, front);
      }
      host = bar;
      label ||= point ? point.label : "na šipki";
    } else if (ax) {
      to = add(F, mul(AXES[ax.axis].dir, ax.t));
      free = true;
    } else if (plate) {
      to = plate.p;
      label = "na ploči";
    } else {
      to = freeFrom(eye, ray, F);
      free = true;
    }
  }
  if (!to) return null;
  const v = sub(to, F);
  if (len(v) < 0.5) return null;
  const d = unit(v).map((c) => (Math.abs(c) < 1e-9 ? 0 : c)) as Vec3;

  // The start moves out to the side of the bar it was begun on, the way the new bar leaves it.
  let a = F;
  let fitA = false;
  const own = from.bar === undefined ? undefined : scene.bars.find((b) => b.index === from.bar);
  if (own) {
    const x0 = through(F, d, own);
    if (Math.abs(dot(d, own.e[2])) > 0.97) a = from.at;
    else if (x0 && Math.abs(dot(d, x0.out.n)) > MIN_ANGLE_SIN) {
      a = add(F, mul(d, x0.out.t));
      fitA = slanted(d, x0.out);
    }
  }
  let b = to;
  let fitB = false;
  let stopped: Bar | null = null;
  if (length !== undefined) b = add(a, mul(d, length));
  else if (host) {
    const x0 = through(a, d, host);
    if (x0 && x0.in.t > 1 && Math.abs(dot(d, x0.in.n)) > MIN_ANGLE_SIN) {
      b = add(a, mul(d, x0.in.t));
      fitB = slanted(d, x0.in);
      stopped = host;
    }
  } else if (free) {
    const step = stepAt(eye, to);
    b = add(a, mul(d, toStep(dot(sub(to, a), d), step)));
  }
  a = roundPoint(a);
  b = roundPoint(b);
  const l = len(sub(b, a));
  if (l < 1 || dot(sub(b, a), d) <= 0) return null;
  const axis = axisOf(d);
  return {
    a,
    b,
    fitA,
    fitB,
    dir: d,
    length: l,
    axis,
    label: [axis !== null && AXES[axis].name, label].filter(Boolean).join(" · "),
    snapped: length === undefined && !free,
    hosts: [...(own ? [own.index] : []), ...(stopped ? [stopped.index] : [])],
  };
}

// ---- moving ----

export interface Grab {
  p: Vec3;
  label: string;
  bar?: number;
  plate?: number;
}

/** The points a piece is moved by, and to: ends, middles and corners of bars, corners and middles of plates. */
function movePoints(scene: SnapScene): Candidate[] {
  return [
    ...scene.bars.flatMap((b): Candidate[] => {
      const slack = 2 * (b.h[0] + b.h[1]);
      return [
        ...b.corners.map((p) => ({ p, label: "ugao", slack: 3, bar: b.index })),
        { p: b.a, label: "kraj šipke", slack, bar: b.index },
        { p: b.b, label: "kraj šipke", slack, bar: b.index },
        { p: b.c, label: "sredina šipke", slack, bar: b.index },
      ];
    }),
    ...platePoints(scene),
  ];
}

/** The nearest spot on a visible long edge of a bar, or on an edge of a plate. */
function nearestEdge(eye: Eye, ray: Ray, x: number, y: number, scene: SnapScene, front: Hit | null): Candidate | null {
  let best: Candidate | null = null;
  let bestD = EDGE_PX * (eye.reach ?? 1);
  const offer = (a: Vec3, b: Vec3, c: Omit<Candidate, "p" | "slack">) => {
    const l = len(sub(b, a));
    if (l < 0.5) return;
    const d = unit(sub(b, a));
    const t = nearRay(a, d, ray);
    if (t === null) return;
    const p = add(a, mul(d, clamp(t, 0, l)));
    const px = pxFrom(eye, p, x, y);
    if (px >= bestD || (front && dot(sub(p, ray.o), ray.d) - 3 > front.t)) return;
    bestD = px;
    best = { ...c, p, slack: 3 };
  };
  // A bar's corners come in pairs, one at each end of a long edge.
  for (const b of scene.bars) for (let k = 0; k < b.corners.length; k += 2) offer(b.corners[k], b.corners[k + 1], { label: "na ivici", bar: b.index });
  for (const p of scene.plates) for (let k = 0; k < 4; k++) offer(p.corners[k], p.corners[(k + 1) % 4], { label: "ivica ploče", plate: p.index });
  return best;
}

/** What a click takes hold of: the piece under the pointer and the point on it to move it by. */
export function grabAt(eye: Eye, scene: SnapScene, x: number, y: number): Grab | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  const point = nearestPoint(eye, ray, x, y, movePoints(scene), front) ?? nearestEdge(eye, ray, x, y, scene, front);
  if (point) return { p: point.p, label: point.label, bar: point.bar, plate: point.plate };
  if (front) return { p: front.p, label: "na površini", bar: front.s.index };
  const bar = barAt(eye, ray, x, y, scene.bars, null);
  if (bar) return { p: alongBar(eye, ray, bar, null), label: "na šipki", bar: bar.index };
  const plate = hit(ray, scene.plates);
  return plate ? { p: plate.p, label: "na ploči", plate: plate.s.index } : null;
}

export interface MoveResult {
  to: Vec3;
  d: Vec3;
  length: number;
  axis: number | null;
  label: string;
}

/** The sides of a solid as planes, to line a moved point up with. */
function sidePlanes(s: Solid): { o: Vec3; n: Vec3 }[] {
  return s.e.flatMap((e, k) => [1, -1].map((g) => ({ o: add(s.c, mul(e, g * s.h[k])), n: e })));
}

/**
 * Where the point `from` of the pieces being moved goes. `scene` is the model without them. `lock`
 * holds a direction and takes only the distance from what the pointer is on.
 */
export function moveTo(eye: Eye, scene: SnapScene, x: number, y: number, from: Vec3, lock: Vec3 | null): MoveResult | null {
  const ray = eye.ray(x, y);
  const front = hit(ray, scene.bars);
  const point = nearestPoint(eye, ray, x, y, movePoints(scene), front);
  const done = (to: Vec3, label: string): MoveResult => {
    const d = roundPoint(sub(to, from));
    const l = len(d);
    const axis = l < 0.05 ? null : axisOf(unit(d));
    return { to: add(from, d), d, length: l, axis, label: [axis !== null && AXES[axis].name, label].filter(Boolean).join(" · ") };
  };
  /** Along `dir`: level with the side of the bar or plate pointed at, when that side is near the pointer. */
  const besideOf = (dir: Vec3): { p: Vec3; px: number; label: string } | null => {
    const solid = barAt(eye, ray, x, y, scene.bars, front) ?? hit(ray, scene.plates)?.s;
    if (!solid) return null;
    let best: Vec3 | null = null;
    let bestD = POINT_PX * (eye.reach ?? 1);
    for (const { o, n } of sidePlanes(solid)) {
      const v = dot(dir, n);
      if (Math.abs(v) < 0.3) continue;
      const p = add(from, mul(dir, dot(sub(o, from), n) / v));
      const d = pxFrom(eye, p, x, y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best && { p: best, px: bestD, label: solid.kind === "bar" ? "uz stranu šipke" : "uz ploču" };
  };

  if (lock) {
    const along = (p: Vec3) => add(from, mul(lock, dot(sub(p, from), lock)));
    if (point) return done(along(point.p), `u ravni: ${point.label}`);
    const side = besideOf(lock);
    if (side) return done(side.p, side.label);
    const seen = front ?? hit(ray, scene.plates);
    if (seen && Math.abs(dot(seen.n, lock)) > 0.3) return done(add(from, mul(lock, dot(sub(seen.p, from), seen.n) / dot(lock, seen.n))), "u ravni površine");
    const t = nearRay(from, lock, ray);
    if (t === null || Math.abs(t) > FAR) return null;
    return done(add(from, mul(lock, toStep(t, stepAt(eye, from)))), "");
  }
  const ax = nearAxis(eye, ray, x, y, from);
  const side = ax && besideOf(AXES[ax.axis].dir);
  // Straight up to the side of a bar beats a point of that bar (its middle) that is further from the pointer.
  if (point && !(side && side.px < pxFrom(eye, point.p, x, y))) return done(point.p, point.label);
  if (ax) {
    const dir = AXES[ax.axis].dir;
    return side ? done(side.p, side.label) : done(add(from, mul(dir, toStep(ax.t, stepAt(eye, from)))), "");
  }
  const edge = nearestEdge(eye, ray, x, y, scene, front);
  if (edge) return done(edge.p, edge.label);
  const seen = front ?? hit(ray, scene.plates);
  if (seen) return done(seen.p, seen.s.kind === "bar" ? "na površini" : "na ploči");
  const p = freeFrom(eye, ray, from);
  return p && done(p, "");
}

/** A typed measure in mm: "1200", "1.200", "120 cm", "1,2 m"; null when it is not one. */
export function parseMeasure(text: string): number | null {
  const m = /^(-?)\s*(\d+(?:[.,]\d+)*)\s*(mm|cm|m)?$/i.exec(text.trim());
  if (!m) return null;
  // Dots before groups of three digits separate thousands, as the app writes them ("1.200").
  const digits = !m[3] && /^\d{1,3}(\.\d{3})+$/.test(m[2]) ? m[2].replace(/\./g, "") : m[2].replace(",", ".");
  const v = Number(digits);
  if (!Number.isFinite(v)) return null;
  const mm = v * (m[3]?.toLowerCase() === "m" ? 1000 : m[3]?.toLowerCase() === "cm" ? 10 : 1);
  return (m[1] ? -1 : 1) * r1(mm);
}
