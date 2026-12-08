import { depthSize, faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import {
  bar,
  bool,
  estimateLabor,
  fmtMm,
  num,
  paintField,
  paintItems,
  posts,
  spread,
  str,
  surfaceArea,
} from "./helpers";
import type { GeneratedItem, Generator } from "./types";

export const fenceGenerator: Generator = {
  key: "fence",
  name: "Ograda (dvorišna)",
  category: "Ograde",
  description: "Ograda sa stubovima, prečkama i vertikalnim šipkama ili horizontalnim letvama.",
  fields: [
    { key: "length", label: "Ukupna dužina ograde", type: "number", unit: "mm", min: 1000, max: 100000, step: 100, default: 10000 },
    { key: "height", label: "Visina iznad zemlje", type: "number", unit: "mm", min: 500, max: 2500, step: 10, default: 1200 },
    { key: "maxSpan", label: "Najveći razmak stubova", type: "number", unit: "mm", min: 1000, max: 3000, step: 50, default: 2000 },
    {
      key: "embed",
      label: "Deo stuba u betonu",
      type: "number",
      unit: "mm",
      min: 0,
      max: 1000,
      step: 50,
      default: 500,
      help: "0 ako se stub montira na ankersku ploču.",
    },
    { key: "postProfile", label: "Profil stuba", type: "profile", default: "KV-60x60x1.8" },
    {
      key: "infill",
      label: "Ispuna",
      type: "select",
      options: [
        { value: "vertical", label: "Vertikalne šipke na prečkama" },
        { value: "horizontal", label: "Horizontalne letve između stubova" },
      ],
      default: "vertical",
    },
    { key: "railProfile", label: "Profil prečki", type: "profile", default: "PR-40x20x1.8" },
    { key: "infillProfile", label: "Profil ispune", type: "profile", default: "KV-20x20x1.8" },
    { key: "maxGap", label: "Najveći razmak ispune", type: "number", unit: "mm", min: 10, max: 300, step: 5, default: 100 },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const H = num(params, "height");
    const embed = num(params, "embed");
    const postCode = str(params, "postProfile");
    const railCode = str(params, "railProfile");
    const infillCode = str(params, "infillProfile");
    const infill = str(params, "infill");
    const maxGap = num(params, "maxGap");
    const p = faceSize(ctx.profile(postCode));
    const rDepth = depthSize(ctx.profile(railCode));
    const b = faceSize(ctx.profile(infillCode));
    const bDepth = depthSize(ctx.profile(infillCode));

    const centers = posts(p / 2, L - p / 2, num(params, "maxSpan"));
    const members: MemberDraft[] = [];
    const notes: string[] = [`Stubova: ${centers.length}, razmak osa ${fmtMm(centers[1] - centers[0])}.`];

    centers.forEach((x, i) => {
      members.push(bar("Stubovi", `Stub ${i + 1}`, postCode, [x, -embed, 0], [x, H, 0]));
    });

    const railYs = [150, H - 150];
    for (let i = 0; i < centers.length - 1; i++) {
      const x0 = centers[i] + p / 2;
      const x1 = centers[i + 1] - p / 2;
      const panel = `Polje ${i + 1}`;
      if (infill === "vertical") {
        for (const y of railYs) {
          members.push(bar(`${panel} – prečke`, y < H / 2 ? "Donja prečka" : "Gornja prečka", railCode, [x0, y, 0], [x1, y, 0]));
        }
        const s = spread(x1 - x0, b, maxGap);
        const z = rDepth / 2 + bDepth / 2;
        for (const c of s.centers) {
          members.push(bar(`${panel} – ispuna`, "Vertikalna šipka", infillCode, [x0 + c, 50, z], [x0 + c, H - 50, z]));
        }
        if (i === 0) notes.push(`Šipke: ${s.count} kom po polju, svetli razmak ${fmtMm(s.gap)}.`);
      } else {
        const s = spread(H - 100, b, maxGap);
        for (const c of s.centers) {
          const y = 50 + c;
          members.push(bar(`${panel} – ispuna`, "Horizontalna letva", infillCode, [x0, y, 0], [x1, y, 0]));
        }
        if (i === 0) notes.push(`Letve: ${s.count} kom po polju, svetli razmak ${fmtMm(s.gap)}.`);
      }
    }

    const items: GeneratedItem[] = [{ catalogCode: p >= 60 ? "KAPA_STUB_60" : "CEP_PROFIL", quantity: centers.length }];
    if (embed === 0) {
      items.push({ catalogCode: "ANKER_PLOCA", quantity: centers.length });
      items.push({ catalogCode: "ANKER_M10", quantity: centers.length * 4 });
    }
    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    return { members, items, laborHours: estimateLabor(members, paintArea / 8), notes };
  },
};
