import { holeCentre, holeSpans, sectionContours } from "@/lib/holes";
import { sectionFrame, type MemberCut } from "@/lib/joints";
import { panelFaces, panelPoint, panelSize } from "@/lib/panels";
import { outlinePoints, type Pt } from "@/lib/plates";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import {
  barAt,
  alongBar,
  EDGE_PX,
  guideAt,
  hit,
  linesCross,
  nearRay,
  POINT_PX,
  pxFrom,
  through,
  type Candidate,
  type Eye,
  type Hit,
  type Ray,
  type SnapScene,
} from "./infer";
import { add, clamp, dot, len, linesMeet, mul, roundPoint, sub, unitVector } from "./vec";

/*
 * What the tape and the protractor catch on. Unlike the drawing tools, which work with centrelines,
 * these look for what a tape is held to in the workshop: corners, edges, holes and the middles of
 * sides, on the metal as it is cut. Built on the snapping in `infer`, and like it free of three.js.
 */

/** A point of the model worth measuring from. `corner` ones can be the corner of an angle too. */
interface MeasurePoint extends Candidate {
  corner: boolean;
  /** Pixels added to its distance from the pointer, so that what can be seen wins over what cannot. */
  bias: number;
}

/** A straight edge of a bar or a plate. */
interface Edge {
  a: Vec3;
  b: Vec3;
  label: string;
  /** How far in front of it something may be without hiding it, mm. */
  slack: number;
}

export interface MeasureScene {
  snaps: SnapScene;
  points: MeasurePoint[];
  edges: Edge[];
}

const mid = (a: Vec3, b: Vec3): Vec3 => mul(add(a, b), 0.5);
/** Shorter edges (a wall's thickness) get no middle of their own, mm. */
const MIN_MIDDLE = 8;
/** Corners of a plate's outline flatter than this are steps of a rounding, not corners. */
const ROUNDING = Math.cos((20 * Math.PI) / 180);

/** The points and edges of the bars and plates in `snaps`. */
export function measureScene(
  snaps: SnapScene,
  members: MemberDraft[],
  panels: PanelDraft[],
  byCode: Map<string, ProfileLite>,
  cuts: MemberCut[],
): MeasureScene {
  const points: MeasurePoint[] = [];
  const edges: Edge[] = [];
  const point = (p: Vec3, label: string, corner: boolean, slack = 3, bias = 0) => points.push({ p, label, corner, slack, bias });
  const edge = (a: Vec3, b: Vec3, label: string, slack = 3) => {
    edges.push({ a, b, label, slack });
    if (len(sub(b, a)) >= MIN_MIDDLE) point(mid(a, b), "sredina ivice", false, slack);
  };

  for (const s of snaps.bars) {
    const m = members[s.index];
    const prof = byCode.get(m.profileCode);
    const f = sectionFrame(m.a, m.b, m);
    if (!prof || !f) continue;
    const cut = cuts[s.index];
    const inside = 2 * (s.h[0] + s.h[1]);
    point(m.a, "sredina kraja", true, inside, 3);
    point(m.b, "sredina kraja", true, inside, 3);
    // An angle or a channel is open: its inner corners lie inside the box that stands for it.
    const open = prof.kind === "angle" || prof.kind === "u_channel";
    const slack = open ? inside : 3;
    if (s.round) point(s.c, "sredina šipke", false, inside, 3);
    else {
      const outline = sectionContours(prof)[0];
      const at = (end: "a" | "b", [x, y]: Pt): Vec3 => {
        const off = add(mul(f.ex, x), mul(f.ey, y));
        return add(add(m[end], off), mul(f.dir, cut ? (end === "a" ? -1 : 1) * dot(cut[end].k, off) : 0));
      };
      const ends = { a: outline.map((q) => at("a", q)), b: outline.map((q) => at("b", q)) };
      outline.forEach((_, i) => {
        const j = (i + 1) % outline.length;
        point(ends.a[i], "ugao", true, slack);
        point(ends.b[i], "ugao", true, slack);
        edge(ends.a[i], ends.b[i], "na ivici", slack);
        edge(ends.a[i], ends.a[j], "ivica kraja", slack);
        edge(ends.b[i], ends.b[j], "ivica kraja", slack);
        if (!open) point(mid(mid(ends.a[i], ends.b[i]), mid(ends.a[j], ends.b[j])), "sredina strane", false);
      });
    }
    for (const hole of m.holes ?? []) {
      const c = holeCentre(m, f, hole);
      const way = hole.axis === "x" ? f.ex : f.ey;
      // Of each wall the side away from the middle: where the hole shows on the outside.
      for (const [from, to] of holeSpans(prof, hole)) point(add(c, mul(way, Math.abs(from) > Math.abs(to) ? from : to)), `centar rupe Ø${hole.d}`, true, slack);
    }
  }

  for (const s of snaps.plates) {
    const p = panels[s.index];
    const { w, h } = panelSize(p);
    const outline = outlinePoints(p.cut, w, h);
    for (const z of panelFaces(p)) {
      const at = (q: Pt) => panelPoint(p, q, z);
      point(at([w / 2, h / 2]), "sredina ploče", false);
      for (const x of p.cut?.holes ?? []) point(at([x.x, x.y]), `centar rupe Ø${x.d}`, true);
      outline.forEach((q, i) => {
        const before = outline[(i + outline.length - 1) % outline.length];
        const next = outline[(i + 1) % outline.length];
        const u = [q[0] - before[0], q[1] - before[1]];
        const v = [next[0] - q[0], next[1] - q[1]];
        const [lu, lv] = [Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])];
        if (lu > 0.1 && lv > 0.1 && (u[0] * v[0] + u[1] * v[1]) / (lu * lv) < ROUNDING) point(at(q), "ugao ploče", true);
        edges.push({ a: at(q), b: at(next), label: "ivica ploče", slack: 3 });
        if (lv >= 40) point(at([(q[0] + next[0]) / 2, (q[1] + next[1]) / 2]), "sredina ivice", false);
      });
    }
  }
  for (const c of linesCross(snaps)) point(c.p, c.label, true, c.slack);
  return { snaps, points, edges };
}

/** A point of the model under the pointer. */
export interface MeasureSpot {
  p: Vec3;
  label: string;
}

const frontOf = (ray: Ray, s: SnapScene): Hit | null => {
  const bar = hit(ray, s.bars);
  const plate = hit(ray, s.plates);
  return bar && plate ? (bar.t <= plate.t ? bar : plate) : (bar ?? plate);
};

/** Whether `p` is behind what the pointer is on. A few pixels' worth is let through: a side seen almost edge-on is a sliver. */
/** Pixels a middle (of an edge, of a side) gives away to a corner or a hole near it. */
const SOFT = 4;
/** How near a middle the pointer has to be to take it rather than the edge under it, px. */
const SOFT_REACH = 6;

const hidden = (eye: Eye, ray: Ray, p: Vec3, slack: number, front: Hit | null) => !!front && dot(sub(p, ray.o), ray.d) - slack - 4 * eye.mmPerPx(p) > front.t;

/** The point nearest the pointer, and how far from it on screen. */
function nearest(eye: Eye, ray: Ray, x: number, y: number, list: MeasurePoint[], front: Hit | null): { c: MeasurePoint; px: number } | null {
  let best: { c: MeasurePoint; px: number } | null = null;
  let bestD = POINT_PX * (eye.reach ?? 1);
  for (const c of list) {
    const px = pxFrom(eye, c.p, x, y);
    // Corners and holes come before the middles near them.
    const d = px + c.bias + (c.corner ? 0 : SOFT);
    if (d >= bestD || hidden(eye, ray, c.p, c.slack, front)) continue;
    bestD = d;
    best = { c, px };
  }
  return best;
}

/** The edge the pointer is on, and the spot on it. */
function edgeAt(eye: Eye, ray: Ray, x: number, y: number, edges: Edge[], front: Hit | null): { edge: Edge; p: Vec3; dir: Vec3 } | null {
  let best: { edge: Edge; p: Vec3; dir: Vec3 } | null = null;
  let bestD = EDGE_PX * (eye.reach ?? 1);
  for (const edge of edges) {
    const l = len(sub(edge.b, edge.a));
    if (l < 0.5) continue;
    const dir = unitVector(sub(edge.b, edge.a));
    const t = nearRay(edge.a, dir, ray);
    if (t === null) continue;
    const p = add(edge.a, mul(dir, clamp(t, 0, l)));
    const px = pxFrom(eye, p, x, y);
    if (px >= bestD || hidden(eye, ray, p, edge.slack, front)) continue;
    bestD = px;
    best = { edge, p, dir };
  }
  return best;
}

/** Where the straight way from `from` onto the side of `front` meets it; null when it misses the piece. */
function squareTo(from: Vec3, front: Hit): Vec3 | null {
  const { s, n, p } = front;
  if (s.round && Math.abs(dot(n, s.e[2])) < 0.5) {
    const way = sub(add(s.c, mul(s.e[2], dot(sub(from, s.c), s.e[2]))), from);
    if (len(way) <= s.h[0]) return null;
    const x = through(from, unitVector(way), s);
    return x && add(from, mul(unitVector(way), x.in.t));
  }
  const foot = add(from, mul(n, dot(sub(p, from), n)));
  return s.e.every((e, k) => Math.abs(dot(sub(foot, s.c), e)) <= s.h[k] + 0.1) ? foot : null;
}

/**
 * What the tape catches on at the pointer. With the first end set at `from`, also the spot straight
 * across from it on the edge or the side pointed at, which is where a distance is usually taken.
 */
export function measureAt(eye: Eye, scene: MeasureScene, x: number, y: number, from: Vec3 | null = null): MeasureSpot | null {
  const ray = eye.ray(x, y);
  const front = frontOf(ray, scene.snaps);
  const reach = POINT_PX * (eye.reach ?? 1);
  const apart = (p: Vec3) => !from || len(sub(p, from)) > 0.05;
  const square = (p: Vec3 | null) => !!p && apart(p) && pxFrom(eye, p, x, y) < reach;
  const near = nearest(eye, ray, x, y, from ? scene.points.filter((c) => apart(c.p)) : scene.points, front);
  const on = edgeAt(eye, ray, x, y, scene.edges, front);
  // Near an edge a middle needs the pointer right on it; else the edge is taken, and the spot straight across.
  const point = near && (near.c.corner || !on || near.px <= SOFT_REACH * (eye.reach ?? 1)) ? near.c : null;
  if (point) return { p: point.p, label: point.label };
  if (on) {
    const t = from ? dot(sub(from, on.edge.a), on.dir) : -1;
    const foot = t >= 0 && t <= len(sub(on.edge.b, on.edge.a)) ? add(on.edge.a, mul(on.dir, t)) : null;
    return square(foot) ? { p: foot!, label: "upravno na ivicu" } : { p: on.p, label: on.edge.label };
  }
  const line = guideAt(eye, ray, x, y, scene.snaps);
  if (line) return { p: line.p, label: "na liniji" };
  if (!front) return null;
  const foot = from && squareTo(from, front);
  return square(foot) ? { p: foot!, label: "upravno na stranu" } : { p: front.p, label: front.s.kind === "bar" ? "na površini" : "na ploči" };
}

export interface Tape {
  to: Vec3;
  /** The point of the model it was taken from, when the direction is held: off to the side of `to`. */
  at: Vec3;
  label: string;
}

/** Where the tape from `from` goes; `lock` holds its direction and takes only the distance along it. */
export function measureTo(eye: Eye, scene: MeasureScene, x: number, y: number, from: Vec3, lock: Vec3 | null): Tape | null {
  const spot = measureAt(eye, scene, x, y, from);
  if (!lock) return spot && { to: spot.p, at: spot.p, label: spot.label };
  if (!spot) return null;
  return { to: add(from, mul(lock, dot(sub(spot.p, from), lock))), at: spot.p, label: `u ravni: ${spot.label}` };
}

// ---- angles ----

/** A straight line of the model: an edge, the axis of a bar or a construction line, and the spot pointed at. */
export interface LineSpot {
  a: Vec3;
  b: Vec3;
  p: Vec3;
  label: string;
}

/** How much of a construction line is shown as the arm of an angle, each way, mm. */
const GUIDE_ARM = 500;

/** The line under the pointer. */
export function lineAt(eye: Eye, scene: MeasureScene, x: number, y: number): LineSpot | null {
  const ray = eye.ray(x, y);
  const front = frontOf(ray, scene.snaps);
  const on = edgeAt(eye, ray, x, y, scene.edges, front);
  // The edges of a rounded corner are only steps of it.
  if (on && len(sub(on.edge.b, on.edge.a)) >= MIN_MIDDLE)
    return { a: on.edge.a, b: on.edge.b, p: on.p, label: on.edge.label === "na ivici" ? "ivica šipke" : on.edge.label };
  const line = guideAt(eye, ray, x, y, scene.snaps);
  if (line) return { a: add(line.p, mul(line.g.dir, -GUIDE_ARM)), b: add(line.p, mul(line.g.dir, GUIDE_ARM)), p: line.p, label: "pomoćna linija" };
  const bar = front?.s.kind === "plate" ? null : barAt(eye, ray, x, y, scene.snaps.bars, front);
  return bar && { a: bar.a, b: bar.b, p: alongBar(eye, ray, bar, front), label: "osa šipke" };
}

/** The point under the pointer an angle can have its corner at. */
export function cornerOfAngle(eye: Eye, scene: MeasureScene, x: number, y: number): MeasureSpot | null {
  const ray = eye.ray(x, y);
  const c = nearest(
    eye,
    ray,
    x,
    y,
    scene.points.filter((q) => q.corner),
    frontOf(ray, scene.snaps),
  )?.c;
  return c ? { p: c.p, label: c.label } : null;
}

/** An angle as it is drawn: its corner, the unit directions of its arms and the degrees between them. */
export interface AngleMark {
  c: Vec3;
  u: Vec3;
  v: Vec3;
  deg: number;
}

const degBetween = (u: Vec3, v: Vec3) => (Math.acos(clamp(dot(u, v), -1, 1)) * 180) / Math.PI;

/** The angle at `c` between the ways to `p` and `q`; null when one of them is at the corner itself. */
export function angleAt(c: Vec3, p: Vec3, q: Vec3): AngleMark | null {
  const [a, b] = [sub(p, c), sub(q, c)];
  if (len(a) < 0.5 || len(b) < 0.5) return null;
  const [u, v] = [unitVector(a), unitVector(b)];
  return { c, u, v, deg: degBetween(u, v) };
}

/**
 * The angle between two lines, on the side where they were clicked. Lines that pass each other (two
 * edges of different bars) are measured as if the second were moved to the first. Parallel: 0°.
 */
export function angleBetween(one: LineSpot, two: LineSpot): AngleMark {
  const d1 = unitVector(sub(one.b, one.a));
  const d2 = unitVector(sub(two.b, two.a));
  const x = linesMeet(one.p, d1, two.p, d2);
  if (!x) return { c: one.p, u: d1, v: dot(d1, d2) < 0 ? mul(d2, -1) : d2, deg: 0 };
  // Which way along each line: towards the spot clicked, or when that is the crossing itself, the longer part.
  const way = (l: LineSpot, d: Vec3, t: number): Vec3 => {
    const side = Math.abs(t) > 1 ? -t : dot(sub(mid(l.a, l.b), add(l.p, mul(d, t))), d);
    return side < 0 ? mul(d, -1) : d;
  };
  const u = way(one, d1, x.t1);
  const v = way(two, d2, x.t2);
  // Nearly parallel lines meet far outside the model: the angle is then shown at the spot clicked.
  const near = Math.abs(x.t1) < 2 * Math.max(len(sub(one.b, one.a)), len(sub(two.b, two.a)));
  return { c: near ? roundPoint(add(one.p, mul(d1, x.t1))) : one.p, u, v, deg: degBetween(u, v) };
}
