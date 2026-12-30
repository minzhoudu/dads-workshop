import type { Currency } from "./currency";

export type Vec3 = [number, number, number];

export type ProfileKind = "square_tube" | "rect_tube" | "round_tube" | "angle" | "flat_bar" | "round_bar" | "square_bar" | "u_channel";

export interface ProfileLite {
  id: number;
  code: string;
  name: string;
  kind: ProfileKind;
  widthMm: number;
  heightMm: number;
  thicknessMm: number;
  weightKgPerM: number;
  pricePerKg: number;
  stockLengthMm: number;
}

export interface CatalogItemLite {
  id: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  unitPrice: number;
}

export interface SettingsLite {
  /** What amounts are shown and typed in; every amount itself is in dinars. */
  currency: Currency;
  /** The user's rate, dinars for a euro, also while dinars are chosen. */
  eurRate: number;
  laborRate: number;
  overheadPct: number;
  markupPct: number;
  kerfMm: number;
  /** Workshop name and its other details (phone, address, …) for the top of a printed quote; may be empty. */
  businessName: string;
  businessDetails: string;
}

/** Steel reckoned as the whole bars to buy ("bars"), or only what is used up ("net"). */
export type SteelPricing = "bars" | "net";
/** Work charged by the hour, or as one fixed amount. */
export type LaborMode = "hours" | "fixed";

/** One straight cut piece; a/b are its cut ends on the centerline, in mm. */
export interface MemberDraft {
  group: string;
  /**
   * The assembly ("sklop") the piece is welded into, by name: pieces with the same name are picked,
   * moved, copied and listed as one element. Without it the piece stands alone.
   */
  assembly?: string;
  label: string;
  profileCode: string;
  a: Vec3;
  b: Vec3;
  /** End A / B is cut at an angle to meet the piece whose end touches it (miter, "gerung"). */
  miterA?: boolean;
  miterB?: boolean;
  /** End A / B stops against the side of another piece at a slant, and is cut to lie flat against it. */
  fitA?: boolean;
  fitB?: boolean;
  /**
   * The section is turned a quarter about the bar's axis from the default lie (`sectionFrame`):
   * a rectangular tube that would lie flat stands upright, and the other way round.
   */
  turned?: boolean;
  /**
   * A further turn of the section about the bar's axis, in degrees (counter-clockwise looking from B
   * back to A): a purlin leaning with the roof so it lies flat on the rafters.
   */
  roll?: number;
  /** Holes drilled in the piece (see lib/holes). */
  holes?: Hole[];
  /** Hardware fixed to the piece: hinges, latches, wheels, feet, caps (see lib/fittings). */
  fittings?: Fitting[];
}

/**
 * A piece of hardware from the price list fixed to a bar, placed in the bar's own frame like a hole:
 * so it moves, turns, is copied and mirrored with the bar. Counted into the bill of materials.
 */
export interface Fitting {
  /** Catalog code of the item (e.g. "SARKA"). */
  code: string;
  /** Distance from end A along the centreline, mm; for an end piece (a cap) 0 or the length picks the end. */
  at: number;
  /** The side of the section it sits on: a section axis ("x" across the larger side, "y" the smaller) and its + or − end. */
  axis: "x" | "y";
  side: 1 | -1;
  /** Shift across that face from the section's centre, mm. */
  off?: number;
  /** Turned on its face (about the face's normal; an end piece about the bar's axis), degrees: 90, 180 or 270. */
  turn?: FittingTurn;
}

/** The quarter turns a fitting can be turned by. */
export type FittingTurn = 90 | 180 | 270;

/** A hole drilled in a bar, placed in the bar's own frame so it turns and leans with it. */
export interface Hole {
  /** Distance from end A along the centreline, mm. */
  at: number;
  /** Diameter, mm. */
  d: number;
  /** The section axis the drill runs along: "x" across the larger side's width, "y" across the smaller's. */
  axis: "x" | "y";
  /** The side it is drilled from: the + or − end of that axis. */
  side: 1 | -1;
  /** Shift across the face from the section's centre, mm, along the other axis. */
  off?: number;
  /** Through every wall on its line (both sides of a tube), not just the first. */
  through?: boolean;
}

/**
 * A flat plate (sheet, plywood, polycarbonate) on or in a frame: the rectangle `origin` + s·u + t·v
 * (s, t in 0..1) is its reference face, and its thickness comes from the material (see lib/panels).
 */
export interface PanelDraft {
  group: string;
  /** The assembly the plate belongs to, as on `MemberDraft`. */
  assembly?: string;
  label: string;
  /** Catalog code of the material, e.g. "LIM_2_1000x2000". */
  material: string;
  origin: Vec3;
  u: Vec3;
  v: Vec3;
  /** Which way the thickness grows from the reference face: along u × v (1), against it (−1), or both ways (0). */
  side: 1 | 0 | -1;
  /** How it was placed on its bars, so "Izmeni…" can offer the same choice again. */
  place?: PanelPlace;
  /** Edges pulled in (or out, when negative) from the bars, mm. */
  inset?: number;
  /**
   * A plate cut to a shape (an anchor plate, a lug, a bracket): its outline and holes. Without it
   * the plate is the full rectangle. The outline spans the rectangle exactly, so `u` and `v` are
   * its bounding box. A cut plate keeps its size when the frame under it is stretched.
   */
  cut?: PlateCut;
}

/** A plate's shape in its own plane: x along `u` from `origin`, y along `v`, mm. */
export interface PlateCut {
  /** A polygon (`points`), or a circle filling the box (its diameter is the width). */
  shape: "poly" | "circle";
  /** The corners of a polygon, in order; each may be rounded (`r`) or cut off at 45° (`c`). */
  points?: PlatePoint[];
  holes: PlateHole[];
}

export interface PlatePoint {
  x: number;
  y: number;
  /** Radius of the rounded corner, mm. */
  r?: number;
  /** Length cut off along each edge for a bevelled corner, mm. */
  c?: number;
}

export interface PlateHole {
  x: number;
  y: number;
  d: number;
}

/** Where a panel goes: on one face of the bars (`over`), or between them (`inside`), in the middle or flush with a face. */
export type PanelPlace = "over+" | "over-" | "inside0" | "inside+" | "inside-";

export interface ItemDraft {
  catalogCode: string | null;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  generated: boolean;
}

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;
