import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, posts, spread, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** A bay wider than this gets a cross member in its middle, under the shelf. */
const MID_CROSS = 800;
/** Room one tyre takes on its rails, side by side. */
const TYRE_WIDTH = 230;

export const shelvingGenerator: Generator = {
  key: "shelving",
  name: "Regal",
  category: "Police",
  description: "Regal za radionicu, garažu ili magacin: police od ploče ili lima, police za gume na cevima, ili stalak za drva sa krovom.",
  fields: [
    {
      key: "kind",
      label: "Namena",
      type: "select",
      options: [
        { value: "shelf", label: "Police (ploča ili lim)" },
        { value: "tyres", label: "Za gume (gume stoje na dve cevi)" },
        { value: "wood", label: "Za drva (dno i krov, bez polica)" },
      ],
      default: "shelf",
    },
    { key: "length", label: "Dužina", type: "number", unit: "mm", min: 500, max: 8000, step: 10, default: 2000 },
    { key: "depth", label: "Dubina", type: "number", unit: "mm", min: 200, max: 1500, step: 10, default: 500 },
    { key: "height", label: "Visina", type: "number", unit: "mm", min: 500, max: 3000, step: 10, default: 2000 },
    {
      key: "levels",
      label: "Broj polica (nivoa)",
      type: "number",
      unit: "kom",
      min: 2,
      max: 10,
      step: 1,
      default: 5,
      help: "Računajući donju i gornju. Kod polica za gume razmak nivoa treba da bude bar 700 mm. Kod drva se ne koristi.",
    },
    { key: "bottom", label: "Visina donje police od poda", type: "number", unit: "mm", min: 0, max: 600, step: 5, default: 100 },
    {
      key: "maxBay",
      label: "Najveći razmak stubova",
      type: "number",
      unit: "mm",
      min: 500,
      max: 2500,
      step: 10,
      default: 1000,
      help: "Za teže terete (alat, delovi) ne više od 1000 mm.",
    },
    { key: "postProfile", label: "Profil stubova", type: "profile", default: "KV-40x40x1.8" },
    { key: "beamProfile", label: "Profil prečki", type: "profile", default: "KV-30x30x1.8" },
    { key: "railProfile", label: "Profil cevi za gume", type: "profile", default: "OC-33.7x2", help: "Samo kod polica za gume." },
    {
      key: "boards",
      label: "Police od",
      type: "select",
      options: [
        { value: "osb", label: "OSB ploča 15 mm" },
        { value: "plywood", label: "Vodootporna šperploča 15 mm" },
        { value: "sheet", label: "Lim 1,5 mm" },
        { value: "none", label: "Bez ploča (samo ram)" },
      ],
      default: "osb",
      help: "Samo kod polica.",
    },
    { key: "roof", label: "Krov od trapeznog lima", type: "boolean", default: true, help: "Samo kod stalka za drva." },
    paintField,
  ],
  generate(params, ctx) {
    const kind = str(params, "kind");
    const L = num(params, "length");
    const D = num(params, "depth");
    const H = num(params, "height");
    const bottom = num(params, "bottom");
    const postCode = str(params, "postProfile");
    const beamCode = str(params, "beamProfile");
    const railCode = str(params, "railProfile");
    const p = faceSize(ctx.profile(postCode));
    const b = faceSize(ctx.profile(beamCode));
    const r = faceSize(ctx.profile(railCode));
    const members: MemberDraft[] = [];
    const notes: string[] = [];

    const n = kind === "wood" ? 2 : Math.max(2, Math.round(num(params, "levels")));
    const levels = Array.from({ length: n }, (_, k) => bottom + ((H - bottom) * k) / (n - 1));
    const xs = posts(p / 2, L - p / 2, num(params, "maxBay"));

    for (const x of xs) {
      members.push(
        bar("Stubovi", "Stub napred", postCode, [x, 0, p / 2], [x, H, p / 2]),
        bar("Stubovi", "Stub pozadi", postCode, [x, 0, D - p / 2], [x, H, D - p / 2]),
      );
    }

    levels.forEach((top, k) => {
      const y = Math.max(b / 2, top - b / 2);
      const name = kind === "wood" ? (k === 0 ? "Dno" : "Vrh") : `Nivo ${k + 1}`;
      // Front and back beams; shelves for tyres only need them at the bottom and top, for stiffness.
      const beams = kind !== "tyres" || k === 0 || k === n - 1;
      for (const x of xs) members.push(bar(name, "Poprečna prečka", beamCode, [x, y, p], [x, y, D - p]));
      for (let i = 0; i < xs.length - 1; i++) {
        const x0 = xs[i] + p / 2;
        const x1 = xs[i + 1] - p / 2;
        if (beams) {
          members.push(
            bar(name, "Uzdužna prečka napred", beamCode, [x0, y, b / 2], [x1, y, b / 2]),
            bar(name, "Uzdužna prečka pozadi", beamCode, [x0, y, D - b / 2], [x1, y, D - b / 2]),
          );
          if (kind !== "tyres" && x1 - x0 > MID_CROSS) {
            for (const c of spread(x1 - x0, b, MID_CROSS).centers) {
              members.push(bar(name, "Srednja poprečna prečka", beamCode, [x0 + c, y, b], [x0 + c, y, D - b]));
            }
          }
        }
      }
      if (kind === "tyres") {
        // Two rails lying on the cross beams; the tyres stand on them.
        for (const z of [D * 0.3, D * 0.7]) members.push(bar(name, "Cev za gume", railCode, [0, top + r / 2, z], [L, top + r / 2, z]));
      }
    });

    const items: GeneratedItem[] = [
      { catalogCode: "NOZICA_PODESIVA", quantity: kind === "wood" ? 0 : 2 * xs.length },
      { catalogCode: "CEP_PROFIL", quantity: 2 * xs.length },
      { catalogCode: "ANKER_M10", quantity: 2 * (xs.length - 1) },
    ];
    notes.push(`Polja: ${xs.length - 1}, razmak stubova ${fmtMm(xs[1] - xs[0])} (osa).`);
    if (kind !== "wood") notes.push(`Svetla visina između nivoa ≈ ${fmtMm(levels[1] - levels[0] - b)}.`);
    if (kind === "tyres") {
      const perLevel = Math.floor(L / TYRE_WIDTH);
      notes.push(`Stane oko ${perLevel} guma po nivou (${perLevel * n} ukupno), gume stoje uspravno.`);
    }

    let boardArea = 0;
    const boards = str(params, "boards");
    if (kind === "shelf" && boards !== "none") {
      boardArea = (n * L * D) / 1e6;
      if (boards === "sheet") items.push({ catalogCode: "LIM_15_1000x2000", quantity: Math.ceil(boardArea / 2) });
      else items.push({ catalogCode: boards === "osb" ? "OSB_15" : "SPER_VODO_15", quantity: Math.ceil(boardArea / 3.125) });
      notes.push(`Police: ${n} × ${fmtMm(L)} × ${fmtMm(D)} (${boardArea.toFixed(2)} m²).`);
    }
    let roofArea = 0;
    if (kind === "wood" && bool(params, "roof")) {
      roofArea = ((L + 200) * (D + 200)) / 1e6;
      items.push({ catalogCode: "TR_LIM", quantity: Math.ceil(roofArea * 10) / 10 }, { catalogCode: "LIM_VIJAK", quantity: Math.ceil(roofArea * 8) });
    }

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + (boards === "sheet" && kind === "shelf" ? 2 * boardArea : 0);
      items.push(...paintItems(paintArea));
    }
    const extra = (boardArea > 0 ? 1 : 0) + (roofArea > 0 ? 1 : 0) + paintArea / 8;
    return { members, items: items.filter((i) => i.quantity > 0), laborHours: estimateLabor(members, extra), notes };
  },
};
