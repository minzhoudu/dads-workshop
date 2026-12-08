import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import {
  bar,
  bool,
  cornerField,
  estimateLabor,
  fmtMm,
  miterCorners,
  num,
  paintField,
  paintItems,
  spread,
  str,
  surfaceArea,
  wantsMiter,
  MITER_HOURS,
} from "./helpers";
import type { GeneratedItem, Generator } from "./types";

export const gateGenerator: Generator = {
  key: "gate",
  name: "Krilna kapija",
  category: "Kapije",
  description: "Jednokrilna ili dvokrilna kapija sa ramom i ispunom od šipki ili lima.",
  fields: [
    { key: "width", label: "Ukupna širina", type: "number", unit: "mm", min: 600, max: 8000, step: 10, default: 3500 },
    { key: "height", label: "Visina", type: "number", unit: "mm", min: 600, max: 3000, step: 10, default: 1600 },
    {
      key: "leaves",
      label: "Broj krila",
      type: "select",
      options: [
        { value: "1", label: "Jednokrilna" },
        { value: "2", label: "Dvokrilna" },
      ],
      default: "2",
    },
    { key: "leafGap", label: "Razmak između krila", type: "number", unit: "mm", min: 0, max: 50, step: 1, default: 10 },
    { key: "frameProfile", label: "Profil rama", type: "profile", default: "PR-60x40x2.8" },
    {
      key: "infill",
      label: "Ispuna",
      type: "select",
      options: [
        { value: "vertical", label: "Vertikalne šipke" },
        { value: "horizontal", label: "Horizontalne letve" },
        { value: "sheet", label: "Lim" },
        { value: "none", label: "Bez ispune" },
      ],
      default: "vertical",
    },
    { key: "infillProfile", label: "Profil ispune", type: "profile", default: "KV-20x20x1.8" },
    {
      key: "maxGap",
      label: "Najveći razmak ispune",
      type: "number",
      unit: "mm",
      min: 10,
      max: 300,
      step: 5,
      default: 100,
      help: "Aplikacija rasporedi šipke ravnomerno tako da razmak ne pređe ovu vrednost.",
    },
    {
      key: "middleRail",
      label: "Srednja prečka",
      type: "boolean",
      default: true,
      help: "Samo kod vertikalne ispune i lima.",
    },
    cornerField,
    paintField,
  ],
  generate(params, ctx) {
    const W = num(params, "width");
    const H = num(params, "height");
    const leaves = Number(str(params, "leaves")) === 2 ? 2 : 1;
    const leafGap = leaves === 2 ? num(params, "leafGap") : 0;
    const frameCode = str(params, "frameProfile");
    const infillCode = str(params, "infillProfile");
    const infill = str(params, "infill");
    const maxGap = num(params, "maxGap");
    const f = faceSize(ctx.profile(frameCode));
    const b = faceSize(ctx.profile(infillCode));
    const useMiddle = bool(params, "middleRail") && infill !== "horizontal";

    const leafW = (W - leafGap) / leaves;
    let members: MemberDraft[] = [];
    /** The four corners of each leaf frame: [stile, rail] index pairs. */
    const corners: [number, number][] = [];
    const notes: string[] = [];
    const yMid = H / 2;

    for (let i = 0; i < leaves; i++) {
      const ox = i * (leafW + leafGap);
      const name = leaves === 2 ? (i === 0 ? "Levo krilo" : "Desno krilo") : "Krilo";
      const xl = ox + f / 2;
      const xr = ox + leafW - f / 2;
      const yt = H - f / 2;
      const yb = f / 2;

      const k = members.length;
      corners.push([k, k + 2], [k, k + 3], [k + 1, k + 2], [k + 1, k + 3]);
      members.push(
        bar(`${name} – ram`, "Stub krila (levi)", frameCode, [xl, 0, 0], [xl, H, 0]),
        bar(`${name} – ram`, "Stub krila (desni)", frameCode, [xr, 0, 0], [xr, H, 0]),
        bar(`${name} – ram`, "Gornja prečka", frameCode, [ox + f, yt, 0], [ox + leafW - f, yt, 0]),
        bar(`${name} – ram`, "Donja prečka", frameCode, [ox + f, yb, 0], [ox + leafW - f, yb, 0]),
      );
      if (useMiddle) {
        members.push(bar(`${name} – ram`, "Srednja prečka", frameCode, [ox + f, yMid, 0], [ox + leafW - f, yMid, 0]));
      }

      if (infill === "vertical") {
        const clear = leafW - 2 * f;
        const s = spread(clear, b, maxGap);
        const spans: [number, number][] = useMiddle
          ? [
              [f, yMid - f / 2],
              [yMid + f / 2, H - f],
            ]
          : [[f, H - f]];
        for (const c of s.centers) {
          for (const [y0, y1] of spans) {
            members.push(bar(`${name} – ispuna`, "Vertikalna šipka", infillCode, [ox + f + c, y0, 0], [ox + f + c, y1, 0]));
          }
        }
        if (i === 0) notes.push(`Vertikalne šipke: ${s.count} kom po krilu, svetli razmak ${fmtMm(s.gap)}.`);
      } else if (infill === "horizontal") {
        const clear = H - 2 * f;
        const s = spread(clear, b, maxGap);
        for (const c of s.centers) {
          const y = f + c;
          members.push(bar(`${name} – ispuna`, "Horizontalna letva", infillCode, [ox + f, y, 0], [ox + leafW - f, y, 0]));
        }
        if (i === 0) notes.push(`Horizontalne letve: ${s.count} kom po krilu, svetli razmak ${fmtMm(s.gap)}.`);
      }
    }

    const miter = wantsMiter(params);
    if (miter) members = miterCorners(members, corners, ctx);

    const items: GeneratedItem[] = [
      { catalogCode: "SARKA", quantity: leaves * (H > 1800 ? 3 : 2) },
      { catalogCode: "BRAVA_KAPIJA", quantity: 1 },
      { catalogCode: "KVAKA_SET", quantity: 1 },
      { catalogCode: "GRANICNIK", quantity: 1 },
      { catalogCode: "CEP_PROFIL", quantity: leaves * 2 },
    ];
    if (leaves === 2) items.push({ catalogCode: "REZA_PODNA", quantity: 1 });
    if (infill === "sheet") {
      const area = (W * H) / 1e6;
      items.push({ catalogCode: "LIM_15_1000x2000", quantity: Math.ceil(area / 2) });
      notes.push(`Lim: ${area.toFixed(2)} m² (table 1000×2000).`);
    }

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + (infill === "sheet" ? (2 * W * H) / 1e6 : 0);
      items.push(...paintItems(paintArea));
    }

    return {
      members,
      items,
      laborHours: estimateLabor(members, (infill === "sheet" ? 2 : 0) + paintArea / 8 + (miter ? corners.length * MITER_HOURS : 0)),
      notes,
    };
  },
};
