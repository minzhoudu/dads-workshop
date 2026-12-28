import { faceSize } from "../geometry";
import type { MemberDraft, Vec3 } from "../types";
import { bar, bool, estimateLabor, fmtMm, leanPieces, num, paintField, paintItems, posts, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Polycarbonate sheet size, mm. */
const PC_W = 2100;
const PC_L = 6000;
/** Largest gap between purlins under trapezoidal sheet. */
const PURLIN_SPAN = 1000;
/** How far a knee brace reaches along the post and along the beam. */
const BRACE = 600;

export const carportGenerator: Generator = {
  key: "carport",
  name: "Nadstrešnica / pergola",
  category: "Nadstrešnice",
  description: "Nadstrešnica za auto ili terasu sa jednovodnim krovom: stubovi, grede, rogovi i pokrivka od polikarbonata ili lima.",
  fields: [
    { key: "length", label: "Dužina (duž grede)", type: "number", unit: "mm", min: 2000, max: 15000, step: 50, default: 5000 },
    { key: "depth", label: "Dubina (duž roga)", type: "number", unit: "mm", min: 1500, max: 8000, step: 50, default: 3000 },
    {
      key: "heightLow",
      label: "Visina niže strane",
      type: "number",
      unit: "mm",
      min: 1800,
      max: 4000,
      step: 10,
      default: 2200,
      help: "Od poda do vrha prednje grede. Voda se sliva na ovu stranu.",
    },
    {
      key: "heightHigh",
      label: "Visina više strane",
      type: "number",
      unit: "mm",
      min: 1800,
      max: 4500,
      step: 10,
      default: 2450,
      help: "Od poda do vrha zadnje grede.",
    },
    {
      key: "mount",
      label: "Postavljanje",
      type: "select",
      options: [
        { value: "free", label: "Slobodnostojeća (stubovi napred i pozadi)" },
        { value: "wall", label: "Uz zid (zadnja greda ankerisana u zid)" },
      ],
      default: "free",
    },
    { key: "postProfile", label: "Profil stubova", type: "profile", default: "KV-80x80x3" },
    { key: "maxSpan", label: "Najveći razmak stubova", type: "number", unit: "mm", min: 1500, max: 5000, step: 50, default: 3000 },
    { key: "beamProfile", label: "Profil greda", type: "profile", default: "KV-80x80x3" },
    { key: "rafterProfile", label: "Profil rogova", type: "profile", default: "KV-50x50x1.8" },
    {
      key: "rafterSpacing",
      label: "Najveći razmak rogova",
      type: "number",
      unit: "mm",
      min: 400,
      max: 2000,
      step: 10,
      default: 1050,
      help: "Za polikarbonat najviše 1050 mm (pola table), da tabla leži na rogu i na spoju i na sredini.",
    },
    {
      key: "overhang",
      label: "Prepust krova",
      type: "number",
      unit: "mm",
      min: 0,
      max: 800,
      step: 10,
      default: 200,
      help: "Koliko rogovi izlaze ispred (i iza) greda.",
    },
    {
      key: "roofing",
      label: "Pokrivka",
      type: "select",
      options: [
        { value: "polycarbonate", label: "Polikarbonat 10 mm" },
        { value: "sheet", label: "Trapezni lim (na podrožnicama)" },
        { value: "none", label: "Bez pokrivke (pergola)" },
      ],
      default: "polycarbonate",
    },
    { key: "braces", label: "Kosnici između stubova i greda", type: "boolean", default: true, help: "Ukrućuju nadstrešnicu po dužini." },
    { key: "smallProfile", label: "Profil kosnika i podrožnica", type: "profile", default: "KV-40x40x1.8" },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const D = num(params, "depth");
    const hLow = num(params, "heightLow");
    const hHigh = Math.max(hLow, num(params, "heightHigh"));
    const wall = str(params, "mount") === "wall";
    const postCode = str(params, "postProfile");
    const beamCode = str(params, "beamProfile");
    const rafterCode = str(params, "rafterProfile");
    const smallCode = str(params, "smallProfile");
    const roofing = str(params, "roofing");
    const overhang = num(params, "overhang");
    const p = faceSize(ctx.profile(postCode));
    const bm = faceSize(ctx.profile(beamCode));
    const r = faceSize(ctx.profile(rafterCode));
    const sm = faceSize(ctx.profile(smallCode));

    // x along the beams, z from the low (front) side to the high (back) side.
    const zF = p / 2;
    const zB = wall ? D - bm / 2 : D - p / 2;
    const slope = (hHigh - hLow) / (zB - zF);
    const flat = slope === 0;
    let members: MemberDraft[] = [];
    const notes: string[] = [];

    const postXs = posts(p / 2, L - p / 2, num(params, "maxSpan"));
    const rows: { name: string; z: number; top: number; posts: boolean }[] = [
      { name: flat ? "Prednja strana" : "Prednja (niža) strana", z: zF, top: hLow, posts: true },
      { name: flat ? "Zadnja strana" : "Zadnja (viša) strana", z: zB, top: hHigh, posts: !wall },
    ];
    let postCount = 0;
    for (const row of rows) {
      const postTop = row.top - bm;
      if (row.posts) {
        postXs.forEach((x, i) => members.push(bar(`${row.name} – stubovi`, `Stub ${i + 1}`, postCode, [x, 0, row.z], [x, postTop, row.z])));
        postCount += postXs.length;
      }
      members.push(
        bar(`${row.name} – greda`, wall && !row.posts ? "Greda uz zid" : "Greda", beamCode, [0, row.top - bm / 2, row.z], [L, row.top - bm / 2, row.z]),
      );
      if (row.posts && bool(params, "braces")) {
        for (const x of postXs) {
          for (const side of [-1, 1]) {
            if (x + side * BRACE < 0 || x + side * BRACE > L) continue;
            const a: Vec3 = [x + (side * p) / 2, postTop - BRACE, row.z];
            const b: Vec3 = [x + side * BRACE, postTop, row.z];
            members.push(bar(`${row.name} – kosnici`, "Kosnik", smallCode, a, b));
          }
        }
      }
    }
    notes.push(`Stubova: ${postCount}, razmak osa ${fmtMm(postXs[1] - postXs[0])}.`);

    // Rafters sit on top of both beams and follow the slope. A sloping rafter rests on the lower
    // edge of each beam (its underside is lowest there), and its centreline lies half its height,
    // measured square to the slope, above its underside.
    const cosA = 1 / Math.hypot(1, slope);
    const yAt = (z: number) => hLow + slope * (z - zF + bm / 2) + r / 2 / cosA;
    const z0 = zF - bm / 2 - overhang;
    const z1 = wall ? D : zB + bm / 2 + overhang;
    const rafterXs = posts(r / 2, L - r / 2, num(params, "rafterSpacing"));
    for (const x of rafterXs) members.push(bar("Krov – rogovi", "Rog", rafterCode, [x, yAt(z0), z0], [x, yAt(z1), z1]));
    const rafterLen = Math.hypot(z1 - z0, yAt(z1) - yAt(z0));
    const deg = (Math.atan(slope) * 180) / Math.PI;
    notes.push(
      `Rogova: ${rafterXs.length}, razmak osa ${fmtMm(rafterXs[1] - rafterXs[0])}.` +
        (flat ? "" : ` Nagib krova ${(slope * 100).toFixed(1)}% (${deg.toFixed(1)}°).`),
    );
    if (roofing !== "none" && slope < 0.05) notes.push("Nagib je manji od 5% – voda će se zadržavati na krovu; povećajte razliku visina.");

    let purlins = 0;
    if (roofing === "sheet") {
      const zs = posts(z0 + sm / 2, z1 - sm / 2, PURLIN_SPAN);
      // Each purlin leans with the roof and lies with a whole side on the rafters: put roughly on
      // top of them first, then rolled and seated exactly.
      const yP = (z: number) => yAt(z) + r / 2 / cosA + sm / 2;
      const first = members.length;
      for (const z of zs) members.push(bar("Krov – podrožnice", "Podrožnica", smallCode, [0, yP(z), z], [L, yP(z), z]));
      members = leanPieces(
        members,
        zs.map((_, k) => first + k),
        ctx,
      );
      purlins = zs.length;
    }

    const roofArea = (L * rafterLen) / 1e6;
    const items: GeneratedItem[] = [
      { catalogCode: "ANKER_PLOCA", quantity: postCount },
      { catalogCode: "ANKER_M10", quantity: postCount * 4 + (wall ? Math.ceil(L / 600) + 1 : 0) },
      { catalogCode: "CEP_PROFIL", quantity: 2 * (rows.length + rafterXs.length + purlins) },
    ];
    if (roofing === "polycarbonate") {
      const across = Math.ceil(L / PC_W);
      items.push(
        { catalogCode: "POLIKARBONAT_10", quantity: across * Math.ceil(rafterLen / PC_L) },
        { catalogCode: "PC_SPOJNI_PROFIL", quantity: Math.ceil(((across + 1) * rafterLen) / 100) / 10 },
        { catalogCode: "PC_TERMO_VIJAK", quantity: rafterXs.length * Math.ceil(rafterLen / 500) },
      );
      notes.push(`Polikarbonat: ${across} tabli po širini, rezati na ${fmtMm(Math.min(rafterLen, PC_L))}; kanali niz nagib.`);
    } else if (roofing === "sheet") {
      items.push(
        { catalogCode: "TR_LIM", quantity: Math.ceil(roofArea * 1.1 * 10) / 10 },
        { catalogCode: "LIM_VIJAK", quantity: purlins * Math.ceil(L / 250) },
      );
      notes.push(`Trapezni lim: ${roofArea.toFixed(1)} m² krova + 10% za preklope, table dužine ${fmtMm(rafterLen)}.`);
    }
    if (roofing !== "none") notes.push("Oluk i olučna vertikala nisu uračunati.");

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx);
      items.push(...paintItems(paintArea));
    }

    // Setting out and standing the posts on site, lifting the beams, and laying the roof.
    const extra = 4 + (roofing === "none" ? 0 : roofArea * 0.25) + paintArea / 8;
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
