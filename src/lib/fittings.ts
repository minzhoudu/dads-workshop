import { holeAxis } from "./holes";
import { sectionFrame } from "./joints";
import type { CatalogItemLite, Fitting, ItemDraft, MemberDraft, ProfileLite, Vec3 } from "./types";

/**
 * Hardware on the bars: hinges, latches, locks, handles, wheels, feet, caps, base plates. A fitting
 * is an item of the price list fixed to a bar (`Fitting`, kept in the bar like its holes). Its kind,
 * and so the rough shape drawn for it, comes from the item's code and name; sizes in the name
 * ("Ø100", "155/70 R13", "120×120×8") are used where they are given.
 */

export type FittingKind = "hinge" | "latch" | "lock" | "handle" | "wheel" | "carriage" | "foot" | "cap" | "endplate" | "box";

/** Kinds fixed to the end of a bar (screwed into it, or covering it) rather than to one of its sides. */
/** Added to the name of a generated item that counts the hardware drawn on the bars. */
export const FITTING_SUFFIX = " (okov na crtežu)";

export const END_KINDS: FittingKind[] = ["foot", "cap", "endplate"];

export const KIND_WORDS: Record<FittingKind, string> = {
  hinge: "šarka",
  latch: "reza",
  lock: "brava",
  handle: "kvaka",
  wheel: "točak",
  carriage: "kolica",
  foot: "nožica",
  cap: "kapa / čep",
  endplate: "ankerska ploča",
  box: "okov",
};

type ItemLike = Pick<CatalogItemLite, "code" | "name">;

/** What a catalog item is, as hardware on a bar. */
export function fittingKind(item: ItemLike): FittingKind {
  const s = `${item.code} ${item.name}`.toLowerCase();
  if (/šark|sark/.test(s)) return "hinge";
  if (/kvak/.test(s)) return "handle";
  if (/brav/.test(s)) return "lock";
  if (/\breza\b|reza_|zasun|zatvara/.test(s)) return "latch";
  if (/kolica/.test(s)) return "carriage";
  if (/točak|tocak|točkić|tockic|točkovi/.test(s)) return "wheel";
  if (/nožic|nozic|nogic|stopic/.test(s)) return "foot";
  if (/ankersk|anker_ploc/.test(s)) return "endplate";
  if (/\bkapa\b|kapa_|čep|\bcep\b|cep_/.test(s)) return "cap";
  return "box";
}

/** Whether an item can be placed on a bar: counted pieces (kom, set, par), not sheets, paint or metres. */
export function isPlaceable(c: CatalogItemLite): boolean {
  return ["kom", "set", "par"].includes(c.unit) && !["Farba", "Lim", "Ploče", "Krov"].includes(c.category);
}

/** A wheel's outer diameter and width from its name: "Ø100", or a tyre "155/70 R13"; else 100 × 40. */
function wheelSize(name: string): { d: number; w: number } {
  const tyre = /(\d{3})\s*\/\s*(\d{2})\s*R\s*(\d{2})/i.exec(name);
  if (tyre) {
    const w = Number(tyre[1]);
    return { d: Math.round(Number(tyre[3]) * 25.4 + (2 * w * Number(tyre[2])) / 100), w };
  }
  const d = /Ø\s*(\d+)/.exec(name);
  return { d: d ? Number(d[1]) : 100, w: 40 };
}

/** One solid of a fitting's shape: a box, or a cylinder along its second axis; the axes carry the sizes. */
export interface FittingSolid {
  shape: "box" | "cyl";
  centre: Vec3;
  axes: [Vec3, Vec3, Vec3];
}

interface Part {
  shape: "box" | "cyl";
  /** Size along the frame's three directions (for a cylinder: the one on `axis` is its length, the others its diameter). */
  size: [number, number, number];
  /** Centre in the frame. */
  at: [number, number, number];
  /** A cylinder's axis: 0, 1 or 2 of the frame. */
  axis?: 0 | 1 | 2;
}

/**
 * The shape in the fitting's own frame. For a fitting on a side: along the bar, across the face, and
 * out of the face (0 at the face). For one at an end: out of the end, and the section's two axes.
 */
function shapeOf(kind: FittingKind, item: ItemLike | undefined, section: { big: number; small: number }): Part[] {
  const name = item?.name ?? "";
  switch (kind) {
    case "hinge": {
      const d = (/Ø\s*(\d+)/.exec(name) ? Number(/Ø\s*(\d+)/.exec(name)![1]) : 20) + 6;
      return [
        { shape: "cyl", size: [110, d, d], at: [0, 0, d / 2], axis: 0 },
        { shape: "box", size: [80, d * 0.9, 4], at: [0, -d * 0.55, 2] },
      ];
    }
    case "latch":
      return [
        { shape: "box", size: [120, 32, 14], at: [0, 0, 7] },
        { shape: "cyl", size: [160, 12, 12], at: [30, 0, 20], axis: 0 },
      ];
    case "lock":
      return [
        { shape: "box", size: [150, 70, 26], at: [0, 0, 13] },
        { shape: "cyl", size: [18, 18, 4], at: [-30, 0, 28], axis: 2 },
      ];
    case "handle":
      return [
        { shape: "box", size: [140, 40, 8], at: [0, 0, 4] },
        { shape: "cyl", size: [14, 14, 40], at: [35, 0, 28], axis: 2 },
        { shape: "box", size: [18, 120, 16], at: [35, 50, 56] },
      ];
    case "wheel": {
      const { d, w } = wheelSize(name);
      return [{ shape: "cyl", size: [d, w, d], at: [0, 0, d / 2 + 3], axis: 1 }];
    }
    case "carriage":
      return [
        { shape: "box", size: [220, 110, 70], at: [0, 0, 35] },
        { shape: "box", size: [160, 140, 12], at: [0, 0, 76] },
      ];
    case "foot":
      return [
        { shape: "cyl", size: [30, 8, 8], at: [15, 0, 0], axis: 0 },
        { shape: "cyl", size: [8, 40, 40], at: [34, 0, 0], axis: 0 },
      ];
    case "cap":
      return [{ shape: "box", size: [4, section.big + 3, section.small + 3], at: [2, 0, 0] }];
    case "endplate": {
      const m = /(\d+)\s*[×x]\s*(\d+)\s*[×x]\s*(\d+)/.exec(name);
      const [a, b, t] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [120, 120, 8];
      return [{ shape: "box", size: [t, Math.max(a, b), Math.min(a, b)], at: [t / 2, 0, 0] }];
    }
    default:
      return [{ shape: "box", size: [60, 40, 30], at: [0, 0, 15] }];
  }
}

const add3 = (p: Vec3, ...vs: [Vec3, number][]): Vec3 => vs.reduce<Vec3>((q, [v, k]) => [q[0] + v[0] * k, q[1] + v[1] * k, q[2] + v[2] * k], [...p] as Vec3);
const scale = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];

/** The fitting's place on its bar, after clamping: where along the bar, and for end kinds which end. */
export function fittingAt(f: Fitting, length: number, kind: FittingKind): number {
  if (END_KINDS.includes(kind)) return f.at <= length / 2 ? 0 : length;
  return Math.min(Math.max(f.at, 0), length);
}

/** The solids drawn for a fitting on bar `m`, in model coordinates. */
export function fittingSolids(m: MemberDraft, fit: Fitting, profile: ProfileLite | undefined, item: ItemLike | undefined): FittingSolid[] {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return [];
  const big = profile ? Math.max(profile.widthMm, profile.heightMm) : 40;
  const small = profile ? Math.min(profile.widthMm, profile.heightMm) : 40;
  const kind = fittingKind(item ?? { code: fit.code, name: "" });
  const parts = shapeOf(kind, item, { big, small });
  let origin: Vec3;
  let frame: [Vec3, Vec3, Vec3];
  if (END_KINDS.includes(kind)) {
    const atB = fittingAt(fit, f.length, kind) > 0;
    origin = atB ? m.b : m.a;
    frame = [atB ? f.dir : scale(f.dir, -1), f.ex, f.ey];
  } else {
    const n = holeAxis(f, fit);
    const across = fit.axis === "x" ? f.ey : f.ex;
    const reach = fit.axis === "x" ? big / 2 : small / 2;
    origin = add3(m.a, [f.dir, fittingAt(fit, f.length, kind)], [across, fit.off ?? 0], [n, reach]);
    frame = [f.dir, across, n];
  }
  return parts.map((p) => {
    const centre = add3(origin, [frame[0], p.at[0]], [frame[1], p.at[1]], [frame[2], p.at[2]]);
    const dirs = frame.map((v, k) => scale(v, p.size[k])) as [Vec3, Vec3, Vec3];
    if (p.shape === "box") return { shape: "box", centre, axes: dirs };
    // A cylinder runs along its second axis (as three.js draws one): put the length there.
    const ax = p.axis ?? 0;
    const others = [0, 1, 2].filter((k) => k !== ax);
    return { shape: "cyl", centre, axes: [dirs[others[0]], dirs[ax], dirs[others[1]]] };
  });
}

/** The eight corners of a solid's box (a cylinder's bounding box). */
export function solidCorners(s: FittingSolid): Vec3[] {
  const out: Vec3[] = [];
  for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) out.push(add3(s.centre, [s.axes[0], i], [s.axes[1], j], [s.axes[2], k]));
  return out;
}

/** The fittings on a piece shifted the way `length` changes it, when its end A moves (`fromA`) or end B. */
export function fittingsOnLength(fittings: Fitting[] | undefined, oldLength: number, newLength: number, anchorB: boolean): Fitting[] | undefined {
  if (!fittings || !anchorB) return fittings;
  return fittings.map((x) => ({ ...x, at: Math.round((x.at + newLength - oldLength) * 10) / 10 }));
}

/** How many fittings of each catalog code the pieces carry. */
export function fittingCounts(members: MemberDraft[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of members) for (const x of m.fittings ?? []) out.set(x.code, (out.get(x.code) ?? 0) + 1);
  return out;
}

/** The fittings on the drawing as price list lines, generated (recomputed, never saved as manual items). */
export function fittingItems(members: MemberDraft[], catalog: CatalogItemLite[]): ItemDraft[] {
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  return [...fittingCounts(members)].flatMap(([code, quantity]) => {
    const c = byCode.get(code);
    if (!c) return [];
    return [{ catalogCode: c.code, name: `${c.name}${FITTING_SUFFIX}`, quantity, unit: c.unit, unitPrice: c.unitPrice, generated: true }];
  });
}

/** "2 × Šarka …, 1 × Brava …": the fittings of a piece, for lists. */
export function fittingsNote(fittings: Fitting[] | undefined, catalog: Map<string, CatalogItemLite>): string {
  if (!fittings?.length) return "";
  const counts = new Map<string, number>();
  for (const x of fittings) counts.set(x.code, (counts.get(x.code) ?? 0) + 1);
  return [...counts].map(([code, n]) => `${n} × ${catalog.get(code)?.name ?? code}`).join(", ");
}
