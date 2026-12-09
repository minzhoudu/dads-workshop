import { depthSize, faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import {
  bar,
  bool,
  cornerField,
  estimateLabor,
  fmtMm,
  MITER_HOURS,
  miterCorners,
  num,
  paintField,
  paintItems,
  posts,
  str,
  surfaceArea,
  upright,
  wantsMiter,
} from "./helpers";
import type { GeneratedItem, Generator } from "./types";

export const trailerGenerator: Generator = {
  key: "trailer",
  name: "Auto prikolica (sanduk)",
  category: "Prikolice",
  description:
    "Laka jednoosovinska prikolica do 750 kg: ram sa poprečnim nosačima, V-rudo i sanduk sa limenim stranicama. Za registraciju je potrebna homologacija.",
  fields: [
    { key: "length", label: "Dužina sanduka", type: "number", unit: "mm", min: 1000, max: 3500, step: 10, default: 2000 },
    { key: "width", label: "Širina sanduka", type: "number", unit: "mm", min: 800, max: 1800, step: 10, default: 1250 },
    { key: "sideHeight", label: "Visina stranica", type: "number", unit: "mm", min: 0, max: 800, step: 10, default: 350 },
    { key: "drawbarLength", label: "Dužina ruda (od sanduka do kuke)", type: "number", unit: "mm", min: 600, max: 2000, step: 10, default: 1100 },
    { key: "frameProfile", label: "Profil glavnog rama", type: "profile", default: "PR-60x40x2.8" },
    { key: "crossProfile", label: "Profil poprečnih nosača", type: "profile", default: "KV-40x40x2.8" },
    { key: "crossMaxSpacing", label: "Najveći razmak poprečnih", type: "number", unit: "mm", min: 300, max: 1000, step: 10, default: 500 },
    { key: "drawbarProfile", label: "Profil ruda", type: "profile", default: "PR-80x60x2.8" },
    { key: "sideProfile", label: "Profil stranica (stubići i gornji okvir)", type: "profile", default: "KV-30x30x1.8" },
    {
      ...cornerField,
      label: "Uglovi gornjeg okvira stranica",
      help: "Glavni ram i rudo su uvek sučeoni (nosivi spoj). Gerung važi za gornji okvir stranica, koji se vidi.",
    },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const W = num(params, "width");
    const SH = num(params, "sideHeight");
    const D = num(params, "drawbarLength");
    const frameCode = str(params, "frameProfile");
    const crossCode = str(params, "crossProfile");
    const dbCode = str(params, "drawbarProfile");
    const sideCode = str(params, "sideProfile");
    const f = faceSize(ctx.profile(frameCode));
    const fh = depthSize(ctx.profile(frameCode));
    const c = faceSize(ctx.profile(crossCode));
    const dbh = depthSize(ctx.profile(dbCode));
    const s = faceSize(ctx.profile(sideCode));
    let members: MemberDraft[] = [];
    const notes: string[] = [];
    const rimCorners: [number, number][] = [];

    // x = length (front at x = L), y = up, z = width.
    const yf = fh / 2;
    members.push(
      upright(bar("Ram", "Uzdužni nosač", frameCode, [0, yf, f / 2], [L, yf, f / 2])),
      upright(bar("Ram", "Uzdužni nosač", frameCode, [0, yf, W - f / 2], [L, yf, W - f / 2])),
    );

    const yc = fh - c / 2;
    const crossXs = posts(c / 2, L - c / 2, num(params, "crossMaxSpacing"));
    crossXs.forEach((x, i) => {
      const label = i === 0 ? "Zadnji poprečni" : i === crossXs.length - 1 ? "Prednji poprečni" : "Poprečni nosač";
      members.push(bar("Ram", label, crossCode, [x, yc, f], [x, yc, W - f]));
    });
    notes.push(`Poprečnih nosača: ${crossXs.length}, razmak osa ${fmtMm(crossXs[1] - crossXs[0])}.`);

    const ydb = dbh / 2;
    const hitch: [number, number, number] = [L + D, ydb, W / 2];
    members.push(
      upright(bar("Rudo", "Krak ruda (levi)", dbCode, [L, ydb, f / 2], hitch)),
      upright(bar("Rudo", "Krak ruda (desni)", dbCode, [L, ydb, W - f / 2], hitch)),
    );

    if (SH > 0) {
      const y0 = fh;
      const yTop = fh + SH - s / 2;
      const postXs = posts(s / 2, L - s / 2, 1000);
      for (const z of [s / 2, W - s / 2]) {
        for (const x of postXs) members.push(bar("Stranice", "Stubić stranice", sideCode, [x, y0, z], [x, fh + SH - s, z]));
      }
      for (const x of [s / 2, L - s / 2]) {
        members.push(bar("Stranice", "Stubić stranice", sideCode, [x, y0, W / 2], [x, fh + SH - s, W / 2]));
      }
      const k = members.length;
      rimCorners.push([k, k + 2], [k, k + 3], [k + 1, k + 2], [k + 1, k + 3]);
      members.push(
        bar("Stranice", "Gornji okvir – bok", sideCode, [0, yTop, s / 2], [L, yTop, s / 2]),
        bar("Stranice", "Gornji okvir – bok", sideCode, [0, yTop, W - s / 2], [L, yTop, W - s / 2]),
        bar("Stranice", "Gornji okvir – čelo", sideCode, [s / 2, yTop, s], [s / 2, yTop, W - s]),
        bar("Stranice", "Gornji okvir – čelo", sideCode, [L - s / 2, yTop, s], [L - s / 2, yTop, W - s]),
      );
    }

    const miter = wantsMiter(params) && rimCorners.length > 0;
    if (miter) members = miterCorners(members, rimCorners, ctx);

    const floorArea = (L * W) / 1e6;
    const sideArea = (2 * (L + W) * SH) / 1e6;
    const items: GeneratedItem[] = [
      { catalogCode: "OSOVINA_750", quantity: 1 },
      { catalogCode: "TOCAK_13", quantity: 2 },
      { catalogCode: "SPOJNICA_750", quantity: 1 },
      { catalogCode: "POTPORNI_TOCAK", quantity: 1 },
      { catalogCode: "SVETLA_KOMPLET", quantity: 1 },
      { catalogCode: "BLATOBRAN_PAR", quantity: 1 },
      { catalogCode: "TROUGAO_PAR", quantity: 1 },
      { catalogCode: "LIM_2_1000x2000", quantity: Math.ceil(floorArea / 2) },
    ];
    if (SH > 0) items.push({ catalogCode: "LIM_15_1000x2000", quantity: Math.ceil(sideArea / 2) });
    notes.push(`Pod: ${floorArea.toFixed(2)} m², stranice: ${sideArea.toFixed(2)} m².`);

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + floorArea + 2 * sideArea;
      items.push(...paintItems(paintArea));
    }
    // Axle, lights, sheet and wiring assembly on top of the frame welding.
    return { members, items, laborHours: estimateLabor(members, 8 + paintArea / 8 + (miter ? rimCorners.length * MITER_HOURS : 0)), notes };
  },
};
