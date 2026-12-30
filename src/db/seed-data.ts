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
  { code: "LIM_3_1250x2500", name: "Crni lim 3 mm, tabla 1250×2500", category: "Lim", unit: "tabla", unitPrice: 10300 },
  { code: "SPER_VODO_15", name: "Vodootporna šperploča (blažujka) 15 mm, tabla 1250×2500", category: "Ploče", unit: "tabla", unitPrice: 8200 },
  { code: "OSB_15", name: "OSB ploča 15 mm, tabla 1250×2500", category: "Ploče", unit: "tabla", unitPrice: 2900 },
  { code: "KOLICA_SAMONOSECA", name: "Kolica sa točkićima za samonoseću kapiju", category: "Klizne kapije", unit: "kom", unitPrice: 6500 },
  { code: "VODILICA_SAMONOSECA", name: "Vodilica (C profil) za samonoseću kapiju", category: "Klizne kapije", unit: "m", unitPrice: 2200 },
  { code: "ZAVRSNI_TOCAK", name: "Završni točkić za vodilicu", category: "Klizne kapije", unit: "kom", unitPrice: 1500 },
  { code: "SINA_KLIZNA", name: "Šina za kliznu kapiju (za ugradnju u pod)", category: "Klizne kapije", unit: "m", unitPrice: 650 },
  { code: "TOCAK_KLIZNA", name: "Točak Ø100 sa ležajem za kliznu kapiju", category: "Klizne kapije", unit: "kom", unitPrice: 1600 },
  { code: "GORNJA_VODJICA", name: "Gornja vođica sa najlonskim točkićima", category: "Klizne kapije", unit: "kom", unitPrice: 1400 },
  { code: "PRIHVATNIK_KLIZNA", name: "Prihvatnik (hvatač) za kliznu kapiju", category: "Klizne kapije", unit: "kom", unitPrice: 1500 },
  { code: "ZUPCASTA_LETVA", name: "Zupčasta letva za motor", category: "Klizne kapije", unit: "m", unitPrice: 900 },
  { code: "KOVANI_UKRAS", name: "Kovani ukrasni element (list, spirala)", category: "Okov", unit: "kom", unitPrice: 250 },
  { code: "POLIKARBONAT_10", name: "Polikarbonat 10 mm, tabla 2100×6000", category: "Krov", unit: "tabla", unitPrice: 14000 },
  { code: "PC_SPOJNI_PROFIL", name: "Alu spojni profil za polikarbonat", category: "Krov", unit: "m", unitPrice: 650 },
  { code: "PC_TERMO_VIJAK", name: "Termo podloška sa vijkom za polikarbonat", category: "Krov", unit: "kom", unitPrice: 35 },
  { code: "TR_LIM", name: "Trapezni lim 0,5 mm, plastificiran", category: "Krov", unit: "m²", unitPrice: 1100 },
  { code: "LIM_VIJAK", name: "Samourezni vijak za lim sa gumicom", category: "Krov", unit: "kom", unitPrice: 10 },
  { code: "LIM_REBRASTI_4", name: "Rebrasti lim 4/6 mm, tabla 1000×2000", category: "Lim", unit: "tabla", unitPrice: 12500 },
  { code: "MREZA_BOKS", name: "Pocinkovana zavarena mreža 50×50×3 mm", category: "Boksovi", unit: "m²", unitPrice: 950 },
  { code: "SARKA_NAVARNA", name: "Navarna šarka Ø16 za vrata boksa", category: "Okov", unit: "kom", unitPrice: 180 },
  { code: "REZA_BOKS", name: "Reza sa ušicom za katanac", category: "Okov", unit: "kom", unitPrice: 450 },
  { code: "HRANILICA_OKRETNA", name: "Okretna hranilica sa 2 inox činije", category: "Boksovi", unit: "kom", unitPrice: 3200 },
  { code: "POLICA_DRVO", name: "Drvena polica (daska) 1000×250×20 mm", category: "Ploče", unit: "kom", unitPrice: 1200 },
  { code: "PLOCA_BUKVA_40", name: "Bukova lepljena ploča 40 mm", category: "Ploče", unit: "m²", unitPrice: 9500 },
  { code: "PERFO_TABLA", name: "Perforirana tabla za alat (lim)", category: "Ploče", unit: "m²", unitPrice: 3500 },
  { code: "SEDISTE_DRVO", name: "Drveno sedište za stolicu 35×35 cm", category: "Ploče", unit: "kom", unitPrice: 1500 },
  { code: "STEGA_125", name: "Stega (menghela) 125 mm", category: "Alat", unit: "kom", unitPrice: 7500 },
  { code: "RAZANJ_INOX", name: "Ražanj Ø16 inox sa 2 viljuške, 140 cm", category: "Roštilji", unit: "kom", unitPrice: 3500 },
  { code: "MOTOR_RAZANJ", name: "Motor za ražanj 220 V, do 50 kg", category: "Roštilji", unit: "kom", unitPrice: 6500 },
  { code: "RESETKA_ROSTILJ", name: "Inox rešetka za roštilj 600×400", category: "Roštilji", unit: "kom", unitPrice: 2800 },
  { code: "PRIMER_075", name: "Osnovna antikorozivna boja 0,75 L", category: "Farba", unit: "kom", unitPrice: 1100 },
  { code: "FARBA_075", name: "Završna boja za metal 0,75 L", category: "Farba", unit: "kom", unitPrice: 1450 },
  { code: "RAZREDJIVAC_1L", name: "Razređivač 1 L", category: "Farba", unit: "kom", unitPrice: 450 },
];

export const settingsSeed = { currency: "RSD" as const, laborRate: 2000, overheadPct: 10, markupPct: 20, kerfMm: 3 };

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
    name: "Samonoseća klizna kapija 400×160",
    description: "Klizna kapija bez šine: rep iza otvora, ram 60×40, vertikalne šipke 20×20, stubovi 80×80 sa vođicom i prihvatnikom.",
    category: "Kapije",
    generator: "sliding_gate",
    params: { width: 4000, height: 1600, kind: "cantilever", frameProfile: "PR-60x40x2.8", infill: "vertical", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true, posts: true, postProfile: "KV-80x80x3", rack: false, corners: "butt", paint: true },
  },
  {
    name: "Moderna klizna kapija sa letvama 500×180 (za motor)",
    description: "Samonoseća klizna kapija sa gustim horizontalnim letvama 60×20 i zupčastom letvom za motor.",
    category: "Kapije",
    generator: "sliding_gate",
    params: { width: 5000, height: 1800, kind: "cantilever", frameProfile: "PR-60x40x2.8", infill: "horizontal", infillProfile: "PR-60x20x1.5", maxGap: 20, middleRail: false, posts: true, postProfile: "KV-80x80x3", rack: true, corners: "miter", paint: true },
  },
  {
    name: "Klizna kapija na šini 350×150",
    description: "Kapija na točkovima koji idu po šini u podu – kraće krilo, bez repa. Ram 60×40, vertikalne šipke 20×20.",
    category: "Kapije",
    generator: "sliding_gate",
    params: { width: 3500, height: 1500, kind: "rail", frameProfile: "PR-60x40x2.8", infill: "vertical", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true, posts: true, postProfile: "KV-80x80x3", rack: false, corners: "butt", paint: true },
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
    name: "Rešetka za prozor 100×120",
    description: "Zaštitna rešetka: ram 20×20, puno kvadratno gvožđe 12×12 na najviše 120 mm, ušice za ankere u zid.",
    category: "Rešetke",
    generator: "window_grille",
    params: { width: 1000, height: 1200, count: 1, frameProfile: "KV-20x20x1.8", pattern: "vertical", barProfile: "KVS-12", maxGap: 120, decor: false, lugs: true, corners: "butt", paint: true },
  },
  {
    name: "Rešetke za podrumske prozore 80×50 (4 kom)",
    description: "Četiri iste rešetke u obliku mreže od kvadratnog gvožđa 12×12 – za podrumske i niske prozore.",
    category: "Rešetke",
    generator: "window_grille",
    params: { width: 800, height: 500, count: 4, frameProfile: "KV-20x20x1.8", pattern: "grid", barProfile: "KVS-12", maxGap: 120, decor: false, lugs: true, corners: "butt", paint: true },
  },
  {
    name: "Kovana rešetka sa ukrasima 120×140",
    description: "Rešetka sa kovanim ukrasom na svakoj šipki, ram 25×25 u gerung.",
    category: "Rešetke",
    generator: "window_grille",
    params: { width: 1200, height: 1400, count: 1, frameProfile: "KV-25x25x1.8", pattern: "vertical", barProfile: "KVS-12", maxGap: 110, decor: true, lugs: true, corners: "miter", paint: true },
  },
  {
    name: "Metalne stepenice sa drvenim gazištima (visina 270 cm)",
    description: "Unutrašnje jednokrake stepenice širine 90 cm: obrazi 100×40, ram od ugaonika za drvena gazišta 40 mm.",
    category: "Stepenice",
    generator: "stairs",
    params: { rise: 2700, width: 900, going: 270, targetRise: 175, stringerProfile: "PR-100x40x3", tread: "wood", treadProfile: "L-40x40x4", paint: true },
  },
  {
    name: "Spoljne stepenice od rebrastog lima (visina 120 cm)",
    description: "Kratke spoljne stepenice širine 100 cm sa gazištima od rebrastog lima, npr. za ulaz u kuću ili radionicu.",
    category: "Stepenice",
    generator: "stairs",
    params: { rise: 1200, width: 1000, going: 280, targetRise: 170, stringerProfile: "PR-100x40x3", tread: "plate", treadProfile: "L-40x40x4", paint: true },
  },
  {
    name: "Nadstrešnica za auto 5×3 m (polikarbonat)",
    description: "Slobodnostojeća nadstrešnica: 6 stubova 80×80, grede 80×80, rogovi 50×50, krov od polikarbonata 10 mm.",
    category: "Nadstrešnice",
    generator: "carport",
    params: { length: 5000, depth: 3000, heightLow: 2200, heightHigh: 2450, mount: "free", postProfile: "KV-80x80x3", maxSpan: 3000, beamProfile: "KV-80x80x3", rafterProfile: "KV-50x50x1.8", rafterSpacing: 1050, overhang: 200, roofing: "polycarbonate", braces: true, smallProfile: "KV-40x40x1.8", paint: true },
  },
  {
    name: "Nadstrešnica za terasu uz kuću 4×3 m",
    description: "Zadnja greda ankerisana u zid, napred stubovi 80×80, pokrivka od trapeznog lima na podrožnicama.",
    category: "Nadstrešnice",
    generator: "carport",
    params: { length: 4000, depth: 3000, heightLow: 2300, heightHigh: 2600, mount: "wall", postProfile: "KV-80x80x3", maxSpan: 3000, beamProfile: "KV-80x80x3", rafterProfile: "KV-50x50x1.8", rafterSpacing: 1000, overhang: 200, roofing: "sheet", braces: true, smallProfile: "KV-40x40x1.8", paint: true },
  },
  {
    name: "Pergola 4×3 m",
    description: "Pergola bez pokrivke, za lozu ili platno: stubovi i grede 60×60, rogovi 40×40 na 600 mm.",
    category: "Nadstrešnice",
    generator: "carport",
    params: { length: 4000, depth: 3000, heightLow: 2400, heightHigh: 2400, mount: "free", postProfile: "KV-60x60x1.8", maxSpan: 4000, beamProfile: "KV-60x60x1.8", rafterProfile: "KV-40x40x1.8", rafterSpacing: 600, overhang: 300, roofing: "none", braces: true, smallProfile: "KV-40x40x1.8", paint: true },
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
  {
    name: "Klizna + pešačka kapija 400 + 100 cm (set)",
    description: "Samonoseća klizna kapija i pešačka kapija pored nje, isti ram 60×40 i vertikalne šipke 20×20, tri stuba 80×80.",
    category: "Kapije",
    generator: "gate_set",
    params: { width: 4000, height: 1600, pedestrianWidth: 1000, kind: "cantilever", frameProfile: "PR-60x40x2.8", infill: "vertical", infillProfile: "KV-20x20x1.8", maxGap: 100, middleRail: true, postProfile: "KV-80x80x3", rack: false, corners: "butt", paint: true },
  },
  {
    name: "Moderni set kapija sa letvama 450 + 100 cm",
    description: "Klizna kapija za motor i pešačka kapija sa gustim horizontalnim letvama 60×20, uglovi u gerung.",
    category: "Kapije",
    generator: "gate_set",
    params: { width: 4500, height: 1800, pedestrianWidth: 1000, kind: "cantilever", frameProfile: "PR-60x40x2.8", infill: "horizontal", infillProfile: "PR-60x20x1.5", maxGap: 20, middleRail: false, postProfile: "KV-80x80x3", rack: true, corners: "miter", paint: true },
  },
  {
    name: "Boks za psa 2×2 m sa krovom",
    description: "Ram 40×40, šipke 15×15 na 7 cm, vrata 80 cm sa rezom, zadnji zid od lima i krov od trapeznog lima.",
    category: "Boksovi",
    generator: "kennel",
    params: { length: 2000, depth: 2000, height: 1800, frameProfile: "KV-40x40x1.8", infill: "bars", infillProfile: "KV-15x15x1.5", maxGap: 70, doorWidth: 800, roof: true, roofRise: 150, roofProfile: "KV-30x30x1.8", backSheet: true, feeder: true, paint: true },
  },
  {
    name: "Boks za psa 3×2 m sa mrežom",
    description: "Veći boks: ram 40×40 sa poljima do 120 cm za pocinkovanu mrežu, vrata 90 cm, krov od trapeznog lima.",
    category: "Boksovi",
    generator: "kennel",
    params: { length: 3000, depth: 2000, height: 1800, frameProfile: "KV-40x40x1.8", infill: "mesh", infillProfile: "KV-15x15x1.5", maxGap: 70, doorWidth: 900, roof: true, roofRise: 150, roofProfile: "KV-30x30x1.8", backSheet: false, feeder: false, paint: true },
  },
  {
    name: "Regal za garažu 200×50×200 (5 polica)",
    description: "Stubovi 40×40, prečke 30×30, pet polica od OSB ploče, polja po 1 m.",
    category: "Police",
    generator: "shelving",
    params: { kind: "shelf", length: 2000, depth: 500, height: 2000, levels: 5, bottom: 100, maxBay: 1000, postProfile: "KV-40x40x1.8", beamProfile: "KV-30x30x1.8", railProfile: "OC-33.7x2", boards: "osb", roof: false, paint: true },
  },
  {
    name: "Polica za gume 200×40 (3 nivoa)",
    description: "Gume stoje uspravno na po dve okrugle cevi; oko 8 guma po nivou.",
    category: "Police",
    generator: "shelving",
    params: { kind: "tyres", length: 2000, depth: 400, height: 1900, levels: 3, bottom: 100, maxBay: 1000, postProfile: "KV-40x40x1.8", beamProfile: "KV-30x30x1.8", railProfile: "OC-33.7x2", boards: "none", roof: false, paint: true },
  },
  {
    name: "Stalak za drva sa krovom 300×80×180",
    description: "Dno podignuto 15 cm od zemlje, stubovi 50×50 i krov od trapeznog lima.",
    category: "Police",
    generator: "shelving",
    params: { kind: "wood", length: 3000, depth: 800, height: 1800, levels: 2, bottom: 150, maxBay: 1500, postProfile: "KV-50x50x1.8", beamProfile: "KV-40x40x1.8", railProfile: "OC-33.7x2", boards: "none", roof: true, paint: true },
  },
  {
    name: "Zidna polica za vino 90×120 (90 flaša)",
    description: "Stranice od cevi 20×20, redovi od po dve šipke Ø12 na 11 cm i drvena polica na vrhu.",
    category: "Police",
    generator: "wine_rack",
    params: { width: 900, height: 1200, depth: 250, rowSpacing: 110, maxBay: 900, frameProfile: "KV-20x20x1.8", rodProfile: "OK-12", topShelf: true, paint: true },
  },
  {
    name: "Ražanj i roštilj 120×50",
    description: "Postolje 40×40, ložište od lima 3 mm, nosači ražnja sa urezima, motor i rešetke za roštilj, donja polica za drva.",
    category: "Roštilji",
    generator: "grill",
    params: { kind: "both", length: 1200, width: 500, height: 800, boxDepth: 200, spitHeight: 500, legProfile: "KV-40x40x1.8", frameProfile: "KV-30x30x1.8", spitProfile: "PL-40x5", shelf: true, shelfHeight: 200, motor: true, paint: true },
  },
  {
    name: "Ražanj za prase 140×55",
    description: "Veći ražanj na nogama 50×50, nosači 60 cm iznad ložišta, sa motorom.",
    category: "Roštilji",
    generator: "grill",
    params: { kind: "spit", length: 1400, width: 550, height: 750, boxDepth: 250, spitHeight: 600, legProfile: "KV-50x50x1.8", frameProfile: "KV-40x40x1.8", spitProfile: "PL-40x5", shelf: true, shelfHeight: 200, motor: true, paint: true },
  },
  {
    name: "Banak za radionicu 180×70 sa stegom",
    description: "Noge 50×50, ram i nosači 40×40, bukova ploča 40 mm, donja polica i stega 125 mm.",
    category: "Stolovi",
    generator: "workbench",
    params: { length: 1800, width: 700, height: 860, legProfile: "KV-50x50x1.8", frameProfile: "KV-40x40x1.8", top: "beech", shelf: true, shelfHeight: 200, vice: true, toolWall: false, toolWallHeight: 700, paint: true },
  },
  {
    name: "Banak sa zidom za alat 200×75",
    description: "Ploča od lima 3 mm, donja polica, stega i perforirana tabla za alat iznad stola.",
    category: "Stolovi",
    generator: "workbench",
    params: { length: 2000, width: 750, height: 880, legProfile: "KV-50x50x1.8", frameProfile: "KV-40x40x1.8", top: "sheet", shelf: true, shelfHeight: 200, vice: true, toolWall: true, toolWallHeight: 800, paint: true },
  },
  {
    name: "Ram za barski sto 120×60 (visina 105 cm)",
    description: "Noge 50×50, okvir 40×40 i H-ukrute na 28 cm koje služe i kao oslonac za noge.",
    category: "Stolovi",
    generator: "table_frame",
    params: { length: 1200, width: 600, height: 1020, legProfile: "KV-50x50x1.8", apronProfile: "KV-40x40x1.8", stretchers: true, stretcherHeight: 280, paint: true },
  },
  {
    name: "Barske stolice (4 kom)",
    description: "Noge 25×25, ram sedišta i oslonac za noge 20×20, drveno sedište 35×35 cm na 75 cm.",
    category: "Stolovi",
    generator: "bar_stool",
    params: { seatHeight: 740, seatSize: 350, footrest: 300, legProfile: "KV-25x25x1.8", railProfile: "KV-20x20x1.8", backrest: false, backHeight: 300, count: 4, paint: true },
  },
  {
    name: "Barske stolice sa naslonom (4 kom)",
    description: "Kao obične barske stolice, sa naslonom od dve prečke 30 cm iznad sedišta.",
    category: "Stolovi",
    generator: "bar_stool",
    params: { seatHeight: 740, seatSize: 380, footrest: 300, legProfile: "KV-25x25x1.8", railProfile: "KV-20x20x1.8", backrest: true, backHeight: 300, count: 4, paint: true },
  },
];
