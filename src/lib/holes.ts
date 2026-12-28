import { tr } from "@/lib/i18n";
import { measure, roundLength, toUnit } from "./format";
import { distance } from "./geometry";
import { sectionFrame, type SectionFrame } from "./joints";
import type { Hole, MemberDraft, ProfileLite, Vec3 } from "./types";

/**
 * Holes drilled in a bar. A hole is placed by its distance from end A along the centreline and by
 * the side of the section it is drilled from: one of the section's own axes (`sectionFrame`'s ex,
 * where the larger side lies, or ey) and a sign. It goes through the first wall it meets, or through
 * every wall on its line (`through`), as a drill bit through both sides of a tube.
 */

type Section = Pick<ProfileLite, "kind" | "widthMm" | "heightMm" | "thicknessMm">;
type Pt = [number, number];

/** Default diameter offered for a new hole, mm (an M8 bolt's clearance hole). */
export const DEFAULT_HOLE_D = 9;

/**
 * The section's outline as closed polygons in its own plane (larger side along x), as the 3D view
 * draws it (`profileShape`): the outer edge, and the inner edge of a tube. Material is inside an odd
 * number of them.
 */
export function sectionContours(p: Section): Pt[][] {
  const big = Math.max(p.widthMm, p.heightMm, 1);
  const small = Math.max(Math.min(p.widthMm, p.heightMm), 1);
  const w = big / 2;
  const h = small / 2;
  const t = Math.min(Math.max(p.thicknessMm, 0.5), small / 2 - 0.25);
  const rect = (hw: number, hh: number): Pt[] => [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  const circle = (r: number): Pt[] => Array.from({ length: 48 }, (_, i) => [r * Math.cos((i * Math.PI) / 24), r * Math.sin((i * Math.PI) / 24)]);
  switch (p.kind) {
    case "square_tube":
    case "rect_tube":
      return t > 0 && t < h ? [rect(w, h), rect(w - t, h - t)] : [rect(w, h)];
    case "round_tube":
      return t < w ? [circle(w), circle(w - t)] : [circle(w)];
    case "round_bar":
      return [circle(w)];
    case "angle":
      return [
        [
          [-w, -h],
          [w, -h],
          [w, -h + t],
          [-w + t, -h + t],
          [-w + t, h],
          [-w, h],
        ],
      ];
    case "u_channel":
      return [
        [
          [-w, -h],
          [w, -h],
          [w, h],
          [w - t, h],
          [w - t, -h + t],
          [-w + t, -h + t],
          [-w + t, h],
          [-w, h],
        ],
      ];
    default:
      return [rect(w, h)];
  }
}

/**
 * Where the drill's line passes through material: spans [from, to] along the hole's axis, in the
 * section's coordinates, ordered from the side it is drilled from. Only the first span unless the
 * hole goes `through`. Empty when the line misses the section (an offset past its edge).
 */
export function holeSpans(p: Section, hole: Hole): [number, number][] {
  const along = hole.axis === "x" ? 0 : 1;
  const across = 1 - along;
  const off = hole.off ?? 0;
  const hits: number[] = [];
  for (const poly of sectionContours(p)) {
    for (let i = 0; i < poly.length; i++) {
      const q = poly[i];
      const r = poly[(i + 1) % poly.length];
      // Half-open, so a line through a corner is counted once.
      if (q[across] <= off === r[across] <= off) continue;
      const k = (off - q[across]) / (r[across] - q[across]);
      hits.push(q[along] + k * (r[along] - q[along]));
    }
  }
  hits.sort((x, y) => x - y);
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > 0.01) spans.push([hits[i], hits[i + 1]]);
  if (hole.side > 0) spans.reverse();
  return hole.through ? spans : spans.slice(0, 1);
}

/** How many walls a through hole on this line would cross: 2 for a tube, 1 for a flat bar or a leg. */
export function wallsOnLine(p: Section, hole: Hole): number {
  return holeSpans(p, { ...hole, through: true }).length;
}

/** The section axis a hole runs along, in the model: the frame's ex or ey, signed toward the side it is drilled from. */
export function holeAxis(f: SectionFrame, hole: Pick<Hole, "axis" | "side">): Vec3 {
  const v = hole.axis === "x" ? f.ex : f.ey;
  return [v[0] * hole.side, v[1] * hole.side, v[2] * hole.side];
}

/** The point on the hole's axis at the section's centre plane: `at` along the bar, `off` across. */
export function holeCentre(m: MemberDraft, f: SectionFrame, hole: Hole): Vec3 {
  const o = hole.axis === "x" ? f.ey : f.ex;
  const off = hole.off ?? 0;
  return [0, 1, 2].map((k) => m.a[k] + f.dir[k] * hole.at + o[k] * off) as Vec3;
}

const WORDS: [string, string][] = [
  ["desno", "levo"],
  ["gore", "dole"],
  ["spreda", "pozadi"],
];

/** The side a direction points to, in words: "gore", "levo", "spreda"... by its largest component. */
export function directionWord(v: Vec3): string {
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(v[i]) > Math.abs(v[best]) ? i : best), 0);
  return WORDS[k][v[k] >= 0 ? 0 : 1];
}

/** The four sides a piece can be drilled from, named by where they face in the model. */
export function drillSides(m: MemberDraft): { axis: Hole["axis"]; side: Hole["side"]; word: string }[] {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return [];
  return (["y", "x"] as const).flatMap((axis) => ([1, -1] as const).map((side) => ({ axis, side, word: directionWord(holeAxis(f, { axis, side })) })));
}

/** A way of turning a piece in the hand that leaves its bar looking the same: where a section point goes, and whether the ends swap. */
interface Turn {
  to: (q: Pt) => Pt;
  swap: boolean;
}

/**
 * The turns that leave a bar of this section as it was. A turn about the bar's axis keeps its ends; one
 * that swaps them flips the section over as well, so a U or an angle fits its own place only with its
 * ends swapped, and an angle with unequal legs not at all.
 */
function turnsOf(p: Section): Turn[] {
  const same = Math.abs(p.widthMm - p.heightMm) < 0.01;
  const self: Turn = { to: (q) => q, swap: false };
  if (p.kind === "u_channel") return [self, { to: ([x, y]) => [-x, y], swap: true }];
  if (p.kind === "angle") return same ? [self, { to: ([x, y]) => [y, x], swap: true }] : [self];
  const turns: Turn[] = [self, { to: ([x, y]) => [-x, -y], swap: false }, { to: ([x, y]) => [-x, y], swap: true }, { to: ([x, y]) => [x, -y], swap: true }];
  if (!same && p.kind !== "round_tube" && p.kind !== "round_bar") return turns;
  return [
    ...turns,
    { to: ([x, y]) => [-y, x], swap: false },
    { to: ([x, y]) => [y, -x], swap: false },
    { to: ([x, y]) => [y, x], swap: true },
    { to: ([x, y]) => [-y, -x], swap: true },
  ];
}

/** Rounded so that the noise of computing never puts two equal values on two sides of a half. */
const steady = (v: number, step: number) => Math.round((Math.round(v * 100) / 100 + 1e-4) / step) * step;
const fixed = (v: number, step: number) => (steady(v, step) || 0).toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0);

/** How far each cut end reaches out per mm of the section's x and y (`EndCut.k` in the section's axes). */
export interface EndSlopes {
  a: Pt;
  b: Pt;
}

/**
 * The holes of a piece as a key for grouping identical pieces in the cut list: the metal taken out of
 * its walls, and the slant of its ends next to it, read the same however the piece is turned in the
 * hand. `mirror` is the key of its mirror image: a piece with the other piece's `mirror` key is its
 * left (or right) twin, which no turning makes the same. Both empty for a piece without holes.
 */
export function holesSignature(holes: Hole[], p: Section, length: number, ends: EndSlopes): { key: string; mirror: string } {
  const walls = holes.flatMap((h) =>
    holeSpans(p, h).map((span) => ({
      at: h.at,
      d: h.d,
      ends: span.map((s): Pt => (h.axis === "x" ? [s, h.off ?? 0] : [h.off ?? 0, s])),
    })),
  );
  if (!walls.length) return { key: "", mirror: "" };
  const read = ({ to, swap }: Turn) => {
    const point = (q: Pt) =>
      to(q)
        .map((v) => fixed(v, 0.1))
        .join(",");
    const slope = (q: Pt) =>
      to(q)
        .map((v) => fixed(v, 0.01))
        .join(",");
    const list = walls.map((w) => `${fixed(swap ? length - w.at : w.at, 1)}:${w.d}:${w.ends.map(point).sort().join("/")}`);
    return `${(swap ? [ends.b, ends.a] : [ends.a, ends.b]).map(slope).join("/")};${list.sort().join(" ")}`;
  };
  const first = (turns: Turn[]) => turns.map(read).sort()[0];
  const turns = turnsOf(p);
  // Any bar is its own mirror image end for end, so swapping the ends alone mirrors what is drilled in it.
  return { key: first(turns), mirror: first(turns.map((t) => ({ ...t, swap: !t.swap }))) };
}

/** Minutes to drill one wall, by diameter: above 10 mm a pilot hole first, then the full bit. */
function minutesPerWall(d: number): number {
  return d > 10 ? 2.5 : 1.5;
}

/** Rough hours to mark and drill every hole of the pieces: half a minute to mark each, then each wall. */
export function drillingHours(members: MemberDraft[], profileOf: (code: string) => ProfileLite | undefined): number {
  let minutes = 0;
  for (const m of members) {
    const p = profileOf(m.profileCode);
    if (!p || !m.holes) continue;
    for (const h of m.holes) minutes += 0.5 + Math.max(1, holeSpans(p, h).length) * minutesPerWall(h.d);
  }
  return minutes / 60;
}

/** Count of holes in the pieces. */
export function holeCount(members: MemberDraft[]): number {
  return members.reduce((s, m) => s + (m.holes?.length ?? 0), 0);
}

/** Holes that lie on the piece: within its length (a hole past an end after a piece was shortened is dropped). */
export function holesOn(m: MemberDraft, length: number): Hole[] {
  return (m.holes ?? []).filter((h) => h.at >= 0 && h.at <= length);
}

/**
 * The cut list's note for a piece's holes: "2 × Ø9 (60 · 210 mm), prolazne". All measures are from one
 * end, the one nearer its first hole; holes on another side of the piece, or off its middle, say so.
 */
export function holesNote(holes: Hole[], p: Section, length: number): string {
  if (!holes.length) return "";
  const near = Math.min(...holes.map((h) => h.at)) <= length - Math.max(...holes.map((h) => h.at));
  // Where the drill meets one wall only, or goes through them all, it does not matter from which side.
  const sideOf = (h: Hole) => (h.through || wallsOnLine(p, h) < 2 ? 0 : h.side);
  const faces = new Map<string, number>();
  const faceOf = (h: Hole) => `${h.axis}${sideOf(h)}`;
  for (const h of holes) faces.set(faceOf(h), (faces.get(faceOf(h)) ?? 0) + 1);
  const [main] = [...faces].sort(([, a], [, b]) => b - a)[0];
  const sides = [...faces.keys()].filter((f) => f[0] !== main[0]);
  const place = (face: string): string => {
    if (face === main) return "";
    if (face[0] === main[0]) return face.slice(1) === "0" || main.slice(1) === "0" ? "" : tr(", sa naspramne strane");
    if (p.kind === "angle") return tr(", na drugom kraku");
    return sides.indexOf(face) === 0 ? tr(", sa bočne strane") : tr(", sa druge bočne strane");
  };

  const groups = new Map<string, Hole[]>();
  for (const h of holes) {
    const key = `${h.d}|${!!h.through}|${faceOf(h)}|${h.off ?? 0}`;
    groups.set(key, [...(groups.get(key) ?? []), h]);
  }
  const order = [main, ...[...faces.keys()].filter((f) => f !== main)];
  const notes = [...groups.values()]
    .sort(([a], [b]) => order.indexOf(faceOf(a)) - order.indexOf(faceOf(b)) || a.d - b.d || Number(!!a.through) - Number(!!b.through))
    .map((hs) => {
      const [h] = hs;
      const at = [...new Set(hs.map((x) => roundLength(near ? x.at : length - x.at)))].sort((x, y) => x - y);
      const off = Math.abs(h.off ?? 0) > 0.05 ? tr(", {0} mm od sredine", measure(Math.abs(h.off!))) : "";
      return tr(
        "{0} × Ø{1} ({2} mm){3}{4}{5}",
        hs.length,
        measure(h.d),
        at.map((v) => toUnit(v)).join(" · "),
        h.through ? tr(", prolazne") : "",
        off,
        place(faceOf(h)),
      );
    });
  return notes.join("; ") + (notes.length > 1 ? tr("; sve mere od istog kraja") : "");
}

/**
 * The pieces with what is on them kept on them: holes past an end of a bar made shorter are dropped
 * (`dropped` of them), hardware past it stops at the end. The same list when there is nothing to do.
 */
export function tidyBars(members: MemberDraft[]): { members: MemberDraft[]; dropped: number } {
  let dropped = 0;
  let changed = false;
  const next = members.map((m) => {
    if (!m.holes?.length && !m.fittings?.length) return m;
    const length = distance(m.a, m.b);
    const on = (at: number) => at >= -0.05 && at <= length + 0.05;
    const inside = (at: number) => Math.min(Math.max(at, 0), Math.round(length * 10) / 10);
    const fits = (x: { at: number }) => x.at >= 0 && x.at <= length;
    if ((m.holes ?? []).every(fits) && (m.fittings ?? []).every(fits)) return m;
    changed = true;
    const holes = m.holes?.filter((h) => on(h.at)).map((h) => ({ ...h, at: inside(h.at) }));
    dropped += (m.holes?.length ?? 0) - (holes?.length ?? 0);
    return { ...m, ...(holes && { holes }), ...(m.fittings && { fittings: m.fittings.map((x) => ({ ...x, at: inside(x.at) })) }) };
  });
  return { members: changed ? next : members, dropped };
}

/** The sides of a piece in the order they are offered: top and bottom first. */
export const SIDE_ORDER = ["gore", "dole", "spreda", "pozadi", "levo", "desno"];

/** The side of piece `m` that faces `word` ("gore", "levo"...), if it has one. */
export function sideFacing(m: MemberDraft, word: string) {
  return drillSides(m).find((s) => s.word === word) ?? null;
}

/** Places along a bar from end A: `count` of them from `first`, `step` apart, or spread with equal margins at both ends. */
export function rowPositions(length: number, count: number, first: number, step: number, even: boolean): number[] {
  if (count <= 1) return [even ? length / 2 : first];
  const gap = even ? (length - 2 * first) / (count - 1) : step;
  return Array.from({ length: count }, (_, k) => Math.round((first + k * gap) * 10) / 10);
}

/** Where end `end` of piece `m` points, seen from its other end: "gore", "levo"... in the current language. */
export function endWord(m: MemberDraft, end: "a" | "b"): string {
  const [p, q] = end === "a" ? [m.a, m.b] : [m.b, m.a];
  const d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(d[i]) > Math.abs(d[best]) ? i : best), 0);
  const words = [
    ["levo", "desno"],
    ["dole", "gore"],
    ["pozadi", "spreda"],
  ][k];
  return tr(words[d[k] >= 0 ? 1 : 0]);
}
