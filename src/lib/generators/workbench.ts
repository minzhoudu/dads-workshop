import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, spread, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Largest span of the top or shelf board between two cross members. */
const MAX_SUPPORT = 600;

export const workbenchGenerator: Generator = {
  key: "workbench",
  name: "Banak (radni sto za radionicu)",
  category: "Stolovi",
  description: "Ojačan radni sto: noge, ram sa poprečnim nosačima ispod ploče, donja polica, stega i zid za alat.",
  fields: [
    { key: "length", label: "Dužina", type: "number", unit: "mm", min: 800, max: 4000, step: 10, default: 1800 },
    { key: "width", label: "Dubina", type: "number", unit: "mm", min: 400, max: 1200, step: 10, default: 700 },
    {
      key: "height",
      label: "Visina rama (bez ploče)",
      type: "number",
      unit: "mm",
      min: 600,
      max: 1100,
      step: 5,
      default: 860,
      help: "Sa pločom od 40 mm to je 90 cm – dobro za rad stojeći.",
    },
    { key: "legProfile", label: "Profil nogu", type: "profile", default: "KV-50x50x1.8" },
    { key: "frameProfile", label: "Profil rama", type: "profile", default: "KV-40x40x1.8" },
    {
      key: "top",
      label: "Radna ploča",
      type: "select",
      options: [
        { value: "beech", label: "Bukova lepljena ploča 40 mm" },
        { value: "sheet", label: "Lim 3 mm" },
        { value: "plywood", label: "Vodootporna šperploča 15 mm" },
        { value: "none", label: "Bez ploče" },
      ],
      default: "beech",
    },
    { key: "shelf", label: "Donja polica", type: "boolean", default: true },
    { key: "shelfHeight", label: "Visina donje police", type: "number", unit: "mm", min: 100, max: 500, step: 10, default: 200 },
    { key: "vice", label: "Stega (menghela) 125 mm", type: "boolean", default: true },
    { key: "toolWall", label: "Zid za alat (perforirana tabla)", type: "boolean", default: false },
    { key: "toolWallHeight", label: "Visina zida za alat iznad ploče", type: "number", unit: "mm", min: 300, max: 1200, step: 10, default: 700 },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const W = num(params, "width");
    const H = num(params, "height");
    const legCode = str(params, "legProfile");
    const frameCode = str(params, "frameProfile");
    const l = faceSize(ctx.profile(legCode));
    const a = faceSize(ctx.profile(frameCode));
    const toolWall = bool(params, "toolWall");
    const wallH = num(params, "toolWallHeight");
    const members: MemberDraft[] = [];
    const notes: string[] = [];

    // With a tool wall the back legs run on up and carry it.
    let n = 1;
    for (const z of [l / 2, W - l / 2]) {
      const top = toolWall && z > W / 2 ? H + wallH : H;
      for (const x of [l / 2, L - l / 2]) members.push(bar("Noge", `Noga ${n++}`, legCode, [x, 0, z], [x, top, z]));
    }

    /** A frame between the legs with its top at `top`, and cross members under the board. */
    const frame = (group: string, top: number) => {
      const y = top - a / 2;
      members.push(
        bar(group, "Duža strana", frameCode, [l, y, a / 2], [L - l, y, a / 2]),
        bar(group, "Duža strana", frameCode, [l, y, W - a / 2], [L - l, y, W - a / 2]),
        bar(group, "Kraća strana", frameCode, [a / 2, y, l], [a / 2, y, W - l]),
        bar(group, "Kraća strana", frameCode, [L - a / 2, y, l], [L - a / 2, y, W - l]),
      );
      for (const c of spread(L - 2 * a, a, MAX_SUPPORT).centers) {
        members.push(bar(group, "Poprečni nosač", frameCode, [a + c, y, a], [a + c, y, W - a]));
      }
    };
    frame("Ram ploče", H);
    const shelf = bool(params, "shelf");
    if (shelf) frame("Donja polica", num(params, "shelfHeight"));
    if (toolWall) {
      const z = W - l / 2;
      members.push(
        bar("Zid za alat", "Gornja prečka", frameCode, [l, H + wallH - a / 2, z], [L - l, H + wallH - a / 2, z]),
        bar("Zid za alat", "Srednja prečka", frameCode, [l, H + wallH / 2, z], [L - l, H + wallH / 2, z]),
      );
    }

    const items: GeneratedItem[] = [
      { catalogCode: "NOZICA_PODESIVA", quantity: 4 },
      { catalogCode: "CEP_PROFIL", quantity: toolWall ? 2 : 0 },
    ];
    const topArea = (L * W) / 1e6;
    const top = str(params, "top");
    if (top === "beech") items.push({ catalogCode: "PLOCA_BUKVA_40", quantity: Math.ceil(topArea * 10) / 10 });
    else if (top === "sheet") items.push({ catalogCode: "LIM_3_1250x2500", quantity: Math.ceil(topArea / 3.125) });
    else if (top === "plywood") items.push({ catalogCode: "SPER_VODO_15", quantity: Math.ceil(topArea / 3.125) });
    if (top !== "none") notes.push(`Ploča ${fmtMm(L)} × ${fmtMm(W)}; ukupna visina stola ≈ ${fmtMm(H + (top === "beech" ? 40 : top === "sheet" ? 3 : 15))}.`);
    if (shelf) items.push({ catalogCode: "OSB_15", quantity: Math.ceil(topArea / 3.125) });
    if (bool(params, "vice")) {
      items.push({ catalogCode: "STEGA_125", quantity: 1 });
      notes.push("Stega se pritegne vijcima M12 kroz ploču i ugaoni nosač ispod nje, iznad leve prednje noge.");
    }
    if (toolWall) items.push({ catalogCode: "PERFO_TABLA", quantity: Math.ceil(((L * wallH) / 1e6) * 10) / 10 });

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + (top === "sheet" ? topArea : 0);
      items.push(...paintItems(paintArea));
    }
    return { members, items: items.filter((i) => i.quantity > 0), laborHours: estimateLabor(members, 1 + paintArea / 8), notes };
  },
};

export const barStoolGenerator: Generator = {
  key: "bar_stool",
  name: "Barska stolica",
  category: "Stolovi",
  description: "Stolica od kvadratnih cevi sa drvenim sedištem, osloncem za noge i opcionim naslonom; više komada odjednom.",
  fields: [
    {
      key: "seatHeight",
      label: "Visina sedišta (ram)",
      type: "number",
      unit: "mm",
      min: 400,
      max: 900,
      step: 5,
      default: 740,
      help: "Za barski sto od 105 cm sedište je na ~75 cm.",
    },
    { key: "seatSize", label: "Veličina sedišta", type: "number", unit: "mm", min: 280, max: 500, step: 5, default: 350 },
    { key: "footrest", label: "Visina oslonca za noge", type: "number", unit: "mm", min: 150, max: 500, step: 5, default: 300 },
    { key: "legProfile", label: "Profil nogu", type: "profile", default: "KV-25x25x1.8" },
    { key: "railProfile", label: "Profil prečki", type: "profile", default: "KV-20x20x1.8" },
    { key: "backrest", label: "Naslon", type: "boolean", default: false },
    { key: "backHeight", label: "Visina naslona iznad sedišta", type: "number", unit: "mm", min: 150, max: 500, step: 5, default: 300 },
    { key: "count", label: "Broj stolica", type: "number", unit: "kom", min: 1, max: 20, step: 1, default: 4 },
    paintField,
  ],
  generate(params, ctx) {
    const H = num(params, "seatHeight");
    const S = num(params, "seatSize");
    const F = num(params, "footrest");
    const legCode = str(params, "legProfile");
    const railCode = str(params, "railProfile");
    const l = faceSize(ctx.profile(legCode));
    const r = faceSize(ctx.profile(railCode));
    const backrest = bool(params, "backrest");
    const back = num(params, "backHeight");
    const count = Math.max(1, Math.round(num(params, "count")));
    const members: MemberDraft[] = [];

    for (let k = 0; k < count; k++) {
      const ox = k * (S + 300);
      const group = count > 1 ? `Stolica ${k + 1}` : "Stolica";
      const lo = l / 2;
      const hi = S - l / 2;
      for (const z of [lo, hi]) {
        for (const x of [lo, hi]) members.push(bar(group, "Noga", legCode, [ox + x, 0, z], [ox + x, backrest && z === hi ? H + back : H, z]));
      }
      /** A ring of four rails between the legs, centred on them, its centre at height y. */
      const ring = (label: string, y: number) => {
        members.push(
          bar(group, label, railCode, [ox + l, y, lo], [ox + S - l, y, lo]),
          bar(group, label, railCode, [ox + l, y, hi], [ox + S - l, y, hi]),
          bar(group, label, railCode, [ox + lo, y, l], [ox + lo, y, S - l]),
          bar(group, label, railCode, [ox + hi, y, l], [ox + hi, y, S - l]),
        );
      };
      ring("Ram sedišta", H - r / 2);
      ring("Oslonac za noge", F);
      if (backrest) {
        members.push(
          bar(group, "Naslon", railCode, [ox + l, H + back - r / 2, hi], [ox + S - l, H + back - r / 2, hi]),
          bar(group, "Naslon", railCode, [ox + l, H + back / 2, hi], [ox + S - l, H + back / 2, hi]),
        );
      }
    }

    const items: GeneratedItem[] = [
      { catalogCode: "SEDISTE_DRVO", quantity: count },
      { catalogCode: "CEP_PROFIL", quantity: 4 * count },
    ];
    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }
    const notes = [`${count} kom, sedište ${fmtMm(S)} × ${fmtMm(S)} na ${fmtMm(H)}; sa sedištem od drveta ≈ ${fmtMm(H + 25)}.`];
    // Furniture: clean welds ground smooth on every joint.
    return { members, items, laborHours: estimateLabor(members, count * 0.75 + paintArea / 8), notes };
  },
};
