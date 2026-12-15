import { r1 } from "./vec";

/*
 * What can be typed while a 3D tool is at work, as in SketchUp: a measure, a change of it, an angle,
 * two sides of a rectangle, or how many copies to make.
 */

/** A typed measure in mm: "1200", "1.200", "120 cm", "1,2 m"; null when it is not one. */
export function parseMeasure(text: string): number | null {
  const m = /^([-+]?)\s*(\d+(?:[.,]\d+)*)\s*(mm|cm|m)?$/i.exec(text.trim());
  if (!m) return null;
  // Dots before groups of three digits separate thousands, as the app writes them ("1.200").
  const digits = !m[3] && /^\d{1,3}(\.\d{3})+$/.test(m[2]) ? m[2].replace(/\./g, "") : m[2].replace(",", ".");
  const v = Number(digits);
  if (!Number.isFinite(v)) return null;
  const mm = v * (m[3]?.toLowerCase() === "m" ? 1000 : m[3]?.toLowerCase() === "cm" ? 10 : 1);
  return (m[1] === "-" ? -1 : 1) * r1(mm);
}

/** The sign a measure was typed with: "+50" and "-50" change the length, "50" is the new length. */
export const typedSign = (text: string) => /^\s*[-+]/.test(text);

/** "1000x2000", "1000 × 2000", "1000*2000", "100 cm; 2 m": the two sides, mm. */
export function parseSides(text: string): [number, number] | null {
  const parts = text.split(/[x×*;]/i);
  if (parts.length !== 2) return null;
  const [w, h] = parts.map(parseMeasure);
  return w !== null && h !== null && w > 0 && h > 0 ? [w, h] : null;
}

/** An angle in degrees: "45", "-30", "22,5"; whole turns are let go. */
export function parseAngle(text: string): number | null {
  const m = /^[-+]?\d+(?:[.,]\d+)?\s*°?$/.exec(text.trim());
  if (!m) return null;
  const v = Number(m[0].replace("°", "").replace(",", "."));
  return Number.isFinite(v) && Math.abs(v) <= 360 ? v : null;
}

/** How many copies: "x5" or "5x" makes five, each as far on again; "/5" or "5/" puts five over the distance. */
export interface Copies {
  n: number;
  divide: boolean;
}

export function parseCopies(text: string): Copies | null {
  const m = /^\s*(?:([x×*/])\s*(\d{1,4})|(\d{1,4})\s*([x×*/]))\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[2] ?? m[3]);
  return n >= 1 ? { n, divide: (m[1] ?? m[4]) === "/" } : null;
}
