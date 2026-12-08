import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, cornerField, estimateLabor, MITER_HOURS, miterCorners, num, paintField, paintItems, str, surfaceArea, wantsMiter } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

export const tableFrameGenerator: Generator = {
  key: "table_frame",
  name: "Ram stola sa 4 noge",
  category: "Stolovi",
  description: "Ram za sto: 4 noge, okvir (cargo) ispod ploče i opcione donje ukrute u obliku slova H.",
  fields: [
    { key: "length", label: "Dužina rama", type: "number", unit: "mm", min: 300, max: 4000, step: 10, default: 1800 },
    { key: "width", label: "Širina rama", type: "number", unit: "mm", min: 300, max: 2000, step: 10, default: 900 },
    {
      key: "height",
      label: "Visina rama (bez ploče)",
      type: "number",
      unit: "mm",
      min: 200,
      max: 1200,
      step: 5,
      default: 720,
      help: "Trpezarijski sto je obično 750 mm sa pločom.",
    },
    { key: "legProfile", label: "Profil nogu", type: "profile", default: "KV-60x60x1.8" },
    { key: "apronProfile", label: "Profil okvira", type: "profile", default: "KV-40x40x1.8" },
    { key: "stretchers", label: "Donje ukrute (H)", type: "boolean", default: false },
    { key: "stretcherHeight", label: "Visina donjih ukruta", type: "number", unit: "mm", min: 50, max: 600, step: 5, default: 150 },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const W = num(params, "width");
    const H = num(params, "height");
    const legCode = str(params, "legProfile");
    const apronCode = str(params, "apronProfile");
    const l = faceSize(ctx.profile(legCode));
    const a = faceSize(ctx.profile(apronCode));
    const members: MemberDraft[] = [];

    const xs = [l / 2, L - l / 2];
    const zs = [l / 2, W - l / 2];
    let n = 1;
    for (const x of xs) for (const z of zs) members.push(bar("Noge", `Noga ${n++}`, legCode, [x, 0, z], [x, H, z]));

    const ya = H - a / 2;
    members.push(
      bar("Okvir", "Okvir – duža strana", apronCode, [l, ya, a / 2], [L - l, ya, a / 2]),
      bar("Okvir", "Okvir – duža strana", apronCode, [l, ya, W - a / 2], [L - l, ya, W - a / 2]),
      bar("Okvir", "Okvir – kraća strana", apronCode, [a / 2, ya, l], [a / 2, ya, W - l]),
      bar("Okvir", "Okvir – kraća strana", apronCode, [L - a / 2, ya, l], [L - a / 2, ya, W - l]),
    );

    if (bool(params, "stretchers")) {
      const ys = num(params, "stretcherHeight");
      members.push(
        bar("Ukrute", "Bočna ukruta", apronCode, [l / 2, ys, l], [l / 2, ys, W - l]),
        bar("Ukrute", "Bočna ukruta", apronCode, [L - l / 2, ys, l], [L - l / 2, ys, W - l]),
        bar("Ukrute", "Srednja ukruta", apronCode, [l / 2 + a / 2, ys, W / 2], [L - l / 2 - a / 2, ys, W / 2]),
      );
    }

    const items: GeneratedItem[] = [
      { catalogCode: "NOZICA_PODESIVA", quantity: 4 },
      { catalogCode: "USICA_PLOCA", quantity: L > 1400 ? 8 : 6 },
      { catalogCode: "CEP_PROFIL", quantity: 4 },
    ];
    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    return { members, items, laborHours: estimateLabor(members, paintArea / 8), notes: [] };
  },
};

export const tableLegsGenerator: Generator = {
  key: "table_legs",
  name: "Noge za sto U / O oblika",
  category: "Stolovi",
  description: "Par samostojećih nogu za sto (oblik obrnutog U ili zatvorenog O), za drvenu ploču.",
  fields: [
    {
      key: "width",
      label: "Širina noge",
      type: "number",
      unit: "mm",
      min: 200,
      max: 1500,
      step: 5,
      default: 720,
      help: "Obično 60–100 mm manje od širine ploče.",
    },
    { key: "height", label: "Visina noge", type: "number", unit: "mm", min: 200, max: 1200, step: 5, default: 710 },
    {
      key: "shape",
      label: "Oblik",
      type: "select",
      options: [
        { value: "O", label: "Zatvoreni (O)" },
        { value: "U", label: "Obrnuto U" },
      ],
      default: "O",
    },
    { key: "profile", label: "Profil", type: "profile", default: "PR-80x40x1.8" },
    {
      key: "spacing",
      label: "Razmak nogu (osa)",
      type: "number",
      unit: "mm",
      min: 300,
      max: 4000,
      step: 10,
      default: 1600,
      help: "Za prikaz na skici; obično dužina ploče minus 200 mm.",
    },
    { key: "sets", label: "Broj kompleta (parova)", type: "number", unit: "kom", min: 1, max: 50, step: 1, default: 1 },
    cornerField,
    paintField,
  ],
  generate(params, ctx) {
    const W = num(params, "width");
    const H = num(params, "height");
    const code = str(params, "profile");
    const shape = str(params, "shape");
    const spacing = num(params, "spacing");
    const sets = Math.max(1, Math.round(num(params, "sets")));
    const f = faceSize(ctx.profile(code));
    let members: MemberDraft[] = [];
    const corners: [number, number][] = [];

    for (let s = 0; s < sets; s++) {
      for (let leg = 0; leg < 2; leg++) {
        const z = leg * spacing;
        const group = sets > 1 ? `Komplet ${s + 1} – noga ${leg + 1}` : `Noga ${leg + 1}`;
        const yBottom = shape === "O" ? f : 0;
        const k = members.length;
        corners.push([k, k + 1], [k, k + 2]);
        if (shape === "O") corners.push([k + 3, k + 1], [k + 3, k + 2]);
        members.push(
          bar(group, "Gornja prečka", code, [0, H - f / 2, z], [W, H - f / 2, z]),
          bar(group, "Vertikala", code, [f / 2, yBottom, z], [f / 2, H - f, z]),
          bar(group, "Vertikala", code, [W - f / 2, yBottom, z], [W - f / 2, H - f, z]),
        );
        if (shape === "O") members.push(bar(group, "Donja prečka", code, [0, f / 2, z], [W, f / 2, z]));
      }
    }

    const miter = wantsMiter(params);
    if (miter) members = miterCorners(members, corners, ctx);

    const items: GeneratedItem[] = [
      { catalogCode: "NOZICA_PODESIVA", quantity: 4 * sets },
      { catalogCode: "USICA_PLOCA", quantity: 4 * sets },
    ];
    if (shape === "U") items.push({ catalogCode: "CEP_PROFIL", quantity: 4 * sets });
    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    // Precise miters and grinding on visible furniture take longer than structural work.
    return {
      members,
      items,
      laborHours: estimateLabor(members, sets + paintArea / 8 + (miter ? corners.length * MITER_HOURS : 0)),
      notes: [],
    };
  },
};
