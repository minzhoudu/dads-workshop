import { depthSize, faceSize } from "../geometry";
import type { MemberDraft, Params } from "../types";
import { gateGenerator } from "./gate";
import { bar, bool, defaultsOf, estimateLabor, fmtMm, num, paintItems, str, surfaceArea } from "./helpers";
import { slidingGateGenerator } from "./sliding-gate";
import type { GeneratedItem, Generator, ParamField } from "./types";

/** Gap between the pedestrian gate and each of its posts (hinges on one side, lock on the other). */
const SIDE_GAP = 15;

const slidingFields = slidingGateGenerator.fields.filter((f) => f.key !== "posts");
const field = (key: string): ParamField => {
  const f = slidingFields.find((x) => x.key === key);
  if (!f) throw new Error(key);
  return f;
};

/**
 * A sliding gate and a pedestrian gate beside it, one style: the sliding gate's catcher post is also
 * the pedestrian gate's hinge post, and a third post closes the line.
 */
export const gateSetGenerator: Generator = {
  key: "gate_set",
  name: "Klizna + pešačka kapija (set)",
  category: "Kapije",
  description: "Klizna kapija i pešačka kapija u istoj liniji, sa istim ramom i ispunom, na tri stuba.",
  fields: [
    { ...field("width"), label: "Širina otvora klizne kapije" },
    field("height"),
    { key: "pedestrianWidth", label: "Širina pešačke kapije (otvor)", type: "number", unit: "mm", min: 700, max: 1500, step: 10, default: 1000 },
    ...slidingFields.filter((f) => f.key !== "width" && f.key !== "height"),
  ],
  generate(params, ctx) {
    const H = num(params, "height");
    const pedW = num(params, "pedestrianWidth");
    const paint = bool(params, "paint");
    const postCode = str(params, "postProfile");
    const post = ctx.profile(postCode);
    const pf = faceSize(post);
    const frame = ctx.profile(str(params, "frameProfile"));

    // Both gates without paint; paint is counted once for everything at the end.
    const slideParams: Params = { ...defaultsOf(slidingGateGenerator.fields), ...params, posts: true, paint: false };
    const slide = slidingGateGenerator.generate(slideParams, ctx);
    const walkParams: Params = {
      ...defaultsOf(gateGenerator.fields),
      width: pedW - 2 * SIDE_GAP,
      height: H,
      leaves: "1",
      frameProfile: params.frameProfile,
      infill: params.infill,
      infillProfile: params.infillProfile,
      maxGap: params.maxGap,
      middleRail: params.middleRail,
      corners: params.corners,
      paint: false,
    };
    const walk = gateGenerator.generate(walkParams, ctx);

    // The sliding gate's catcher post: its right face starts the pedestrian opening.
    const catcher = slide.members.find((m) => m.label === "Stub sa prihvatnikom");
    if (!catcher) throw new Error("Klizna kapija bez stuba");
    const z = catcher.a[2];
    const x0 = catcher.a[0] + pf / 2;
    const shift = (m: MemberDraft): MemberDraft => ({
      ...m,
      group: `Pešačka kapija – ${m.group.replace(/^Krilo – /, "")}`,
      a: [m.a[0] + x0 + SIDE_GAP, m.a[1], m.a[2] + z],
      b: [m.b[0] + x0 + SIDE_GAP, m.b[1], m.b[2] + z],
    });
    const slideMembers = slide.members.map((m) =>
      m.group === "Stubovi" ? m : { ...m, group: `Klizna kapija – ${m.group}` },
    );
    const members: MemberDraft[] = [
      ...slideMembers,
      ...walk.members.map(shift),
      bar("Stubovi", "Stub pešačke kapije (brava)", postCode, [x0 + pedW + pf / 2, 0, z], [x0 + pedW + pf / 2, H + 100, z]),
    ];

    // Hardware of both gates, the same codes added up; plus the third post's anchors.
    const qty = new Map<string, number>();
    for (const it of [...slide.items, ...walk.items, { catalogCode: "ANKER_PLOCA", quantity: 1 }, { catalogCode: "ANKER_M10", quantity: 4 }]) {
      // The pedestrian gate hangs between posts and needs no floor stop.
      if (it.catalogCode === "GRANICNIK" && walk.items.includes(it)) continue;
      qty.set(it.catalogCode, (qty.get(it.catalogCode) ?? 0) + it.quantity);
    }
    qty.set(pf >= 60 ? "KAPA_STUB_60" : "CEP_PROFIL", (qty.get(pf >= 60 ? "KAPA_STUB_60" : "CEP_PROFIL") ?? 0) + 1);
    const items: GeneratedItem[] = [...qty].map(([catalogCode, quantity]) => ({ catalogCode, quantity: Math.round(quantity * 100) / 100 }));

    let paintArea = 0;
    if (paint) {
      const sheet = str(params, "infill") === "sheet";
      const slideLeaf = num(params, "width") + 100;
      paintArea = surfaceArea(members, ctx) + (sheet ? (2 * (slideLeaf + pedW) * H) / 1e6 : 0);
      items.push(...paintItems(paintArea));
    }

    const notes = [
      ...slide.notes,
      `Pešačka kapija: otvor ${fmtMm(pedW)} između stuba sa prihvatnikom i trećeg stuba, krilo ${fmtMm(pedW - 2 * SIDE_GAP)}.`,
      `Ukupna dužina linije sa stubovima ≈ ${fmtMm(x0 + pedW + pf)}; krilo pešačke je u ravni stubova (${fmtMm(depthSize(frame))} ram u ${fmtMm(depthSize(post))} stubu).`,
    ];
    // Both gates' own time, one setup less, plus the extra post and the paint.
    const laborHours = Math.round((slide.laborHours + walk.laborHours - 1 + 0.5 + paintArea / 8) * 2) / 2;
    return { members, items, laborHours: Math.max(laborHours, estimateLabor(members)), notes };
  },
};
