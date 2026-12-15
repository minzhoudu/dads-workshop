import type { Vec3 } from "@/lib/types";

/** Small vector helpers for the 3D tools. */
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unitVector = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
export const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
export const roundPoint = (v: Vec3): Vec3 => [r1(v[0]), r1(v[1]), r1(v[2])];
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** `v` turned by `deg` degrees about the unit `axis` through the origin, counter-clockwise seen against it. */
export function turnVector(v: Vec3, axis: Vec3, deg: number): Vec3 {
  const t = (deg * Math.PI) / 180;
  // Exact at quarter turns, so a turned rail stays square to the model.
  const quarter = Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-9;
  const c = quarter ? Math.round(Math.cos(t)) : Math.cos(t);
  const s = quarter ? Math.round(Math.sin(t)) : Math.sin(t);
  return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
}

/** Where two lines (unit directions) come nearest: the parameter on each and the gap; null for parallel lines. */
export function linesMeet(p1: Vec3, d1: Vec3, p2: Vec3, d2: Vec3): { t1: number; t2: number; gap: number } | null {
  const c = dot(d1, d2);
  const den = 1 - c * c;
  if (den < 1e-4) return null;
  const w = sub(p2, p1);
  const t1 = (dot(w, d1) - c * dot(w, d2)) / den;
  const t2 = (c * dot(w, d1) - dot(w, d2)) / den;
  return { t1, t2, gap: len(sub(add(p1, mul(d1, t1)), add(p2, mul(d2, t2)))) };
}
