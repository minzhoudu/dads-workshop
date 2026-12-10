import { depthSize, faceSize } from "../geometry";
import { drillingHours } from "../holes";
import type { Hole, MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, str, surfaceArea, upright } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Steepest and shallowest comfortable rise per step. */
const MAX_RISE = 200;
/** Rise at least half the going: shallower than that is a ramp, not a stair. */
const MIN_PITCH = 0.5;
/** Board thickness the tread frame is lowered by, so the finished tread is at the step height. */
const WOOD_BOARD = 40;
const PLATE = 4;
/** Screw holes for a wooden tread: diameter, and distance from each end of a side bracket, mm. */
const SCREW_HOLE = 7;
const SCREW_FROM_END = 50;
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
    const tread = ctx.profile(treadCode);
    const a = faceSize(tread);
    // An angle bracket is a ledge: the upright leg against the stringer, the other leg at the bottom
    // for the tread to rest on. `ledge` is how high that resting face is over the bracket's underside,
    // `inset` how far the upright leg stands out from the stringer. A tube bracket carries on its top.
    const isAngle = tread.kind === "angle";
    const ledge = isAngle ? Math.min(tread.thicknessMm, a / 2) : a;
    const inset = isAngle ? tread.thicknessMm : 0;

    const n = riserCount(H, g, num(params, "targetRise"));
    const r = H / n;
    const treads = n - 1;
    const run = treads * g;
    const pitch = Math.atan(r / g);
    // From a step's top down to the brackets' resting face: a wooden board lies on them, a plate on
    // two cross bars that lie on them. Then on to the brackets' centre.
    const rest = wood ? WOOD_BOARD : PLATE + a;
    const drop = rest + ledge - a / 2;

    // z runs up the flight from the bottom step's nosing (z = 0); the top landing edge is at z = run.
    // Tread i (1..n-1) is at height i·r over z ∈ [(i-1)·g, i·g].
    const members: MemberDraft[] = [];
    // Stringer centreline passes through the middle of every tread's side bracket.
    const yAt = (z: number) => r * (z / g + 0.5) - drop;
    // Bottom: centre high enough that the lower edge just reaches the floor; top: at the landing edge.
    const zBottom = ((sd / 2 / Math.cos(pitch) + drop) / r - 0.5) * g;
    const zTop = run;
    for (const [x, side] of [
      [t / 2, "levi"],
      [W - t / 2, "desni"],
    ] as const) {
      members.push(upright(bar("Obrazi", `Obraz (${side})`, stringerCode, [x, yAt(zBottom), zBottom], [x, yAt(zTop), zTop])));
    }

    // An angle's legs are on the −ex and −ey sides of its section (`sectionFrame`). A bar running up the
    // flight (+z) has them toward −x and down: the left bracket as it is; the right one runs back down
    // and is turned half round, so its upright leg is against the right stringer. The cross bars have
    // one leg on top for the plate and the other outward, at the nosing in front and behind at the back.
    const holes: Hole[] = [SCREW_FROM_END, g - SCREW_FROM_END].map((at) => ({ at, d: SCREW_HOLE, axis: "y", side: -1, ...(inset && { off: inset / 2 }) }));
    for (let i = 1; i <= treads; i++) {
      const y = i * r - drop;
      const z0 = (i - 1) * g;
      const z1 = z0 + g;
      const group = `Gazište ${i}`;
      // A wooden tread is screwed on from below, through two holes in each bracket's bottom leg.
      const screwed = (m: MemberDraft): MemberDraft => (wood ? { ...m, holes } : m);
      members.push(
        screwed(bar(group, "Bočni nosač gazišta", treadCode, [t + a / 2, y, z0], [t + a / 2, y, z1])),
        screwed({ ...bar(group, "Bočni nosač gazišta", treadCode, [W - t - a / 2, y, z1], [W - t - a / 2, y, z0]), roll: 180 }),
      );
      if (!wood) {
        // The plate's cross bars lie on the brackets' bottom legs, between their upright legs.
        const yc = i * r - PLATE - a / 2;
        members.push(
          bar(group, "Prednja prečka gazišta", treadCode, [t + inset, yc, z0 + a / 2], [W - t - inset, yc, z0 + a / 2]),
          { ...bar(group, "Zadnja prečka gazišta", treadCode, [W - t - inset, yc, z1 - a / 2], [t + inset, yc, z1 - a / 2]), roll: 180 },
        );
      }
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
      notes.push(
        `Drvena gazišta (nisu u ceni): ${treads} kom ${fmtMm(clearW - 2 * inset)} × ${fmtMm(g + 30)} × 40 mm, sa prepustom 30 mm napred. Leže na bočnim nosačima.`,
      );
      notes.push(`Gazište se šrafi odozdo kroz rupe Ø${SCREW_HOLE} u bočnim nosačima (${4 * treads} šrafova za drvo 6 × 30 mm).`);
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
    const extra = 3 + (wood ? 0 : treads * 0.2) + paintArea / 8 + drillingHours(members, ctx.profile);
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
