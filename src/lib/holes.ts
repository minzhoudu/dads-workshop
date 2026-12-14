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
  return (["y", "x"] as const).flatMap((axis) =>
    ([1, -1] as const).map((side) => ({ axis, side, word: directionWord(holeAxis(f, { axis, side })) })),
  );
}

/** A hole at the same place seen from the other end of the bar: what a piece turned end for end has. */
function fromOtherEnd(hole: Hole, length: number): Hole {
  return { ...hole, at: length - hole.at };
}

const holeKey = (h: Hole) => `${Math.round(h.at)}:${h.d}:${h.axis}${h.side}:${Math.round(h.off ?? 0)}:${h.through ? 1 : 0}`;

/**
 * The holes of a piece as a key for grouping identical pieces in the cut list: the same holes read
 * from either end, so a piece turned end for end still matches. Empty for a piece without holes.
 */
export function holesSignature(holes: Hole[] | undefined, length: number): string {
  if (!holes?.length) return "";
  const one = holes.map(holeKey).sort().join(",");
  const other = holes.map((h) => holeKey(fromOtherEnd(h, length))).sort().join(",");
  return one < other ? one : other;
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

/** The cut list's note for a piece's holes: "2 × Ø9 (60 · 210 mm), prolazne". */
export function holesNote(holes: Hole[] | undefined, length: number): string {
  if (!holes?.length) return "";
  // Holes through the piece and holes in one wall are told apart even at the same diameter.
  const groups = new Map<string, Hole[]>();
  for (const h of holes) {
    const key = `${h.d}|${!!h.through}`;
    groups.set(key, [...(groups.get(key) ?? []), h]);
  }
  return [...groups.values()]
    .sort(([a], [b]) => a.d - b.d || Number(!!a.through) - Number(!!b.through))
    .map((hs) => {
      const d = hs[0].d;
      // Measured from the end nearer the first hole, as one would mark them.
      const near = Math.min(...hs.map((h) => h.at)) <= length - Math.max(...hs.map((h) => h.at));
      const at = [...new Set(hs.map((h) => Math.round(near ? h.at : length - h.at)))].sort((x, y) => x - y);
      const through = hs[0].through ? ", prolazne" : "";
      return `${hs.length} × Ø${d} (${at.join(" · ")} mm)${through}`;
    })
    .join("; ");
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

/** Where end `end` of piece `m` points, seen from its other end: "gore", "levo"... */
export function endWord(m: MemberDraft, end: "a" | "b"): string {
  const [p, q] = end === "a" ? [m.a, m.b] : [m.b, m.a];
  const d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(d[i]) > Math.abs(d[best]) ? i : best), 0);
  const words = [["levo", "desno"], ["dole", "gore"], ["pozadi", "spreda"]][k];
  return words[d[k] >= 0 ? 1 : 0];
}
