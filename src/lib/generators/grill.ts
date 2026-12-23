import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, num, paintField, paintItems, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Size of one stainless grill grate from the catalog. */
const GRATE = { l: 600, w: 400 };

export const grillGenerator: Generator = {
  key: "grill",
  name: "Ražanj i roštilj",
  category: "Roštilji",
  description: "Postolje na četiri noge sa ložištem od lima 3 mm: za ražanj (nosači sa urezima i motor), za roštilj (rešetke) ili oboje.",
  fields: [
    {
      key: "kind",
      label: "Vrsta",
      type: "select",
      options: [
        { value: "spit", label: "Ražanj" },
        { value: "grill", label: "Roštilj" },
        { value: "both", label: "Ražanj i roštilj" },
      ],
      default: "both",
    },
    {
      key: "length",
      label: "Dužina ložišta",
      type: "number",
      unit: "mm",
      min: 500,
      max: 2500,
      step: 10,
      default: 1200,
      help: "Za jagnje ~1200 mm, za prase ~1400 mm.",
    },
    { key: "width", label: "Širina ložišta", type: "number", unit: "mm", min: 300, max: 1000, step: 10, default: 500 },
    { key: "height", label: "Visina ivice ložišta", type: "number", unit: "mm", min: 400, max: 1100, step: 10, default: 800 },
    { key: "boxDepth", label: "Dubina ložišta", type: "number", unit: "mm", min: 100, max: 400, step: 10, default: 200 },
    {
      key: "spitHeight",
      label: "Visina nosača ražnja iznad ivice",
      type: "number",
      unit: "mm",
      min: 200,
      max: 900,
      step: 10,
      default: 500,
      help: "Na nosačima se urežu 3–4 useka, da ražanj može da se spusti bliže žaru.",
    },
    { key: "legProfile", label: "Profil nogu", type: "profile", default: "KV-40x40x1.8" },
    { key: "frameProfile", label: "Profil rama", type: "profile", default: "KV-30x30x1.8" },
    { key: "spitProfile", label: "Profil nosača ražnja", type: "profile", default: "PL-40x5" },
    { key: "shelf", label: "Donja polica za drva i ugalj", type: "boolean", default: true },
    { key: "shelfHeight", label: "Visina donje police", type: "number", unit: "mm", min: 100, max: 500, step: 10, default: 200 },
    { key: "motor", label: "Motor za ražanj", type: "boolean", default: true },
    paintField,
  ],
  generate(params, ctx) {
    const kind = str(params, "kind");
    const spit = kind !== "grill";
    const grill = kind !== "spit";
    const L = num(params, "length");
    const W = num(params, "width");
    const H = num(params, "height");
    const boxDepth = num(params, "boxDepth");
    const legCode = str(params, "legProfile");
    const frameCode = str(params, "frameProfile");
    const spitCode = str(params, "spitProfile");
    const l = faceSize(ctx.profile(legCode));
    const a = faceSize(ctx.profile(frameCode));
    const members: MemberDraft[] = [];
    const notes: string[] = [];

    let n = 1;
    for (const x of [l / 2, L - l / 2]) for (const z of [l / 2, W - l / 2]) members.push(bar("Postolje", `Noga ${n++}`, legCode, [x, 0, z], [x, H, z]));

    /** A frame between the legs, its top at `top`. */
    const frame = (group: string, top: number) => {
      const y = top - a / 2;
      members.push(
        bar(group, "Duža strana", frameCode, [l, y, a / 2], [L - l, y, a / 2]),
        bar(group, "Duža strana", frameCode, [l, y, W - a / 2], [L - l, y, W - a / 2]),
        bar(group, "Kraća strana", frameCode, [a / 2, y, l], [a / 2, y, W - l]),
        bar(group, "Kraća strana", frameCode, [L - a / 2, y, l], [L - a / 2, y, W - l]),
      );
    };
    frame("Ram ložišta", H);
    const shelf = bool(params, "shelf");
    const shelfH = num(params, "shelfHeight");
    if (shelf) frame("Donja polica", shelfH);

    if (spit) {
      // Uprights standing on the short sides of the firebox frame, the spit lies in their notches.
      const sh = num(params, "spitHeight");
      for (const x of [a / 2, L - a / 2]) members.push(bar("Ražanj", "Nosač ražnja", spitCode, [x, H, W / 2], [x, H + sh, W / 2]));
      notes.push(`Nosači ražnja: ${fmtMm(sh)} iznad ivice, useci na ~${fmtMm(sh - 50)}, ${fmtMm(sh - 170)} i ${fmtMm(sh - 290)}.`);
    }

    // Firebox: a tray of 3 mm sheet hung inside the frame (bottom and four sides).
    const boxArea = (L * W + 2 * (L + W) * boxDepth) / 1e6;
    const items: GeneratedItem[] = [{ catalogCode: "LIM_3_1250x2500", quantity: Math.ceil(boxArea / 3.125) }];
    notes.push(`Ložište: lim 3 mm, dno ${fmtMm(L - 2 * a)} × ${fmtMm(W - 2 * a)}, stranice ${fmtMm(boxDepth)} (${boxArea.toFixed(2)} m²).`);
    if (spit) {
      items.push({ catalogCode: "RAZANJ_INOX", quantity: 1 });
      if (bool(params, "motor")) items.push({ catalogCode: "MOTOR_RAZANJ", quantity: 1 });
    }
    if (grill) {
      const grates = Math.max(1, Math.floor((L - 2 * a) / GRATE.l)) * Math.max(1, Math.floor((W - 2 * a) / GRATE.w));
      items.push({ catalogCode: "RESETKA_ROSTILJ", quantity: grates });
      notes.push(`Rešetke ${GRATE.l}×${GRATE.w}: ${grates} kom, leže na ušicama zavarenim u ložište.`);
    }
    let shelfArea = 0;
    if (shelf) {
      shelfArea = (L * W) / 1e6;
      items.push({ catalogCode: "LIM_2_1000x2000", quantity: Math.ceil(shelfArea / 2) });
    }
    items.push({ catalogCode: "CEP_PROFIL", quantity: 4 });

    let paintArea = 0;
    if (bool(params, "paint")) {
      // Heat-proof paint only outside the firebox; the inside is left bare.
      paintArea = surfaceArea(members, ctx) + boxArea + 2 * shelfArea;
      items.push(...paintItems(paintArea));
      notes.push("Ložište se spolja farba vatrostalnom bojom; unutra ostaje golo.");
    }
    // Cutting and welding the firebox tray, and the notches in the uprights.
    const extra = 2.5 + (spit ? 0.5 : 0) + (shelf ? 0.5 : 0) + paintArea / 8;
    return { members, items, laborHours: estimateLabor(members, extra), notes };
  },
};
