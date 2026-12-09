import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, posts, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Room one bottle takes in a row, side by side. */
const BOTTLE_WIDTH = 90;

export const wineRackGenerator: Generator = {
  key: "wine_rack",
  name: "Polica za vino",
  category: "Police",
  description: "Zidna ili samostojeća polica za vino: bočne stranice od tankih cevi i redovi od po dve šipke na kojima flaše leže.",
  fields: [
    { key: "width", label: "Širina", type: "number", unit: "mm", min: 300, max: 3000, step: 10, default: 900 },
    { key: "height", label: "Visina", type: "number", unit: "mm", min: 300, max: 2400, step: 10, default: 1200 },
    { key: "depth", label: "Dubina", type: "number", unit: "mm", min: 180, max: 400, step: 5, default: 250, help: "Flaša od 0,75 L je duga ~300 mm." },
    {
      key: "rowSpacing",
      label: "Razmak redova",
      type: "number",
      unit: "mm",
      min: 90,
      max: 300,
      step: 5,
      default: 110,
      help: "Flaša je debela ~75–80 mm.",
    },
    { key: "maxBay", label: "Najveća širina polja", type: "number", unit: "mm", min: 300, max: 1500, step: 10, default: 900 },
    { key: "frameProfile", label: "Profil stranica", type: "profile", default: "KV-20x20x1.8" },
    { key: "rodProfile", label: "Profil šipki za flaše", type: "profile", default: "OK-12" },
    { key: "topShelf", label: "Gornja polica od drveta", type: "boolean", default: true, help: "Za čaše i otvorenu flašu." },
    paintField,
  ],
  generate(params, ctx) {
    const W = num(params, "width");
    const H = num(params, "height");
    const D = num(params, "depth");
    const spacing = num(params, "rowSpacing");
    const frameCode = str(params, "frameProfile");
    const rodCode = str(params, "rodProfile");
    const f = faceSize(ctx.profile(frameCode));
    const r = faceSize(ctx.profile(rodCode));
    const members: MemberDraft[] = [];

    // Side ladders: a front and a back upright with a rail at the top and the bottom.
    const xs = posts(f / 2, W - f / 2, num(params, "maxBay"));
    xs.forEach((x, i) => {
      const name = i === 0 ? "Leva stranica" : i === xs.length - 1 ? "Desna stranica" : `Srednja stranica ${i}`;
      members.push(
        bar(name, "Stub napred", frameCode, [x, 0, f / 2], [x, H, f / 2]),
        bar(name, "Stub pozadi", frameCode, [x, 0, D - f / 2], [x, H, D - f / 2]),
        bar(name, "Donja prečka", frameCode, [x, f / 2, f], [x, f / 2, D - f]),
        bar(name, "Gornja prečka", frameCode, [x, H - f / 2, f], [x, H - f / 2, D - f]),
      );
    });

    // Rows: two rods across each field, front and back; a bottle lies on them front to back.
    const rows: number[] = [];
    for (let y = f + 60; y <= H - f - 60; y += spacing) rows.push(y);
    rows.forEach((y, k) => {
      for (let i = 0; i < xs.length - 1; i++) {
        const x0 = xs[i] + f / 2;
        const x1 = xs[i + 1] - f / 2;
        members.push(
          bar(`Red ${k + 1}`, "Šipka napred", rodCode, [x0, y - r / 2, f / 2], [x1, y - r / 2, f / 2]),
          bar(`Red ${k + 1}`, "Šipka pozadi", rodCode, [x0, y - r / 2, D - f / 2], [x1, y - r / 2, D - f / 2]),
        );
      }
    });

    let perRow = 0;
    for (let i = 0; i < xs.length - 1; i++) perRow += Math.floor((xs[i + 1] - xs[i] - f) / BOTTLE_WIDTH);
    const notes = [
      `${rows.length} redova po ${perRow} flaša: ukupno ${rows.length * perRow} flaša od 0,75 L.`,
      `Razmak redova ${fmtMm(spacing)}; flaše leže vodoravno, grlom napred.`,
    ];

    const items: GeneratedItem[] = [
      { catalogCode: "ANKER_M10", quantity: 4 },
      { catalogCode: "CEP_PROFIL", quantity: 2 * xs.length },
    ];
    if (bool(params, "topShelf")) {
      items.push({ catalogCode: "POLICA_DRVO", quantity: Math.ceil(W / 1000) });
      notes.push(`Gornja polica: drvena daska ${fmtMm(W)} × ${fmtMm(D)} na gornjim prečkama.`);
    }
    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    // Many short, identical rods: cut in batches, but each is welded at both ends.
    return { members, items, laborHours: estimateLabor(members, paintArea / 8), notes };
  },
};
