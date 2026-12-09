import { depthSize, faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, str, surfaceArea, upright } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Steepest and shallowest comfortable rise per step. */
const MAX_RISE = 200;
/** Rise at least half the going: shallower than that is a ramp, not a stair. */
const MIN_PITCH = 0.5;
/** Board thickness the tread frame is lowered by, so the finished tread is at the step height. */
const WOOD_BOARD = 40;
const PLATE = 4;
/** Checker plate sheet, mm. */
const SHEET: [number, number] = [1000, 2000];

/** Number of risers: as close to the wanted rise as possible, within comfortable limits. */
export function riserCount(rise: number, going: number, target: number): number {
  const fewest = Math.ceil(rise / MAX_RISE);
  const most = Math.max(fewest, Math.floor(rise / (MIN_PITCH * going)));
  return Math.min(most, Math.max(fewest, Math.round(rise / target)));
}

export const stairsGenerator: Generator = {
  key: "stairs",
  name: "Prave metalne stepenice",
  category: "Stepenice",
  description: "Jednokrake stepenice sa dva obraza i gazištima od lima ili ramom za drvena gazišta. Broj i visina stepenika se računaju sami.",
  fields: [
    {
      key: "rise",
      label: "Ukupna visina",
      type: "number",
      unit: "mm",
      min: 500,
      max: 5000,
      step: 5,
      default: 2700,
      help: "Od gotovog poda dole do gotovog poda gore.",
    },
    { key: "width", label: "Širina stepenica", type: "number", unit: "mm", min: 500, max: 1500, step: 10, default: 900 },
    {
      key: "going",
      label: "Dubina gazišta (korak)",
      type: "number",
      unit: "mm",
      min: 220,
      max: 300,
      step: 5,
      default: 270,
      help: "Horizontalni pomak od stepenika do stepenika. Udobno: 2 × visina stepenika + korak ≈ 630 mm.",
    },
    { key: "targetRise", label: "Željena visina stepenika", type: "number", unit: "mm", min: 150, max: 200, step: 1, default: 175 },
    { key: "stringerProfile", label: "Profil obraza", type: "profile", default: "PR-100x40x3" },
    {
      key: "tread",
      label: "Gazišta",
      type: "select",
      options: [
        { value: "wood", label: "Ram za drvena gazišta (daska 40 mm)" },
        { value: "plate", label: "Rebrasti lim 4/6 mm" },
      ],
      default: "wood",
    },
    { key: "treadProfile", label: "Profil nosača gazišta", type: "profile", default: "L-40x40x4" },
    paintField,
  ],
  generate(params, ctx) {
    const H = num(params, "rise");
    const W = num(params, "width");
    const g = num(params, "going");
    const wood = str(params, "tread") === "wood";
    const stringerCode = str(params, "stringerProfile");
    const treadCode = str(params, "treadProfile");
    const stringer = ctx.profile(stringerCode);
    const t = faceSize(stringer);
    const sd = depthSize(stringer);
    const a = faceSize(ctx.profile(treadCode));

    const n = riserCount(H, g, num(params, "targetRise"));
    const r = H / n;
    const treads = n - 1;
    const run = treads * g;
    const pitch = Math.atan(r / g);
    const board = wood ? WOOD_BOARD : PLATE;

    // z runs up the flight from the bottom step's nosing (z = 0); the top landing edge is at z = run.
    // Tread i (1..n-1) is at height i·r over z ∈ [(i-1)·g, i·g]; its frame top is `board` below that.
    const members: MemberDraft[] = [];
    // Stringer centreline passes through the middle of every tread's side bracket.
    const yAt = (z: number) => r * (z / g + 0.5) - board - a / 2;
    // Bottom: centre high enough that the lower edge just reaches the floor; top: at the landing edge.
    const zBottom = ((sd / 2 / Math.cos(pitch) + board + a / 2) / r - 0.5) * g;
    const zTop = run;
    for (const [x, side] of [
      [t / 2, "levi"],
      [W - t / 2, "desni"],
    ] as const) {
      members.push(upright(bar("Obrazi", `Obraz (${side})`, stringerCode, [x, yAt(zBottom), zBottom], [x, yAt(zTop), zTop])));
    }

    for (let i = 1; i <= treads; i++) {
      const y = i * r - board - a / 2;
      const z0 = (i - 1) * g;
      const z1 = z0 + g;
      const group = `Gazište ${i}`;
      members.push(
        bar(group, "Bočni nosač gazišta", treadCode, [t + a / 2, y, z0], [t + a / 2, y, z1]),
        bar(group, "Bočni nosač gazišta", treadCode, [W - t - a / 2, y, z0], [W - t - a / 2, y, z1]),
        bar(group, "Prednja prečka gazišta", treadCode, [t + a, y, z0 + a / 2], [W - t - a, y, z0 + a / 2]),
      );
      if (wood) members.push(bar(group, "Zadnja prečka gazišta", treadCode, [t + a, y, z1 - a / 2], [W - t - a, y, z1 - a / 2]));
    }

    const blondel = 2 * r + g;
    const notes = [
      `${n} stepenika visine ${fmtMm(r)} (${treads} gazišta + gornji pod), korak ${fmtMm(g)}, dužina u osnovi ${fmtMm(run)}.`,
      `Nagib ${((pitch * 180) / Math.PI).toFixed(1)}°, 2 × visina + korak = ${fmtMm(blondel)}${blondel < 600 || blondel > 660 ? " – van udobnog raspona 600–660 mm" : ""}.`,
      "Obraze dole seći vodoravno (na pod), gore uspravno (uz ploču), po meri na licu mesta.",
    ];

    const items: GeneratedItem[] = [
      { catalogCode: "ANKER_PLOCA", quantity: 2 },
      { catalogCode: "ANKER_M10", quantity: 8 },
      { catalogCode: "CEP_PROFIL", quantity: 4 },
    ];
    const clearW = W - 2 * t;
    if (wood) {
      notes.push(`Drvena gazišta (nisu u ceni): ${treads} kom ${fmtMm(clearW)} × ${fmtMm(g + 30)} × 40 mm, sa prepustom 30 mm napred.`);
    } else {
      const [sw, sh] = SHEET;
      const perSheet = Math.max(Math.floor(sw / g) * Math.floor(sh / clearW), Math.floor(sh / g) * Math.floor(sw / clearW));
      items.push({ catalogCode: "LIM_REBRASTI_4", quantity: perSheet > 0 ? Math.ceil(treads / perSheet) : treads });
      notes.push(`Rebrasti lim: ${treads} gazišta ${fmtMm(clearW)} × ${fmtMm(g)}${perSheet > 0 ? `, ${perSheet} iz jedne table` : ""}.`);
    }

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + (wood ? 0 : (2 * treads * clearW * g) / 1e6);
      items.push(...paintItems(paintArea));
    }

    // Laying out the stringers, setting every tread level, and fitting on site.
    const extra = 3 + (wood ? 0 : treads * 0.2) + paintArea / 8;
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
