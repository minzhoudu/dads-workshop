import { tr } from "@/lib/i18n";
import type { ProfileKind } from "../types";

/** Steel density in kg per m of length per mm² of section. */
const STEEL_KG_PER_M_MM2 = 0.00785;

export interface ProfileDims {
  /** The main size: side, width, diameter or web height. */
  a: number;
  /** The second size (rectangular tube, angle, U channel); ignored by the other kinds. */
  b: number;
  /** Wall or plate thickness; ignored by solid round and square bars. */
  t: number;
}

interface KindSpec {
  /** Name of one piece, e.g. "Kvadratna cev". */
  label: string;
  prefix: string;
  a: string;
  b?: string;
  t?: string;
  /** Section area in mm², ignoring corner radii. */
  area: (d: ProfileDims) => number;
  /** Code and name size part, e.g. "40x40x1.8". */
  size: (d: ProfileDims, sep: string, dec: (v: number) => string) => string;
}

export const PROFILE_KINDS: Record<ProfileKind, KindSpec> = {
  square_tube: {
    get label() {
      return tr("Kvadratna cev");
    },
    prefix: "KV",
    get a() {
      return tr("Stranica");
    },
    get t() {
      return tr("Debljina zida");
    },
    area: ({ a, t }) => 4 * t * a - 4 * t * t,
    size: ({ a, t }, x, f) => `${f(a)}${x}${f(a)}${x}${f(t)}`,
  },
  rect_tube: {
    get label() {
      return tr("Pravougaona cev");
    },
    prefix: "PR",
    get a() {
      return tr("Širina");
    },
    get b() {
      return tr("Visina");
    },
    get t() {
      return tr("Debljina zida");
    },
    area: ({ a, b, t }) => 2 * t * (a + b) - 4 * t * t,
    size: ({ a, b, t }, x, f) => `${f(a)}${x}${f(b)}${x}${f(t)}`,
  },
  round_tube: {
    get label() {
      return tr("Okrugla cev");
    },
    prefix: "OC",
    get a() {
      return tr("Prečnik");
    },
    get t() {
      return tr("Debljina zida");
    },
    area: ({ a, t }) => Math.PI * t * (a - t),
    size: ({ a, t }, x, f) => `${x === "x" ? "" : "Ø"}${f(a)}${x}${f(t)}`,
  },
  angle: {
    get label() {
      return tr("Ugaonik L");
    },
    prefix: "L",
    get a() {
      return tr("Krak A");
    },
    get b() {
      return tr("Krak B");
    },
    get t() {
      return tr("Debljina");
    },
    area: ({ a, b, t }) => t * (a + b - t),
    size: ({ a, b, t }, x, f) => `${f(a)}${x}${f(b)}${x}${f(t)}`,
  },
  flat_bar: {
    get label() {
      return tr("Pljosnato gvožđe");
    },
    prefix: "PL",
    get a() {
      return tr("Širina");
    },
    get t() {
      return tr("Debljina");
    },
    area: ({ a, t }) => a * t,
    size: ({ a, t }, x, f) => `${f(a)}${x}${f(t)}`,
  },
  round_bar: {
    get label() {
      return tr("Okruglo gvožđe");
    },
    prefix: "OK",
    get a() {
      return tr("Prečnik");
    },
    area: ({ a }) => (Math.PI * a * a) / 4,
    size: ({ a }, x, f) => `${x === "x" ? "" : "Ø"}${f(a)}`,
  },
  square_bar: {
    get label() {
      return tr("Kvadratno gvožđe");
    },
    prefix: "KVS",
    get a() {
      return tr("Stranica");
    },
    area: ({ a }) => a * a,
    size: ({ a }, x, f) => (x === "x" ? f(a) : `${f(a)}${x}${f(a)}`),
  },
  u_channel: {
    get label() {
      return tr("U profil");
    },
    prefix: "U",
    get a() {
      return tr("Visina");
    },
    get b() {
      return tr("Širina pojasa");
    },
    get t() {
      return tr("Debljina");
    },
    area: ({ a, b, t }) => t * (a + 2 * b - 2 * t),
    size: ({ a, b, t }, x, f) => `${f(a)}${x}${f(b)}${x}${f(t)}`,
  },
};

const codeNum = (v: number) => String(Math.round(v * 100) / 100);
const nameNum = (v: number) => codeNum(v).replace(".", ",");

/** Theoretical weight in kg/m, rounded to grams. */
export function profileWeight(kind: ProfileKind, d: ProfileDims): number {
  return Math.round(PROFILE_KINDS[kind].area(d) * STEEL_KG_PER_M_MM2 * 1000) / 1000;
}

/** "KV-40x40x1.8", in the same form as the default price list. */
export function profileCode(kind: ProfileKind, d: ProfileDims): string {
  const k = PROFILE_KINDS[kind];
  return `${k.prefix}-${k.size(d, "x", codeNum)}`;
}

/** "Kvadratna cev 40×40×1,8". */
export function profileName(kind: ProfileKind, d: ProfileDims): string {
  const k = PROFILE_KINDS[kind];
  return `${k.label} ${k.size(d, "×", nameNum)}`;
}

/** The stored width/height/thickness, as the default price list keeps them for each kind. */
export function storedSize(kind: ProfileKind, d: ProfileDims): { widthMm: number; heightMm: number; thicknessMm: number } {
  const k = PROFILE_KINDS[kind];
  const b = k.b ? d.b : kind === "flat_bar" ? d.t : d.a;
  const t = k.t ? d.t : d.a;
  return { widthMm: d.a, heightMm: b, thicknessMm: t };
}

/** The editor's sizes back from a stored row. */
export function dimsOf(kind: ProfileKind, p: { widthMm: number; heightMm: number; thicknessMm: number }): ProfileDims {
  return { a: p.widthMm, b: PROFILE_KINDS[kind].b ? p.heightMm : 0, t: PROFILE_KINDS[kind].t ? p.thicknessMm : 0 };
}

/** Which sizes a kind needs, all positive, and a wall thinner than half the section. */
export function dimsError(kind: ProfileKind, d: ProfileDims): string | null {
  const k = PROFILE_KINDS[kind];
  const need = [d.a, k.b ? d.b : 1, k.t ? d.t : 1];
  if (need.some((v) => !Number.isFinite(v) || v <= 0)) return tr("Unesite sve mere profila.");
  if (need.some((v) => v > 1000)) return tr("Mera je prevelika (najviše 1000 mm).");
  if (k.t && kind !== "flat_bar" && d.t * 2 >= Math.min(d.a, k.b ? d.b : d.a)) return tr("Debljina zida je prevelika za ovu meru.");
  return null;
}
