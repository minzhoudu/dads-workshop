import { faceSize } from "../geometry";
import type { MemberDraft } from "../types";
import { bar, bool, estimateLabor, fmtMm, leanPieces, num, paintField, paintItems, posts, spread, str, surfaceArea } from "./helpers";
import type { GeneratedItem, Generator } from "./types";

/** Largest wall field between two posts. */
const MAX_FIELD = 1200;
/** Largest span of the roof sheet between two purlins. */
const MAX_PURLIN = 700;
/** Gap around the door leaf in its opening. */
const DOOR_GAP = 10;

export const kennelGenerator: Generator = {
  key: "kennel",
  name: "Boks za psa",
  category: "Boksovi",
  description: "Boks od kvadratnih cevi sa ispunom od šipki ili mreže, vratima sa rezom i krovom od trapeznog lima.",
  fields: [
    { key: "length", label: "Dužina (front)", type: "number", unit: "mm", min: 1000, max: 6000, step: 10, default: 2000 },
    { key: "depth", label: "Dubina", type: "number", unit: "mm", min: 1000, max: 4000, step: 10, default: 2000 },
    { key: "height", label: "Visina (napred)", type: "number", unit: "mm", min: 1000, max: 2500, step: 10, default: 1800 },
    { key: "frameProfile", label: "Profil rama", type: "profile", default: "KV-40x40x1.8" },
    {
      key: "infill",
      label: "Ispuna zidova",
      type: "select",
      options: [
        { value: "bars", label: "Vertikalne šipke" },
        { value: "mesh", label: "Pocinkovana mreža" },
      ],
      default: "bars",
      help: "Mreža se kupuje u panelima i vari ili veže za ram; šipke su čvršće za veće pse.",
    },
    { key: "infillProfile", label: "Profil šipki", type: "profile", default: "KV-15x15x1.5" },
    { key: "maxGap", label: "Najveći razmak šipki", type: "number", unit: "mm", min: 30, max: 150, step: 5, default: 70 },
    { key: "doorWidth", label: "Širina vrata", type: "number", unit: "mm", min: 500, max: 1200, step: 10, default: 800 },
    { key: "roof", label: "Krov od trapeznog lima", type: "boolean", default: true },
    {
      key: "roofRise",
      label: "Zadnja strana viša za",
      type: "number",
      unit: "mm",
      min: 0,
      max: 600,
      step: 10,
      default: 150,
      help: "Nagib krova da voda otiče nazad.",
    },
    { key: "roofProfile", label: "Profil nosača krova", type: "profile", default: "KV-30x30x1.8" },
    { key: "backSheet", label: "Zadnji zid od lima (zaštita od vetra)", type: "boolean", default: true },
    { key: "feeder", label: "Okretna hranilica", type: "boolean", default: false },
    paintField,
  ],
  generate(params, ctx) {
    const L = num(params, "length");
    const D = num(params, "depth");
    const H = num(params, "height");
    const roof = bool(params, "roof");
    const Hb = H + num(params, "roofRise");
    const frameCode = str(params, "frameProfile");
    const infillCode = str(params, "infillProfile");
    const roofCode = str(params, "roofProfile");
    const bars = str(params, "infill") === "bars";
    const backSheet = bool(params, "backSheet");
    const maxGap = num(params, "maxGap");
    const f = faceSize(ctx.profile(frameCode));
    const s = faceSize(ctx.profile(infillCode));
    const doorW = Math.min(num(params, "doorWidth"), L - 3 * f - 300);
    const notes: string[] = [];
    let members: MemberDraft[] = [];

    /** The top of the frame at depth z: the front is H high, the back Hb. */
    const topAt = (z: number) => H + ((Hb - H) * (z - f / 2)) / (D - f);
    /** Where the underside of the top rail is at depth z (sloping side rails). */
    const railBottom = (z: number) => {
      const cos = (D - f) / Math.hypot(D - f, Hb - H);
      return topAt(z) - f / 2 - f / 2 / cos;
    };

    // Corner posts.
    const corner = (x: number, z: number, name: string) => bar("Ram", name, frameCode, [x, 0, z], [x, topAt(z), z]);
    members.push(
      corner(f / 2, f / 2, "Ugaoni stub napred"),
      corner(L - f / 2, f / 2, "Ugaoni stub napred"),
      corner(f / 2, D - f / 2, "Ugaoni stub pozadi"),
      corner(L - f / 2, D - f / 2, "Ugaoni stub pozadi"),
    );

    // Top rails, all four sides; the sides slope when the back is higher.
    members.push(
      bar("Ram", "Gornja prečka napred", frameCode, [f, H - f / 2, f / 2], [L - f, H - f / 2, f / 2]),
      bar("Ram", "Gornja prečka pozadi", frameCode, [f, Hb - f / 2, D - f / 2], [L - f, Hb - f / 2, D - f / 2]),
      bar("Ram", "Gornja bočna prečka", frameCode, [f / 2, topAt(f) - f / 2, f], [f / 2, topAt(D - f) - f / 2, D - f]),
      bar("Ram", "Gornja bočna prečka", frameCode, [L - f / 2, topAt(f) - f / 2, f], [L - f / 2, topAt(D - f) - f / 2, D - f]),
    );

    /** One wall along x at depth z, from x0 to x1 (inner faces of its end posts); infill unless sheet. */
    const wallX = (name: string, z: number, x0: number, x1: number, top: number, infill: boolean) => {
      members.push(bar(name, "Donja prečka", frameCode, [x0, f / 2, z], [x1, f / 2, z]));
      const ps = posts(x0 - f / 2, x1 + f / 2, MAX_FIELD);
      const inner = ps.slice(1, -1);
      for (const x of inner) members.push(bar(name, "Međustub", frameCode, [x, f, z], [x, top - f, z]));
      for (let k = 0; k < ps.length - 1; k++) {
        const a = ps[k] + f / 2;
        const b = ps[k + 1] - f / 2;
        if (infill && bars) for (const c of spread(b - a, s, maxGap).centers) members.push(bar(name, "Šipka", infillCode, [a + c, f, z], [a + c, top - f, z]));
        if (backSheet && !infill) members.push(bar(name, "Srednja prečka", frameCode, [a, (f + top - f) / 2, z], [b, (f + top - f) / 2, z]));
      }
    };
    /** One side wall along z at x, between the front and back posts. */
    const wallZ = (name: string, x: number) => {
      const z0 = f;
      const z1 = D - f;
      members.push(bar(name, "Donja prečka", frameCode, [x, f / 2, z0], [x, f / 2, z1]));
      const ps = posts(z0 - f / 2, z1 + f / 2, MAX_FIELD);
      for (const z of ps.slice(1, -1)) members.push(bar(name, "Međustub", frameCode, [x, f, z], [x, railBottom(z), z]));
      for (let k = 0; k < ps.length - 1; k++) {
        const a = ps[k] + f / 2;
        const b = ps[k + 1] - f / 2;
        if (bars) for (const c of spread(b - a, s, maxGap).centers) members.push(bar(name, "Šipka", infillCode, [x, f, a + c], [x, railBottom(a + c), a + c]));
      }
    };

    // Front: a closed field on the left, then the door between a door post and the right corner post.
    const doorPost = L - f - doorW - f / 2;
    members.push(bar("Front", "Stub vrata", frameCode, [doorPost, 0, f / 2], [doorPost, H - f, f / 2]));
    wallX("Front", f / 2, f, doorPost - f / 2, H, true);
    wallX("Zadnji zid", D - f / 2, f, L - f, Hb, !backSheet);
    wallZ("Levi zid", f / 2);
    wallZ("Desni zid", L - f / 2);

    // Door leaf, hung in the opening with a small gap all round.
    const dx0 = doorPost + f / 2 + DOOR_GAP;
    const dx1 = L - f - DOOR_GAP;
    const dy0 = 30;
    const dy1 = H - f - DOOR_GAP;
    const door: MemberDraft[] = [
      bar("Vrata", "Stub vrata (krilo)", frameCode, [dx0 + f / 2, dy0, f / 2], [dx0 + f / 2, dy1, f / 2]),
      bar("Vrata", "Stub vrata (krilo)", frameCode, [dx1 - f / 2, dy0, f / 2], [dx1 - f / 2, dy1, f / 2]),
      bar("Vrata", "Gornja prečka vrata", frameCode, [dx0 + f, dy1 - f / 2, f / 2], [dx1 - f, dy1 - f / 2, f / 2]),
      bar("Vrata", "Donja prečka vrata", frameCode, [dx0 + f, dy0 + f / 2, f / 2], [dx1 - f, dy0 + f / 2, f / 2]),
    ];
    members.push(...door);
    if (bars) {
      for (const c of spread(dx1 - dx0 - 2 * f, s, maxGap).centers) {
        members.push(bar("Vrata", "Šipka", infillCode, [dx0 + f + c, dy0 + f, f / 2], [dx0 + f + c, dy1 - f, f / 2]));
      }
    }
    notes.push(`Vrata: svetli otvor ${fmtMm(doorW)}, krilo ${fmtMm(dx1 - dx0)} × ${fmtMm(dy1 - dy0)}.`);
    if (bars) notes.push(`Šipke: svetli razmak najviše ${fmtMm(maxGap)}.`);

    // Roof: purlins across the side rails, leaning with the slope, under trapezoidal sheet.
    const items: GeneratedItem[] = [];
    let roofArea = 0;
    if (roof) {
      const r = faceSize(ctx.profile(roofCode));
      const first = members.length;
      // Every purlin lies on both side rails, so the first and last stay just inside the corner posts.
      const zs = posts(f + r, D - f - r, MAX_PURLIN);
      for (const z of zs) {
        const y = topAt(z) + r / 2;
        members.push(bar("Krov", "Nosač krova", roofCode, [0, y, z], [L, y, z]));
      }
      members = leanPieces(
        members,
        zs.map((_, k) => first + k),
        ctx,
      );
      roofArea = ((L + 200) * (Math.hypot(D, Hb - H) + 200)) / 1e6;
      items.push({ catalogCode: "TR_LIM", quantity: Math.ceil(roofArea * 10) / 10 }, { catalogCode: "LIM_VIJAK", quantity: Math.ceil(roofArea * 8) });
      notes.push(`Krov: trapezni lim ${roofArea.toFixed(2)} m² (sa prepustom 10 cm).`);
    }

    const wallArea = ((L + L) * H + 2 * D * H) / 1e6;
    if (!bars) {
      const mesh = wallArea - (backSheet ? (L * Hb) / 1e6 : 0);
      items.push({ catalogCode: "MREZA_BOKS", quantity: Math.ceil(mesh * 10) / 10 });
      notes.push(`Mreža: ${mesh.toFixed(2)} m² (zidovi i vrata).`);
    }
    let sheetArea = 0;
    if (backSheet) {
      sheetArea = (L * Hb) / 1e6;
      items.push({ catalogCode: "LIM_15_1000x2000", quantity: Math.ceil(sheetArea / 2) });
    }
    items.push(
      { catalogCode: "SARKA_NAVARNA", quantity: 2 },
      { catalogCode: "REZA_BOKS", quantity: 1 },
      { catalogCode: "ANKER_M10", quantity: 6 },
      { catalogCode: "CEP_PROFIL", quantity: roof ? 0 : 4 },
    );
    if (bool(params, "feeder")) items.push({ catalogCode: "HRANILICA_OKRETNA", quantity: 1 });

    let paintArea = 0;
    if (bool(params, "paint")) {
      paintArea = surfaceArea(members, ctx) + 2 * sheetArea;
      items.push(...paintItems(paintArea));
    }
    const extra = 1 + (roof ? 1.5 : 0) + (bars ? 0 : 2) + (backSheet ? 1 : 0) + paintArea / 8;
    // Under a sloping rail every side bar has its own length, but they are cut one after another
    // against the rail, not each as a separate setup: count them as pieces, not as distinct cuts.
    const sloped = (m: MemberDraft) => /zid$/.test(m.group) && m.group !== "Zadnji zid" && m.label === "Šipka";
    const sideBars = members.filter(sloped).length;
    const laborHours = estimateLabor(
      members.filter((m) => !sloped(m)),
      extra + 0.5 + sideBars * 0.15,
    );
    return { members, items: items.filter((i) => i.quantity > 0), laborHours, notes };
  },
};
