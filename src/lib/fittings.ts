import { tr } from "@/lib/i18n";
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

/** Added to the name of a generated item that counts the hardware drawn on the bars. */
export const fittingSuffix = () => ` ${tr("(okov na crtežu)")}`;

/** Kinds fixed to the end of a bar (screwed into it, or covering it) rather than to one of its sides. */
export const END_KINDS: FittingKind[] = ["foot", "cap", "endplate"];

export const KIND_WORDS: Record<FittingKind, string> = {
  get hinge() {
    return tr("šarka");
  },
  get latch() {
    return tr("reza");
  },
  get lock() {
    return tr("brava");
  },
  get handle() {
    return tr("kvaka");
  },
  get wheel() {
    return tr("točak");
  },
  get carriage() {
    return tr("kolica");
  },
  get foot() {
    return tr("nožica");
  },
  get cap() {
    return tr("kapa / čep");
  },
  get endplate() {
    return tr("ankerska ploča");
  },
  get box() {
    return tr("okov");
  },
};

type ItemLike = Pick<CatalogItemLite, "code" | "name">;

/** What a catalog item is, as hardware on a bar. */
export function fittingKind(item: ItemLike): FittingKind {
  const s = `${item.code} ${item.name}`.toLowerCase();
  if (/šark|sark|\bhinge/.test(s)) return "hinge";
  if (/kvak|\bhandle/.test(s)) return "handle";
  if (/brav|\block\b/.test(s)) return "lock";
  if (/\breza\b|reza_|zasun|zatvara|\blatch|\bbolt\b/.test(s)) return "latch";
  if (/kolica|\bcarriage/.test(s)) return "carriage";
  if (/točak|tocak|točkić|tockic|točkovi|\bwheels?\b|\brollers?\b|\bcaster/.test(s)) return "wheel";
  if (/nožic|nozic|nogic|stopic|\bfoot\b|\bfeet\b/.test(s)) return "foot";
  if (/ankersk|anker_ploc|\bbase plate/.test(s)) return "endplate";
  if (/\bkapa\b|kapa_|čep|\bcep\b|cep_|\bcap\b/.test(s)) return "cap";
  return "box";
}

/** Whether an item can be placed on a bar: counted pieces (kom, set, par), not sheets, paint or metres. */
export function isPlaceable(c: CatalogItemLite): boolean {
  return ["kom", "set", "par"].includes(c.unit) && !["Farba", "Lim", "Ploče", "Krov"].includes(c.category); // i18n-ignore: stored names
}

/** A wheel's outer diameter and width from its name: "Ø100", or a tyre "155/70 R13"; else 100 × 40. */
function wheelSize(name: string): { d: number; w: number; tyre: boolean } {
  const tyre = /(\d{3})\s*\/\s*(\d{2})\s*R\s*(\d{2})/i.exec(name);
  if (tyre) {
    const w = Number(tyre[1]);
    return { d: Math.round(Number(tyre[3]) * 25.4 + (2 * w * Number(tyre[2])) / 100), w, tyre: true };
  }
  const d = /Ø\s*(\d+)/.exec(name);
  return { d: d ? Number(d[1]) : 100, w: 40, tyre: false };
}

/** The simple solids hardware is built from. */
export type SolidShape = "box" | "cyl" | "cone" | "pyramid" | "sphere" | "torus";

/** What a solid is made of, for its colour: bare or galvanised steel, black paint or plastic, rubber, brass, or a hole. */
export type Finish = "steel" | "zinc" | "black" | "rubber" | "brass" | "hole";

/**
 * One solid of a fitting's shape. The axes carry its sizes; a round solid (cylinder, cone, pyramid,
 * ring) runs along the second one, as three.js draws a cylinder, a cone and a pyramid narrowing
 * toward its + end.
 */
export interface FittingSolid {
  shape: SolidShape;
  centre: Vec3;
  axes: [Vec3, Vec3, Vec3];
  finish: Finish;
  /** A small bit (a screw head, a keyhole) left out of the 2D drawing. */
  detail?: boolean;
}

type V3 = [number, number, number];

interface Part {
  shape: SolidShape;
  /** Size along the frame's three directions (for a round solid: the one on `axis` is its length, the others its width). */
  size: V3;
  /** Centre in the frame. */
  at: V3;
  /** A round solid's axis: 0, 1 or 2 of the frame. */
  axis?: 0 | 1 | 2;
  /** A cone or pyramid narrowing toward the − end of its axis. */
  flip?: boolean;
  finish: Finish;
  detail?: boolean;
}

const box = (size: V3, at: V3, finish: Finish, detail = false): Part => ({ shape: "box", size, at, finish, detail });

/** A round solid along frame axis `axis`, `len` long and `d` wide (`d2` the other way, for an oblong one). */
function round(
  shape: Exclude<SolidShape, "box">,
  axis: 0 | 1 | 2,
  len: number,
  d: number,
  at: V3,
  finish: Finish,
  o: { d2?: number; flip?: boolean; detail?: boolean } = {},
): Part {
  const others = [0, 1, 2].filter((k) => k !== axis);
  const size: V3 = [0, 0, 0];
  size[axis] = len;
  size[others[0]] = d;
  size[others[1]] = o.d2 ?? d;
  return { shape, size, at, axis, finish, flip: o.flip, detail: o.detail ?? false };
}

/** A weld-on gate hinge: two barrel halves turning on a brass washer, a dome on top and a grease nipple. */
function hingeShape(name: string): Part[] {
  const d = (/Ø\s*(\d+)/.exec(name) ? Number(/Ø\s*(\d+)/.exec(name)![1]) : 20) + 6;
  const L = Math.max(80, Math.round(d * 4.2));
  const h = (L - 4) / 2;
  const z = d / 2;
  return [
    round("cyl", 0, h, d, [-(2 + h / 2), 0, z], "steel"),
    round("cyl", 0, h, d, [2 + h / 2, 0, z], "steel"),
    round("cyl", 0, 4, d * 0.94, [0, 0, z], "brass"),
    round("sphere", 0, d * 0.6, d, [L / 2, 0, z], "steel"),
    round("cyl", 0, 6, d * 0.6, [-L / 2 - 2, 0, z], "steel", { detail: true }),
    round("cyl", 2, 6, 6, [L / 4, 0, d + 2], "brass", { detail: true }),
  ];
}

/** A surface gate lock: a galvanised case with screws, a brass key cylinder and a black lever handle. */
function lockShape(): Part[] {
  const t = 28;
  const screws = [-62, 62].flatMap((x) => [-22, 22].map((y) => round("cyl", 2, 2, 7, [x, y, t + 1], "steel", { detail: true })));
  return [
    box([150, 60, t], [0, 0, t / 2], "zinc"),
    box([150, 8, t + 6], [0, 34, (t + 6) / 2], "zinc"),
    round("cyl", 2, 4, 24, [-38, 0, t + 2], "brass"),
    box([3, 10, 1], [-38, 0, t + 4.2], "hole", true),
    round("cyl", 2, 4, 34, [30, 0, t + 2], "black"),
    round("cyl", 2, 26, 16, [30, 0, t + 4 + 13], "black"),
    box([16, 110, 14], [30, 48, t + 4 + 26 - 7], "black"),
    round("sphere", 1, 18, 18, [30, 104, t + 4 + 26 - 7], "black", { d2: 16 }),
    ...screws,
  ];
}

/** A lever handle on a long rosette plate with a keyhole. */
function handleShape(): Part[] {
  const t = 6;
  return [
    box([190, 42, t], [0, 0, t / 2], "black"),
    round("cyl", 2, 34, 18, [45, 0, t + 17], "black"),
    box([16, 128, 16], [45, 56, t + 34 - 8], "black"),
    round("sphere", 1, 20, 22, [45, 118, t + 34 - 8], "black", { d2: 18 }),
    round("cyl", 2, 3, 20, [-50, 0, t + 1.5], "zinc"),
    box([12, 5, 1], [-50, 0, t + 3.2], "hole", true),
  ];
}

/** A barrel bolt: base plate, two straps, the bolt with its knob, and an eye for a padlock. */
function latchShape(name: string): Part[] {
  const floor = /podn/i.test(name);
  const bolt = floor ? 300 : 170;
  const z = 3 + 7;
  return [
    box([130, 42, 3], [0, 0, 1.5], "zinc"),
    box([18, 28, 16], [-38, 0, 8], "zinc"),
    box([18, 28, 16], [30, 0, 8], "zinc"),
    // A floor bolt reaches down, toward end A (the bottom of a standing bar); a door bolt the other way.
    round("cyl", 0, bolt, 13, [floor ? 60 - bolt / 2 : bolt / 2 - 60, 0, z], "steel"),
    round("cyl", 2, 24, 9, [-5, 0, z + 12], "steel"),
    round("sphere", 2, 14, 14, [-5, 0, z + 25], "black"),
    ...(floor ? [] : [round("torus", 0, 5, 24, [-12, -24, 14], "zinc")]),
  ];
}

/** A grooved gate wheel in its bracket, or a car tyre on a rim. */
function wheelShape(name: string): Part[] {
  const { d, w, tyre } = wheelSize(name);
  const z = d / 2 + 3;
  if (tyre)
    return [
      round("torus", 1, w, d, [0, 0, z], "rubber"),
      round("cyl", 1, w * 0.8, d * 0.64, [0, 0, z], "zinc"),
      round("cyl", 1, w * 0.95, d * 0.2, [0, 0, z], "steel"),
    ];
  const side = Math.max(5, Math.round(d * 0.06));
  const reach = z + d * 0.12;
  return [
    round("cyl", 1, w * 0.3, d, [0, -w * 0.35, z], "steel"),
    round("cyl", 1, w * 0.3, d, [0, w * 0.35, z], "steel"),
    round("cyl", 1, w * 0.42, d * 0.78, [0, 0, z], "steel"),
    round("cyl", 1, w + 6, d * 0.32, [0, 0, z], "zinc"),
    round("cyl", 1, w + 2 * side + 24, Math.max(10, d * 0.12), [0, 0, z], "zinc", { detail: true }),
    box([d * 0.55, side, reach], [0, -(w / 2 + 4 + side / 2), reach / 2], "steel"),
    box([d * 0.55, side, reach], [0, w / 2 + 4 + side / 2, reach / 2], "steel"),
    box([d * 0.7, w + 8 + 2 * side + 12, 6], [0, 0, 3], "steel"),
  ];
}

/** A roller carriage for a cantilever gate: rollers in a galvanised housing on a base plate. */
function carriageShape(): Part[] {
  const rollers = [-75, -25, 25, 75].flatMap((x) => [
    round("cyl", 1, 30, 50, [x, 0, 26], "black"),
    round("cyl", 1, 94, 10, [x, 0, 26], "zinc", { detail: true }),
  ]);
  const bolts = [-80, 80].flatMap((x) => [-62, 62].map((y) => round("cyl", 2, 12, 16, [x, y, 86], "zinc", { detail: true })));
  return [
    ...rollers,
    box([220, 6, 70], [0, -44, 35], "zinc"),
    box([220, 6, 70], [0, 44, 35], "zinc"),
    box([220, 94, 8], [0, 0, 66], "zinc"),
    box([200, 150, 10], [0, 0, 75], "steel"),
    ...bolts,
  ];
}

/**
 * The shape in the fitting's own frame. For a fitting on a side: along the bar, across the face, and
 * out of the face (0 at the face). For one at an end: out of the end, and the section's two axes.
 */
function shapeOf(kind: FittingKind, item: ItemLike | undefined, section: { big: number; small: number }): Part[] {
  const name = item?.name ?? "";
  const { big, small } = section;
  switch (kind) {
    case "hinge":
      return hingeShape(name);
    case "latch":
      return latchShape(name);
    case "lock":
      return lockShape();
    case "handle":
      return handleShape();
    case "wheel":
      return wheelShape(name);
    case "carriage":
      return carriageShape();
    case "foot":
      // A threaded insert in the tube, the screw with its nut, a ball joint and a pad with rubber under it.
      return [
        box([3, big + 1, small + 1], [1.5, 0, 0], "black"),
        round("cyl", 0, 6, 14, [6, 0, 0], "zinc"),
        round("cyl", 0, 26, 8, [16, 0, 0], "zinc"),
        round("sphere", 0, 12, 12, [29, 0, 0], "zinc"),
        round("cone", 0, 8, 40, [37, 0, 0], "steel", { flip: true }),
        round("cyl", 0, 4, 42, [43, 0, 0], "rubber"),
      ];
    case "cap":
      if (/čep|\bcep\b|cep_|\bcap\b/i.test(`${item?.code ?? ""} ${name}`))
        // A plastic plug: a thin black cap with a softened top.
        return [box([3, big + 1.5, small + 1.5], [1.5, 0, 0], "black"), box([2, big - 4, small - 4], [4, 0, 0], "black")];
      // A post cap: a skirt over the post, a pyramid and a ball on top.
      return [
        box([15, big + 4, small + 4], [-4.5, 0, 0], "zinc"),
        round("pyramid", 0, 24, big + 10, [3 + 12, 0, 0], "zinc", { d2: small + 10 }),
        round("sphere", 0, 14, 14, [28, 0, 0], "zinc"),
      ];
    case "endplate": {
      const m = /(\d+)\s*[×x]\s*(\d+)\s*[×x]\s*(\d+)/.exec(name);
      const [a, b, t] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [120, 120, 8];
      const [A, B] = [Math.max(a, b), Math.min(a, b)];
      const n = /(\d+)\s*rup/.exec(name) ? Number(/(\d+)\s*rup/.exec(name)![1]) : 4;
      const holes = n >= 4 ? [-1, 1].flatMap((i) => [-1, 1].map((j) => [i * (A / 2 - 20), j * (B / 2 - 20)] as const)) : [];
      return [box([t, A, B], [t / 2, 0, 0], "steel"), ...holes.map(([y, z]) => round("cyl", 0, t + 1, 14, [t / 2, y, z], "hole"))];
    }
    default:
      return [box([60, 40, 30], [0, 0, 15], "zinc")];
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
  if (fit.turn) {
    // Turned on its face: the two directions in it turn about the third (the face's normal, or the bar's axis at an end).
    const [p, q] = END_KINDS.includes(kind) ? [1, 2] : [0, 1];
    const c = Math.round(Math.cos((fit.turn * Math.PI) / 180));
    const s = Math.round(Math.sin((fit.turn * Math.PI) / 180));
    const u = frame[p];
    const v = frame[q];
    frame[p] = add3([0, 0, 0], [u, c], [v, s]);
    frame[q] = add3([0, 0, 0], [u, -s], [v, c]);
  }
  return parts.map((p): FittingSolid => {
    const centre = add3(origin, [frame[0], p.at[0]], [frame[1], p.at[1]], [frame[2], p.at[2]]);
    const dirs = frame.map((v, k) => scale(v, p.size[k])) as [Vec3, Vec3, Vec3];
    const look = p.detail ? { finish: p.finish, detail: true } : { finish: p.finish };
    if (p.shape === "box") return { shape: "box", centre, axes: dirs, ...look };
    // A round solid runs along its second axis (as three.js draws a cylinder): put the length there.
    // Flipped, it is turned end for end (two axes reversed, so it is not mirrored).
    const ax = p.axis ?? 0;
    const others = [0, 1, 2].filter((k) => k !== ax);
    const k = p.flip ? -1 : 1;
    return { shape: p.shape, centre, axes: [scale(dirs[others[0]], k), scale(dirs[ax], k), dirs[others[1]]], ...look };
  });
}

/** The eight corners of a solid's box (a cylinder's bounding box). */
export function solidCorners(s: FittingSolid): Vec3[] {
  const out: Vec3[] = [];
  for (const i of [-0.5, 0.5])
    for (const j of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) out.push(add3(s.centre, [s.axes[0], i], [s.axes[1], j], [s.axes[2], k]));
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
    return [{ catalogCode: c.code, name: `${c.name}${fittingSuffix()}`, quantity, unit: c.unit, unitPrice: c.unitPrice, generated: true }];
  });
}
