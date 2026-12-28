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
  posts,
  spread,
  str,
  surfaceArea,
  wantsMiter,
} from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** How far the leaf reaches past the opening on each side. */
const OVERLAP = 50;
/** Largest panel between two stiles of the leaf. */
const MAX_PANEL = 2000;

export const slidingGateGenerator: Generator = {
  key: "sliding_gate",
  name: "Klizna kapija",
  category: "Kapije",
  description: "Klizna kapija samonoseća (sa repom, bez šine) ili na šini, sa ispunom od šipki, letvi ili lima.",
  fields: [
    { key: "width", label: "Širina otvora", type: "number", unit: "mm", min: 1500, max: 10000, step: 10, default: 4000 },
    { key: "height", label: "Visina kapije", type: "number", unit: "mm", min: 800, max: 2500, step: 10, default: 1600 },
    {
      key: "kind",
      label: "Vrsta",
      type: "select",
      options: [
        { value: "cantilever", label: "Samonoseća (sa repom, bez šine)" },
        { value: "rail", label: "Na šini u podu" },
      ],
      default: "cantilever",
      help: "Samonoseća visi na kolicima iza otvora i ima rep (~40% otvora). Kapija na šini je kraća, ali traži šinu celom putanjom.",
    },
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
    { key: "middleRail", label: "Srednja prečka", type: "boolean", default: true, help: "Samo kod vertikalne ispune i lima." },
    {
      key: "posts",
      label: "Stubovi uz kapiju (2 kom)",
      type: "boolean",
      default: true,
      help: "Na ankersku ploču. Isključite ako kapija ide uz zidane stubove.",
    },
    { key: "postProfile", label: "Profil stubova", type: "profile", default: "KV-80x80x3" },
    { key: "rack", label: "Zupčasta letva za motor", type: "boolean", default: false },
    cornerField,
    paintField,
  ],
  generate(params, ctx) {
    const W = num(params, "width");
    const H = num(params, "height");
    const cantilever = str(params, "kind") !== "rail";
    const frameCode = str(params, "frameProfile");
    const infillCode = str(params, "infillProfile");
    const infill = str(params, "infill");
    const maxGap = num(params, "maxGap");
    const frame = ctx.profile(frameCode);
    const f = faceSize(frame);
    const b = faceSize(ctx.profile(infillCode));
    const useMiddle = bool(params, "middleRail") && infill !== "horizontal" && infill !== "none";

    // x runs along the leaf; with a tail, the tail is on the left (x = 0) and the gate opens to the left.
    const tail = cantilever ? Math.round((0.4 * W) / 10) * 10 : 0;
    const leaf = W + 2 * OVERLAP;
    const total = tail + leaf;
    const xs = tail;
    const notes: string[] = [
      cantilever
        ? `Krilo ${fmtMm(total)}: deo preko otvora ${fmtMm(leaf)} + rep ${fmtMm(tail)}. Iza otvora treba slobodno ${fmtMm(total)} za otvaranje.`
        : `Krilo ${fmtMm(leaf)}, šina ${fmtMm(leaf + W)} (zatvorena + otvorena kapija). Iza otvora treba slobodno ${fmtMm(leaf)}.`,
    ];

    let members: MemberDraft[] = [];
    const yTop = H - f / 2;
    // The bottom rail runs the full length (carriages or wheels go under it); stiles stand on it.
    members.push(bar("Ram", "Donja prečka (nosač)", frameCode, [0, f / 2, 0], [total, f / 2, 0]));
    const stileXs = posts(xs + f / 2, total - f / 2, MAX_PANEL);
    const first = members.length;
    stileXs.forEach((x, i) => {
      const end = i === 0 || i === stileXs.length - 1;
      members.push(bar("Ram", end ? (i === 0 ? "Zadnji stub krila" : "Čeoni stub krila") : "Međustub", frameCode, [x, f, 0], [x, end ? H : H - f, 0]));
    });
    const last = members.length - 1;
    const top = members.length;
    members.push(bar("Ram", "Gornja prečka", frameCode, [xs + f, yTop, 0], [total - f, yTop, 0]));

    /** [stile, rail] pairs at the corners of the leaf frame; a stile standing mid-rail is a T, not a corner. */
    const corners: [number, number][] = [
      [first, top],
      [last, top],
      [last, 0],
    ];
    if (!cantilever) corners.push([first, 0]);

    if (cantilever) {
      // Tail: the bottom rail continues behind the leaf, braced by a diagonal and an upright.
      const a: [number, number, number] = [f, f, 0];
      const d: [number, number, number] = [xs, H - f, 0];
      members.push(bar("Rep", "Kosnik repa", frameCode, a, d));
      if (tail >= 600) {
        const x = tail / 2;
        const y = f + ((x - f) / (xs - f)) * (H - 2 * f);
        members.push(bar("Rep", "Uspravni podupirač repa", frameCode, [x, f, 0], [x, y, 0]));
      }
    }

    const yMid = H / 2;
    for (let p = 0; p < stileXs.length - 1; p++) {
      const x0 = stileXs[p] + f / 2;
      const x1 = stileXs[p + 1] - f / 2;
      const panel = stileXs.length > 2 ? `Polje ${p + 1}` : "Krilo";
      if (useMiddle) members.push(bar(`${panel} – ispuna`, "Srednja prečka", frameCode, [x0, yMid, 0], [x1, yMid, 0]));
      if (infill === "vertical") {
        const spans: [number, number][] = useMiddle
          ? [
              [f, yMid - f / 2],
              [yMid + f / 2, H - f],
            ]
          : [[f, H - f]];
        const s = spread(x1 - x0, b, maxGap);
        for (const c of s.centers) {
          for (const [y0, y1] of spans) members.push(bar(`${panel} – ispuna`, "Vertikalna šipka", infillCode, [x0 + c, y0, 0], [x0 + c, y1, 0]));
        }
        if (p === 0) notes.push(`Vertikalne šipke: ${s.count} kom po polju, svetli razmak ${fmtMm(s.gap)}.`);
      } else if (infill === "horizontal") {
        const s = spread(H - 2 * f, b, maxGap);
        for (const c of s.centers) {
          members.push(bar(`${panel} – ispuna`, "Horizontalna letva", infillCode, [x0, f + c, 0], [x1, f + c, 0]));
        }
        if (p === 0) notes.push(`Horizontalne letve: ${s.count} kom po polju, svetli razmak ${fmtMm(s.gap)}.`);
      }
    }
    if (stileXs.length > 2) notes.push(`Polja: ${stileXs.length - 1}, razmak međustubova ${fmtMm(stileXs[1] - stileXs[0])}.`);

    const miter = wantsMiter(params);
    if (miter) members = miterCorners(members, corners, ctx);

    const items: GeneratedItem[] = [];
    if (bool(params, "posts")) {
      const postCode = str(params, "postProfile");
      const post = ctx.profile(postCode);
      const pf = faceSize(post);
      // Posts stand beside the leaf, behind it, so it can slide past them.
      const z = -(depthSize(frame) / 2 + 30 + depthSize(post) / 2);
      members.push(
        bar("Stubovi", "Stub sa gornjom vođicom", postCode, [xs + OVERLAP - pf / 2, 0, z], [xs + OVERLAP - pf / 2, H + 100, z]),
        bar("Stubovi", "Stub sa prihvatnikom", postCode, [total - OVERLAP + pf / 2, 0, z], [total - OVERLAP + pf / 2, H + 100, z]),
      );
      items.push(
        { catalogCode: "ANKER_PLOCA", quantity: 2 },
        { catalogCode: "ANKER_M10", quantity: 8 },
        { catalogCode: pf >= 60 ? "KAPA_STUB_60" : "CEP_PROFIL", quantity: 2 },
      );
    }

    if (cantilever) {
      items.push(
        { catalogCode: "KOLICA_SAMONOSECA", quantity: 2 },
        { catalogCode: "VODILICA_SAMONOSECA", quantity: Math.ceil(total / 100) / 10 },
        { catalogCode: "ZAVRSNI_TOCAK", quantity: 1 },
      );
      notes.push(`Vodilica se vari celom dužinom donje prečke (${fmtMm(total)}). Kolica na betonskom temelju iza otvora, razmak ~${fmtMm(tail)}.`);
    } else {
      items.push(
        { catalogCode: "TOCAK_KLIZNA", quantity: 2 },
        { catalogCode: "SINA_KLIZNA", quantity: Math.ceil((leaf + W) / 100) / 10 },
        { catalogCode: "GRANICNIK", quantity: 1 },
      );
    }
    items.push(
      { catalogCode: "GORNJA_VODJICA", quantity: 1 },
      { catalogCode: "PRIHVATNIK_KLIZNA", quantity: 1 },
      { catalogCode: "BRAVA_KAPIJA", quantity: 1 },
      { catalogCode: "CEP_PROFIL", quantity: 2 },
    );
    if (bool(params, "rack")) items.push({ catalogCode: "ZUPCASTA_LETVA", quantity: Math.ceil(total / 1000) });
    if (infill === "sheet") {
      const area = (leaf * H) / 1e6;
      items.push({ catalogCode: "LIM_15_1000x2000", quantity: Math.ceil(area / 2) });
      notes.push(`Lim: ${area.toFixed(2)} m² (table 1000×2000).`);
    }

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + (infill === "sheet" ? (2 * leaf * H) / 1e6 : 0);
      items.push(...paintItems(paintArea));
    }

    // Fitting the carriages or wheels, guides and catcher, and setting the gate level.
    const extra = 3 + (infill === "sheet" ? 2 : 0) + paintArea / 8 + (miter ? corners.length * MITER_HOURS : 0);
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
