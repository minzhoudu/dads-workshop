import type { ProfileKind, Params } from "@/lib/types";

interface ProfileSeed {
  code: string;
  name: string;
  kind: ProfileKind;
  widthMm: number;
  heightMm: number;
  thicknessMm: number;
  weightKgPerM: number;
  pricePerKg: number;
  sourceUrl?: string;
  priceSource?: "estimate" | "shop";
  priceUpdatedAt?: Date;
}

const SHOP = "https://www.celiksoko.rs/product/";
/** When the shop prices below were read. */
const SHOP_PRICES_DATE = new Date("2026-12-01T00:00:00Z");
/** "1.8" → "18", as in the shop's product slugs. */
const slugNum = (v: number) => String(v).replace(".", "");

/** Bar weight and price per 6 m bar, from the Čelik Soko web shop (celiksoko.rs), Dec 2026. */
const shopBars: [ProfileKind, number, number, number, number, number][] = [
  ["square_tube", 15, 15, 1.5, 4.5, 648],
  ["square_tube", 20, 20, 1.8, 6.5, 936],
  ["square_tube", 25, 25, 1.8, 9, 1296],
  ["square_tube", 30, 30, 1.8, 10.2, 1496],
  ["square_tube", 30, 30, 2.8, 16, 2304],
  ["square_tube", 40, 40, 1.8, 13.5, 1944],
  ["square_tube", 40, 40, 2.8, 21, 3024],
  ["square_tube", 50, 50, 1.8, 17, 2448],
  ["square_tube", 60, 60, 1.8, 21, 3024],
  ["square_tube", 80, 80, 2, 30, 4320],
  ["square_tube", 80, 80, 3, 46, 6624],
  ["square_tube", 100, 100, 3.8, 69.5, 10008],
  ["rect_tube", 30, 20, 1.8, 9.5, 1296],
  ["rect_tube", 40, 20, 1.8, 10.2, 1468],
  ["rect_tube", 40, 30, 1.8, 12, 1728],
  ["rect_tube", 50, 30, 1.8, 13.5, 1944],
  ["rect_tube", 60, 20, 1.5, 13.5, 2016],
  ["rect_tube", 60, 40, 1.8, 17, 2448],
  ["rect_tube", 60, 40, 2.8, 26, 3744],
  ["rect_tube", 80, 40, 1.8, 20.5, 2952],
  ["rect_tube", 80, 60, 2.8, 36.5, 5256],
  ["rect_tube", 100, 20, 1.8, 20, 2880],
  ["rect_tube", 100, 40, 3, 35, 5040],
];

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export const profileSeeds: ProfileSeed[] = [
  ...shopBars.map(([kind, w, h, t, kg, price]) => ({
    code: `${kind === "square_tube" ? "KV" : "PR"}-${w}x${h}x${t}`,
    name: `${kind === "square_tube" ? "Kvadratna" : "Pravougaona"} cev ${w}×${h}×${String(t).replace(".", ",")}`,
    kind,
    widthMm: w,
    heightMm: h,
    thicknessMm: t,
    weightKgPerM: r3(kg / 6),
    pricePerKg: r3(price / kg),
    sourceUrl: `${SHOP}${kind === "square_tube" ? "kvadratni" : "pravokutni"}-profil-${w}-x-${h}-mm-${slugNum(t)}-mm-6-m`,
    priceSource: "shop" as const,
    priceUpdatedAt: SHOP_PRICES_DATE,
  })),
  // Theoretical weights (steel 7,85 kg/dm³) at an estimated ~150 din/kg. The shop sells the
  // flat and square bars, so "Povuci cene" replaces those estimates with real prices.
  { code: "OC-42.4x2", name: "Okrugla cev Ø42,4×2", kind: "round_tube", widthMm: 42.4, heightMm: 42.4, thicknessMm: 2, weightKgPerM: 1.993, pricePerKg: 150 },
  { code: "OC-33.7x2", name: "Okrugla cev Ø33,7×2", kind: "round_tube", widthMm: 33.7, heightMm: 33.7, thicknessMm: 2, weightKgPerM: 1.563, pricePerKg: 150 },
  { code: "L-40x40x4", name: "Ugaonik L 40×40×4", kind: "angle", widthMm: 40, heightMm: 40, thicknessMm: 4, weightKgPerM: 2.42, pricePerKg: 150 },
  { code: "L-50x50x5", name: "Ugaonik L 50×50×5", kind: "angle", widthMm: 50, heightMm: 50, thicknessMm: 5, weightKgPerM: 3.77, pricePerKg: 150 },
  { code: "PL-30x5", name: "Pljosnato gvožđe 30×5", kind: "flat_bar", widthMm: 30, heightMm: 5, thicknessMm: 5, weightKgPerM: 1.178, pricePerKg: 150, sourceUrl: `${SHOP}flah-pljosnati-elik-30x5mm-6-m` },
  { code: "PL-40x5", name: "Pljosnato gvožđe 40×5", kind: "flat_bar", widthMm: 40, heightMm: 5, thicknessMm: 5, weightKgPerM: 1.57, pricePerKg: 150, sourceUrl: `${SHOP}flah-pljosnati-elik-40x5mm-6-m` },
  { code: "OK-12", name: "Okruglo gvožđe Ø12", kind: "round_bar", widthMm: 12, heightMm: 12, thicknessMm: 12, weightKgPerM: 0.888, pricePerKg: 150 },
  { code: "KVS-12", name: "Kvadratno gvožđe 12×12", kind: "square_bar", widthMm: 12, heightMm: 12, thicknessMm: 12, weightKgPerM: 1.13, pricePerKg: 150, sourceUrl: `${SHOP}firiket-kvadratni-elik-12x12mm-6-m` },
];

/** Approximate retail prices in RSD; meant to be adjusted in the catalog. */
export const catalogSeeds = [
  { code: "SARKA", name: "Šarka za kapiju sa ležajem Ø20", category: "Okov", unit: "kom", unitPrice: 700 },
  { code: "BRAVA_KAPIJA", name: "Brava za kapiju (za profil 40 mm)", category: "Okov", unit: "kom", unitPrice: 2600 },
  { code: "KVAKA_SET", name: "Kvaka sa rozetnom (set)", category: "Okov", unit: "set", unitPrice: 1800 },
  { code: "REZA_PODNA", name: "Podna reza za dvokrilnu kapiju", category: "Okov", unit: "kom", unitPrice: 950 },
  { code: "GRANICNIK", name: "Podni graničnik za kapiju", category: "Okov", unit: "kom", unitPrice: 600 },
  { code: "KAPA_STUB_60", name: "Kapa za stub 60×60", category: "Okov", unit: "kom", unitPrice: 120 },
  { code: "CEP_PROFIL", name: "Plastični čep za profil", category: "Okov", unit: "kom", unitPrice: 25 },
  { code: "ANKER_PLOCA", name: "Ankerska ploča 120×120×8 sa 4 rupe", category: "Okov", unit: "kom", unitPrice: 450 },
  { code: "ANKER_M10", name: "Anker M10", category: "Okov", unit: "kom", unitPrice: 120 },
  { code: "NOZICA_PODESIVA", name: "Podesiva nožica M8", category: "Okov", unit: "kom", unitPrice: 90 },
  { code: "USICA_PLOCA", name: "Ušica za pričvršćivanje ploče", category: "Okov", unit: "kom", unitPrice: 40 },
  { code: "OSOVINA_750", name: "Osovina 750 kg sa gumenim torzionim elementima", category: "Prikolice", unit: "kom", unitPrice: 26000 },
  { code: "TOCAK_13", name: "Točak 155/70 R13 sa felnom", category: "Prikolice", unit: "kom", unitPrice: 8800 },
  { code: "SPOJNICA_750", name: "Spojnica (glava) Ø50 do 750 kg", category: "Prikolice", unit: "kom", unitPrice: 4200 },
  { code: "POTPORNI_TOCAK", name: "Potporni točak sa držačem", category: "Prikolice", unit: "kom", unitPrice: 3600 },
  { code: "SVETLA_KOMPLET", name: "Svetla sa kablom i utičnicom 7-pin (komplet)", category: "Prikolice", unit: "set", unitPrice: 4800 },
  { code: "BLATOBRAN_PAR", name: "Blatobrani za točak 13\" (par)", category: "Prikolice", unit: "par", unitPrice: 4200 },
  { code: "TROUGAO_PAR", name: "Reflektujući trouglovi (par)", category: "Prikolice", unit: "par", unitPrice: 450 },
  { code: "LIM_2_1000x2000", name: "Crni lim 2 mm, tabla 1000×2000", category: "Lim", unit: "tabla", unitPrice: 4550 },
  { code: "LIM_15_1000x2000", name: "Crni lim 1,5 mm, tabla 1000×2000", category: "Lim", unit: "tabla", unitPrice: 3420 },
  { code: "PRIMER_075", name: "Osnovna antikorozivna boja 0,75 L", category: "Farba", unit: "kom", unitPrice: 1100 },
  { code: "FARBA_075", name: "Završna boja za metal 0,75 L", category: "Farba", unit: "kom", unitPrice: 1450 },
  { code: "RAZREDJIVAC_1L", name: "Razređivač 1 L", category: "Farba", unit: "kom", unitPrice: 450 },
];

export const settingsSeed = { currency: "RSD", laborRate: 2000, overheadPct: 10, markupPct: 20, kerfMm: 3 };

export interface TemplateSeed {
  name: string;
  description: string;
  category: string;
  generator: string;
  params: Params;
}

export const templateSeeds: TemplateSeed[] = [
  {
    name: "Pešačka kapija 100×200",
    description: "Jednokrilna kapija za ulaz u dvorište, ram 40×40, vertikalne šipke 20×20.",
    category: "Kapije",
    generator: "gate",
    params: { width: 1000, height: 2000, leaves: "1", frameProfile: "KV-40x40x1.8", infill: "vertical", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true },
  },
  {
    name: "Dvokrilna dvorišna kapija 350×160",
    description: "Klasična kapija za kolski ulaz, ram 60×40, vertikalne šipke 20×20 i srednja prečka.",
    category: "Kapije",
    generator: "gate",
    params: { width: 3500, height: 1600, leaves: "2", leafGap: 10, frameProfile: "PR-60x40x2.8", infill: "vertical", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true },
  },
  {
    name: "Moderna kapija sa horizontalnim letvama 400×180",
    description: "Dvokrilna kapija sa gustim horizontalnim letvama 60×20 (razmak ~20 mm) za privatnost.",
    category: "Kapije",
    generator: "gate",
    params: { width: 4000, height: 1800, leaves: "2", leafGap: 10, frameProfile: "PR-60x40x2.8", infill: "horizontal", infillProfile: "PR-60x20x1.5", maxGap: 20, middleRail: false },
  },
  {
    name: "Kapija sa limenom ispunom 300×180",
    description: "Dvokrilna puna kapija: ram 60×40 obložen limom 1,5 mm.",
    category: "Kapije",
    generator: "gate",
    params: { width: 3000, height: 1800, leaves: "2", leafGap: 10, frameProfile: "PR-60x40x2.8", infill: "sheet", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true },
  },
  {
    name: "Dvorišna ograda sa šipkama – 10 m",
    description: "Stubovi 60×60 u betonu, prečke 40×20, vertikalne šipke 20×20 na 100 mm.",
    category: "Ograde",
    generator: "fence",
    params: { length: 10000, height: 1200, maxSpan: 2000, embed: 500, postProfile: "KV-60x60x1.8", infill: "vertical", railProfile: "PR-40x20x1.8", infillProfile: "KV-20x20x1.8", maxGap: 100 },
  },
  {
    name: "Moderna ograda sa letvama – 6 m",
    description: "Horizontalne letve 60×20 između stubova 60×60, visina 150 cm, stubovi na ankersku ploču.",
    category: "Ograde",
    generator: "fence",
    params: { length: 6000, height: 1500, maxSpan: 1800, embed: 0, postProfile: "KV-60x60x1.8", infill: "horizontal", railProfile: "PR-40x20x1.8", infillProfile: "PR-60x20x1.5", maxGap: 30 },
  },
  {
    name: "Ograda za terasu 4 m",
    description: "Visina 100 cm, stubovi 40×40 na ankerskim pločama, stubići 15×15 na najviše 110 mm.",
    category: "Rukohvati",
    generator: "railing",
    params: { length: 4000, rise: 0, height: 1000, maxSpan: 1200, postProfile: "KV-40x40x2.8", handrailProfile: "PR-40x20x1.8", railProfile: "PR-40x20x1.8", balusterProfile: "KV-15x15x1.5", maxGap: 110, mount: "plate" },
  },
  {
    name: "Ograda za stepenište (3 m, uspon 1,75 m)",
    description: "Kosa ograda za unutrašnje stepenište, bočna montaža na čelo stepenica.",
    category: "Rukohvati",
    generator: "railing",
    params: { length: 3000, rise: 1750, height: 900, maxSpan: 1100, postProfile: "KV-40x40x2.8", handrailProfile: "PR-40x20x1.8", railProfile: "PR-40x20x1.8", balusterProfile: "KV-15x15x1.5", maxGap: 110, mount: "side" },
  },
  {
    name: "Ram za trpezarijski sto 180×90",
    description: "Industrijski ram: noge 60×60, okvir 40×40, za ploču debljine ~30 mm (ukupna visina 75 cm).",
    category: "Stolovi",
    generator: "table_frame",
    params: { length: 1800, width: 900, height: 720, legProfile: "KV-60x60x1.8", apronProfile: "KV-40x40x1.8", stretchers: false, stretcherHeight: 150 },
  },
  {
    name: "Ram za radni sto 150×70 sa ukrutama",
    description: "Čvrst radni sto za radionicu: noge 50×50, okvir i H-ukrute 40×40, visina 85 cm.",
    category: "Stolovi",
    generator: "table_frame",
    params: { length: 1500, width: 700, height: 850, legProfile: "KV-50x50x1.8", apronProfile: "KV-40x40x1.8", stretchers: true, stretcherHeight: 150 },
  },
  {
    name: "Ram za klub sto 110×60",
    description: "Nizak sto za dnevnu sobu, noge i okvir 40×40.",
    category: "Stolovi",
    generator: "table_frame",
    params: { length: 1100, width: 600, height: 420, legProfile: "KV-40x40x1.8", apronProfile: "KV-40x40x1.8", stretchers: false, stretcherHeight: 120 },
  },
  {
    name: "O noge za trpezarijski sto (par)",
    description: "Zatvorene noge 72×71 cm od profila 80×40 – najprodavaniji oblik za drvene ploče.",
    category: "Stolovi",
    generator: "table_legs",
    params: { width: 720, height: 710, shape: "O", profile: "PR-80x40x1.8", spacing: 1600, sets: 1 },
  },
  {
    name: "U noge za klub sto (par)",
    description: "Niske noge obrnutog U oblika 50×40 cm od profila 60×20.",
    category: "Stolovi",
    generator: "table_legs",
    params: { width: 500, height: 400, shape: "U", profile: "PR-60x20x1.5", spacing: 900, sets: 1 },
  },
  {
    name: "Auto prikolica 750 kg – sanduk 200×125",
    description: "Laka prikolica: ram 60×40×2,8, poprečni 40×40×2,8, V-rudo 80×60, stranice 35 cm od lima 1,5 mm.",
    category: "Prikolice",
    generator: "trailer",
    params: { length: 2000, width: 1250, sideHeight: 350, drawbarLength: 1100, frameProfile: "PR-60x40x2.8", crossProfile: "KV-40x40x2.8", crossMaxSpacing: 500, drawbarProfile: "PR-80x60x2.8", sideProfile: "KV-30x30x1.8" },
  },
  {
    name: "Auto prikolica 750 kg – sanduk 230×130",
    description: "Veći sanduk za građevinski materijal i baštu, stranice 40 cm.",
    category: "Prikolice",
    generator: "trailer",
    params: { length: 2300, width: 1300, sideHeight: 400, drawbarLength: 1200, frameProfile: "PR-60x40x2.8", crossProfile: "KV-40x40x2.8", crossMaxSpacing: 500, drawbarProfile: "PR-80x60x2.8", sideProfile: "KV-30x30x1.8" },
  },
];
