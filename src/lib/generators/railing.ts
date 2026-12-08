import { faceSize } from "../geometry";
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

export const railingGenerator: Generator = {
  key: "railing",
  name: "Ograda za terasu / stepenište",
  category: "Rukohvati",
  description:
    "Zaštitna ograda sa rukohvatom, donjom prečkom i vertikalnim stubićima. Sa usponom > 0 postaje kosa ograda za stepenište.",
  fields: [
    { key: "length", label: "Dužina (horizontalno)", type: "number", unit: "mm", min: 500, max: 30000, step: 10, default: 4000 },
    {
      key: "rise",
      label: "Uspon (visinska razlika krajeva)",
      type: "number",
      unit: "mm",
      min: 0,
      max: 5000,
      step: 10,
      default: 0,
      help: "0 za terasu; za stepenište unesite ukupnu visinu stepenica.",
    },
    {
      key: "height",
      label: "Visina ograde (do vrha rukohvata)",
      type: "number",
      unit: "mm",
      min: 600,
      max: 1500,
      step: 10,
      default: 1000,
      help: "Uobičajeno 900–1100 mm.",
    },
    { key: "maxSpan", label: "Najveći razmak stubova", type: "number", unit: "mm", min: 500, max: 2500, step: 50, default: 1200 },
    { key: "postProfile", label: "Profil stuba", type: "profile", default: "KV-40x40x2.8" },
    { key: "handrailProfile", label: "Profil rukohvata", type: "profile", default: "PR-40x20x1.8" },
    { key: "railProfile", label: "Profil donje prečke", type: "profile", default: "PR-40x20x1.8" },
    { key: "balusterProfile", label: "Profil stubića", type: "profile", default: "KV-15x15x1.5" },
    {
      key: "maxGap",
      label: "Najveći razmak stubića",
      type: "number",
      unit: "mm",
      min: 50,
      max: 200,
      step: 5,
      default: 110,
      help: "Zbog bezbednosti dece preporuka je do 110–120 mm.",
    },
    {
      key: "mount",
      label: "Montaža stubova",
      type: "select",
      options: [
        { value: "plate", label: "Ankerska ploča na pod" },
        { value: "side", label: "Bočno na čelo ploče" },
      ],
      default: "plate",
    },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const R = num(params, "rise");
    const H = num(params, "height");
    const postCode = str(params, "postProfile");
    const hrCode = str(params, "handrailProfile");
    const railCode = str(params, "railProfile");
    const balCode = str(params, "balusterProfile");
    const p = faceSize(ctx.profile(postCode));
    const h = faceSize(ctx.profile(hrCode));
    const r = faceSize(ctx.profile(railCode));
    const bw = faceSize(ctx.profile(balCode));
    const floor = (x: number) => (R * x) / L;
    const bottomRailY = 100;

    const centers = posts(p / 2, L - p / 2, num(params, "maxSpan"));
    const members: MemberDraft[] = [];
    const notes: string[] = [`Stubova: ${centers.length}, razmak osa ${fmtMm(centers[1] - centers[0])}.`];
    if (R > 0) notes.push(`Nagib ograde: ${((Math.atan(R / L) * 180) / Math.PI).toFixed(1)}°.`);

    centers.forEach((x, i) => {
      members.push(bar("Stubovi", `Stub ${i + 1}`, postCode, [x, floor(x), 0], [x, floor(x) + H - h, 0]));
    });
    members.push(bar("Rukohvat", "Rukohvat", hrCode, [0, H - h / 2, 0], [L, R + H - h / 2, 0]));

    for (let i = 0; i < centers.length - 1; i++) {
      const x0 = centers[i] + p / 2;
      const x1 = centers[i + 1] - p / 2;
      const panel = `Polje ${i + 1}`;
      members.push(
        bar(`${panel}`, "Donja prečka", railCode, [x0, floor(x0) + bottomRailY, 0], [x1, floor(x1) + bottomRailY, 0]),
      );
      const s = spread(x1 - x0, bw, num(params, "maxGap"));
      for (const c of s.centers) {
        const x = x0 + c;
        members.push(
          bar(`${panel}`, "Stubić", balCode, [x, floor(x) + bottomRailY + r / 2, 0], [x, floor(x) + H - h, 0]),
        );
      }
      if (i === 0) notes.push(`Stubići: ${s.count} kom po polju, svetli razmak ${fmtMm(s.gap)}.`);
    }

    const items: GeneratedItem[] = [];
    if (str(params, "mount") === "plate") {
      items.push({ catalogCode: "ANKER_PLOCA", quantity: centers.length });
      items.push({ catalogCode: "ANKER_M10", quantity: centers.length * 4 });
    } else {
      items.push({ catalogCode: "ANKER_M10", quantity: centers.length * 2 });
    }
    items.push({ catalogCode: "CEP_PROFIL", quantity: 2 });

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    return { members, items, laborHours: estimateLabor(members, paintArea / 8), notes };
  },
};
