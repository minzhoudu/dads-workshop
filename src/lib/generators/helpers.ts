import { memberLength } from "../geometry";
import { describeCorner, endsTo, leanOn, makeButt, makeMiters, sectionFrame } from "../joints";
import type { MemberDraft, Params, ProfileLite, Vec3 } from "../types";
import type { GeneratedItem, GeneratorContext, ParamField } from "./types";

/**
 * The bar with its section turned, if need be, so the larger side stands as upright as it can: a
 * trailer's rails and drawbar, a stair stringer. Generators that place such a bar by its larger side
 * in height use this, so the 3D view and the joints agree with them.
 */
export function upright(m: MemberDraft): MemberDraft {
  const f = sectionFrame(m.a, m.b);
  if (!f) return m;
  return Math.abs(f.ey[1]) > Math.abs(f.ex[1]) + 1e-9 ? { ...m, turned: true } : m;
}

export function bar(
  group: string,
  label: string,
  profileCode: string,
  a: Vec3,
  b: Vec3,
): MemberDraft {
  return { group, label, profileCode, a, b };
}

export function num(params: Params, key: string): number {
  const v = Number(params[key]);
  if (!Number.isFinite(v)) throw new Error(`Parametar "${key}" nije broj`);
  return v;
}

export function str(params: Params, key: string): string {
  return String(params[key]);
}

export function bool(params: Params, key: string): boolean {
  return params[key] === true || params[key] === "true";
}

/**
 * Spreads bars of width `barW` evenly across a clear opening so no gap exceeds `maxGap`.
 * Returns bar center offsets measured from the start of the opening.
 */
export function spread(clear: number, barW: number, maxGap: number) {
  if (clear <= maxGap) return { count: 0, gap: clear, centers: [] as number[] };
  const count = Math.max(0, Math.ceil((clear - maxGap) / (barW + maxGap)));
  const gap = (clear - count * barW) / (count + 1);
  const centers = Array.from({ length: count }, (_, i) => gap * (i + 1) + barW * i + barW / 2);
  return { count, gap, centers };
}

/** Evenly spaced post centers from `start` to `end` with spacing no larger than `maxSpan`. */
export function posts(start: number, end: number, maxSpan: number): number[] {
  const spans = Math.max(1, Math.ceil((end - start) / maxSpan));
  return Array.from({ length: spans + 1 }, (_, i) => start + ((end - start) * i) / spans);
}

/**
 * Rough fabrication time: setup, 30 min per distinct cut (measuring, jig) and
 * ~9 min per piece (cut, deburr, fit, weld both ends), since identical pieces are cut in batches.
 */
export function estimateLabor(members: MemberDraft[], extraHours = 0): number {
  const distinct = new Set(members.map((m) => `${m.profileCode}|${memberLength(m)}`)).size;
  const hours = 1 + distinct * 0.5 + members.length * 0.15 + extraHours;
  return Math.round(hours * 2) / 2;
}

/** Surface area of all members in m² (outer perimeter × length). */
export function surfaceArea(members: MemberDraft[], ctx: GeneratorContext): number {
  return members.reduce((sum, m) => {
    const p = ctx.profile(m.profileCode);
    const perimeter = perimeterMm(p);
    return sum + (memberLength(m) / 1000) * (perimeter / 1000);
  }, 0);
}

function perimeterMm(p: ProfileLite): number {
  switch (p.kind) {
    case "round_tube":
    case "round_bar":
      return Math.PI * p.widthMm;
    case "angle":
      return 2 * (p.widthMm + p.heightMm);
    case "flat_bar":
      return 2 * (p.widthMm + p.thicknessMm);
    default:
      return 2 * (p.widthMm + p.heightMm);
  }
}

/** Primer (1 coat, ~10 m²/L) and topcoat (2 coats, ~5 m²/L) in 0.75 L cans. */
export function paintItems(areaM2: number): GeneratedItem[] {
  if (areaM2 <= 0) return [];
  const primerCans = Math.ceil(areaM2 / 10 / 0.75);
  const paintCans = Math.ceil(areaM2 / 5 / 0.75);
  return [
    { catalogCode: "PRIMER_075", quantity: primerCans },
    { catalogCode: "FARBA_075", quantity: paintCans },
    { catalogCode: "RAZREDJIVAC_1L", quantity: Math.ceil((primerCans + paintCans) / 4) },
  ];
}

export const paintField: ParamField = {
  key: "paint",
  label: "Farbanje (osnovna + završna boja)",
  type: "boolean",
  default: true,
};

export const cornerField: ParamField = {
  key: "corners",
  label: "Uglovi rama",
  type: "select",
  options: [
    { value: "butt", label: "Sučeono (ravan rez)" },
    { value: "miter", label: "Gerung (45°)" },
  ],
  default: "butt",
  help: "Gerung: oba dela se seku pod uglom i sastaju po dijagonali – lepši izgled, ali preciznije sečenje.",
};

export const wantsMiter = (params: Params) => str(params, "corners") === "miter";

/** Extra time per mitered corner: setting the saw, a tighter fit and grinding the visible seam. */
export const MITER_HOURS = 0.15;

/**
 * Turns the given corners into miters. Each pair is two pieces built as a butt joint (one running
 * through, one stopping at its side); both then end at the crossing point of their centrelines.
 * A pair that cannot be mitered (it is a T, or not in one plane) is left as it was.
 */
/**
 * Puts every joint the way it is welded: an end that stops in the side of a piece running past
 * (a brace against a post, a baluster under a sloping rail) is brought to that side and, at a slant,
 * cut to lie flat against it; the stopping piece of a butt corner at a slant gets the same, while
 * the piece it rests on is left as it is. Mitered ends and other corners stay.
 * Every generator's pieces go through this, so a template never shows a square end sunk into a tube.
 */
/** Leans the pieces at `indices` on the bars under them (`leanOn`): purlins lying flat on sloping rafters. */
export function leanPieces(members: MemberDraft[], indices: number[], ctx: GeneratorContext): MemberDraft[] {
  const byCode = new Map<string, ProfileLite>();
  for (const m of members) if (!byCode.has(m.profileCode)) byCode.set(m.profileCode, ctx.profile(m.profileCode));
  return leanOn(members, indices, byCode).members;
}

export function settleJoints(members: MemberDraft[], ctx: GeneratorContext): MemberDraft[] {
  const byCode = new Map<string, ProfileLite>();
  for (const m of members) if (!byCode.has(m.profileCode)) byCode.set(m.profileCode, ctx.profile(m.profileCode));
  let next = endsTo(
    members,
    members.map((_, i) => i),
    "face",
    byCode,
  ).members;
  for (let i = 0; i < next.length; i++) {
    for (let j = i + 1; j < next.length; j++) {
      const c = describeCorner(next, i, j, byCode);
      if ("error" in c || c.kind !== "butt" || c.tee !== null || c.through === null || Math.abs(c.angle - 90) < 1) continue;
      // Only the stopping piece changes; the one it rests on keeps its length and place.
      const r = makeButt(next, i, j, c.through, byCode);
      const o = c.through === i ? j : i;
      if (!("error" in r)) next = next.map((m, k) => (k === o ? r[o] : m));
    }
  }
  return next;
}

export function miterCorners(members: MemberDraft[], pairs: [number, number][], ctx: GeneratorContext): MemberDraft[] {
  const byCode = new Map<string, ProfileLite>();
  for (const m of members) if (!byCode.has(m.profileCode)) byCode.set(m.profileCode, ctx.profile(m.profileCode));
  const out = makeMiters(members, pairs, byCode, true);
  return "error" in out ? members : out;
}

export function defaultsOf(fields: ParamField[]): Params {
  return Object.fromEntries(fields.map((f) => [f.key, f.default]));
}

export function fmtMm(v: number): string {
  return `${Math.round(v)} mm`;
}
