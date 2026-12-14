import { endWord } from "@/lib/holes";
import { sectionFrame } from "@/lib/joints";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";

/** Where a new cut plate can be put: a word for the choice and its frame for a plate w × h. */
export interface PlatePlace {
  key: string;
  label: string;
  frame: (w: number, h: number) => Pick<PanelDraft, "origin" | "u" | "v" | "side">;
}

const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A plate w × h centred on `c`, spanning e1 (its width) and e2 (its height). */
function centred(c: Vec3, e1: Vec3, e2: Vec3, side: 1 | 0 | -1) {
  return (w: number, h: number) => ({
    origin: [0, 1, 2].map((k) => r1(c[k] - (e1[k] * w) / 2 - (e2[k] * h) / 2)) as Vec3,
    u: e1.map((x) => r1(x * w)) as Vec3,
    v: e2.map((x) => r1(x * h)) as Vec3,
    side,
  });
}

/** Across the bar at either end, centred on its axis, lying against the end (an anchor or end plate). */
export function barEndPlaces(m: MemberDraft): PlatePlace[] {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return [];
  return (["a", "b"] as const).map((end) => {
    const p = end === "a" ? m.a : m.b;
    const n: Vec3 = end === "a" ? (f.dir.map((x) => -x) as Vec3) : f.dir;
    const e1 = f.ex;
    const e2 = dot(cross(e1, f.ey), n) < 0 ? (f.ey.map((x) => -x) as Vec3) : f.ey;
    return { key: end, label: `Na kraj ${end.toUpperCase()} šipke (${endWord(m, end)})`, frame: centred(p, e1, e2, 1) };
  });
}
