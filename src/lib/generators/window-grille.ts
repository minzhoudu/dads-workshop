import { depthSize, faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import {
  bar,
  bool,
  cornerField,
  estimateLabor,
  fmtMm,
  miterCorners,
  MITER_HOURS,
  num,
  paintField,
  paintItems,
  spread,
  str,
  surfaceArea,
  wantsMiter,
} from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Space between grilles laid side by side in the drawing. */
const DRAW_GAP = 300;
/** How far a wall lug reaches past the frame. */
const LUG = 60;

export const windowGrilleGenerator: Generator = {
  key: "window_grille",
  name: "Rešetka za prozor",
  category: "Rešetke",
  description: "Zaštitne rešetke za prozore: ram, vertikalne šipke ili mreža, ušice za ankere u zid i kovani ukrasi.",
  fields: [
    { key: "width", label: "Širina rešetke", type: "number", unit: "mm", min: 300, max: 3000, step: 10, default: 1000 },
    { key: "height", label: "Visina rešetke", type: "number", unit: "mm", min: 300, max: 2500, step: 10, default: 1200 },
    { key: "count", label: "Broj istih rešetki", type: "number", unit: "kom", min: 1, max: 30, step: 1, default: 1 },
    { key: "frameProfile", label: "Profil rama", type: "profile", default: "KV-20x20x1.8" },
    {
      key: "pattern",
      label: "Raspored šipki",
      type: "select",
      options: [
        { value: "vertical", label: "Vertikalne šipke" },
        { value: "grid", label: "Mreža (vertikalne i horizontalne)" },
      ],
      default: "vertical",
      help: "Kod mreže horizontalne šipke idu iza vertikalnih i vare se na svakom ukrštanju.",
    },
    { key: "barProfile", label: "Profil šipki", type: "profile", default: "KVS-12" },
    {
      key: "maxGap",
      label: "Najveći razmak šipki",
      type: "number",
      unit: "mm",
      min: 50,
      max: 250,
      step: 5,
      default: 120,
      help: "Za zaštitu od provale razmak ne bi trebalo da pređe 120 mm.",
    },
    {
      key: "decor",
      label: "Kovani ukrasi",
      type: "boolean",
      default: false,
      help: "Po jedan ukrasni element na svakoj vertikalnoj šipki.",
    },
    {
      key: "lugs",
      label: "Ušice za ankere u zid",
      type: "boolean",
      default: true,
      help: "Ušice od pljosnatog gvožđa sa strane rama, po dve sa svake strane (tri kod viših rešetki).",
    },
    cornerField,
    paintField,
  ],
  generate(params, ctx) {
    const W = num(params, "width");
    const H = num(params, "height");
    const count = Math.max(1, Math.round(num(params, "count")));
    const frameCode = str(params, "frameProfile");
    const barCode = str(params, "barProfile");
    const grid = str(params, "pattern") === "grid";
    const maxGap = num(params, "maxGap");
    const frame = ctx.profile(frameCode);
    const f = faceSize(frame);
    const barProfile = ctx.profile(barCode);
    const b = faceSize(barProfile);
    const bd = depthSize(barProfile);
    // Uprights flush with the front of the frame; in a grid the cross bars sit right behind them.
    const zv = (depthSize(frame) - bd) / 2;
    const lugs = bool(params, "lugs");

    const vs = spread(W - 2 * f, b, maxGap);
    const hs = grid ? spread(H - 2 * f, b, maxGap) : null;
    const lugYs = H > 1200 ? [150, H / 2, H - 150] : [150, H - 150];

    let members: MemberDraft[] = [];
    const corners: [number, number][] = [];
    for (let n = 0; n < count; n++) {
      const ox = n * (W + DRAW_GAP + (lugs ? 2 * LUG : 0));
      const name = count > 1 ? `Rešetka ${n + 1}` : "Rešetka";
      const k = members.length;
      corners.push([k, k + 2], [k, k + 3], [k + 1, k + 2], [k + 1, k + 3]);
      members.push(
        bar(`${name} – ram`, "Stranica rama (leva)", frameCode, [ox + f / 2, 0, 0], [ox + f / 2, H, 0]),
        bar(`${name} – ram`, "Stranica rama (desna)", frameCode, [ox + W - f / 2, 0, 0], [ox + W - f / 2, H, 0]),
        bar(`${name} – ram`, "Gornja prečka", frameCode, [ox + f, H - f / 2, 0], [ox + W - f, H - f / 2, 0]),
        bar(`${name} – ram`, "Donja prečka", frameCode, [ox + f, f / 2, 0], [ox + W - f, f / 2, 0]),
      );
      for (const c of vs.centers) {
        members.push(bar(`${name} – šipke`, "Vertikalna šipka", barCode, [ox + f + c, f, zv], [ox + f + c, H - f, zv]));
      }
      if (hs) {
        const z = zv - bd;
        for (const c of hs.centers) {
          members.push(bar(`${name} – šipke`, "Horizontalna šipka", barCode, [ox + f, f + c, z], [ox + W - f, f + c, z]));
        }
      }
      if (lugs) {
        for (const y of lugYs) {
          members.push(
            bar(`${name} – ušice`, "Ušica za anker", "PL-30x5", [ox - LUG, y, 0], [ox, y, 0]),
            bar(`${name} – ušice`, "Ušica za anker", "PL-30x5", [ox + W, y, 0], [ox + W + LUG, y, 0]),
          );
        }
      }
    }

    const miter = wantsMiter(params);
    if (miter) members = miterCorners(members, corners, ctx);

    const notes = [`Vertikalne šipke: ${vs.count} kom po rešetki, svetli razmak ${fmtMm(vs.gap)}.`];
    if (hs) notes.push(`Horizontalne šipke: ${hs.count} kom po rešetki, svetli razmak ${fmtMm(hs.gap)}.`);
    notes.push("Rešetku meriti ~10 mm manju od otvora u zidu, da uđe i kad otvor nije pod pravim uglom.");

    const items: GeneratedItem[] = [];
    if (lugs) items.push({ catalogCode: "ANKER_M10", quantity: count * lugYs.length * 2 });
    const decor = bool(params, "decor") ? count * vs.count : 0;
    if (decor) items.push({ catalogCode: "KOVANI_UKRAS", quantity: decor });

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }

    const crossings = hs ? count * vs.count * hs.count : 0;
    // A grid weld takes a couple of minutes per crossing; each ornament is fitted and welded by hand.
    const extra = crossings * 0.03 + decor * 0.1 + paintArea / 8 + (miter ? corners.length * MITER_HOURS : 0);
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
