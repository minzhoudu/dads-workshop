export type Vec3 = [number, number, number];

export type ProfileKind =
  | "square_tube"
  | "rect_tube"
  | "round_tube"
  | "angle"
  | "flat_bar"
  | "round_bar"
  | "square_bar"
  | "u_channel";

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
  currency: string;
  laborRate: number;
  overheadPct: number;
  markupPct: number;
  kerfMm: number;
  /** Workshop name and its other details (phone, address, …) for the top of a printed quote; may be empty. */
  businessName: string;
  businessDetails: string;
}

/** One straight cut piece; a/b are its cut ends on the centerline, in mm. */
export interface MemberDraft {
  group: string;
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
}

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
