import { tr } from "@/lib/i18n";
import { directionWord, endWord, holeAxis } from "@/lib/holes";
import { sectionFrame } from "@/lib/joints";
import { toUnit } from "@/lib/format";
import type { PlatePlace } from "@/lib/sketch/platePlaces";
import type { Hole, MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import type { Solid } from "./infer";
import { add, cross, dot, mul, roundPoint, sub, unitVector } from "./vec";

/*
 * One side of a bar, picked in the 3D view with a double click: a long side, named as holes name it
 * (by the section's axis and the way it looks), or an end.
 */

export type Face = { index: number } & ({ end: "a" | "b" } | (Pick<Hole, "axis" | "side"> & { end?: undefined }));

/** The side of piece `m` that looks along `n`. */
export function faceToward(m: MemberDraft, index: number, n: Vec3): Face | null {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return null;
  // The long sides run exactly along the bar; whatever leans is an end, cut square or not.
  const along = dot(unitVector(n), f.dir);
  if (Math.abs(along) > 0.05) return { index, end: along > 0 ? "b" : "a" };
  const [x, y] = [dot(n, f.ex), dot(n, f.ey)];
  return Math.abs(x) > Math.abs(y) ? { index, axis: "x", side: x > 0 ? 1 : -1 } : { index, axis: "y", side: y > 0 ? 1 : -1 };
}

export function faceNormal(m: MemberDraft, face: Face): Vec3 | null {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return null;
  return face.end ? mul(f.dir, face.end === "b" ? 1 : -1) : holeAxis(f, face);
}

export const sameFace = (a: Face | null, b: Face | null) =>
  !!a && !!b && a.index === b.index && a.end === b.end && (a.end !== undefined || (b.end === undefined && a.axis === b.axis && a.side === b.side));

const SIDE: Record<string, string> = {
  get gore() {
    return tr("Gornja strana");
  },
  get dole() {
    return tr("Donja strana");
  },
  get levo() {
    return tr("Leva strana");
  },
  get desno() {
    return tr("Desna strana");
  },
  get spreda() {
    return tr("Prednja strana");
  },
  get pozadi() {
    return tr("Zadnja strana");
  },
};

/** The side as hole and hardware panels name it: "gore", "levo"… */
export const sideWord = (m: MemberDraft, face: Face): string => directionWord(faceNormal(m, face) ?? [0, 1, 0]);

/** "Gornja strana", "Kraj B (desno)". */
export function faceTitle(m: MemberDraft, face: Face): string {
  if (face.end) return tr("Kraj {0} ({1})", face.end.toUpperCase(), endWord(m, face.end));
  return SIDE[sideWord(m, face)];
}

/** "60 × 1.200 mm": the width of the side and the length of the bar, or the section for an end. */
export function faceSize(m: MemberDraft, p: ProfileLite, face: Face): string {
  const big = Math.max(p.widthMm, p.heightMm);
  const small = Math.min(p.widthMm, p.heightMm);
  const round = p.kind === "round_tube" || p.kind === "round_bar";
  if (round) return face.end ? tr("Ø{0} mm", toUnit(big)) : tr("Ø{0} × {1} mm", toUnit(big), toUnit(sectionFrame(m.a, m.b)?.length ?? 0));
  if (face.end) return tr("{0} × {1} mm", toUnit(big), toUnit(small));
  return tr("{0} × {1} mm", toUnit(face.axis === "x" ? small : big), toUnit(sectionFrame(m.a, m.b)?.length ?? 0));
}

/** The points in order around their middle, seen along `n`. */
function inOrder(points: Vec3[], n: Vec3): Vec3[] {
  const c = mul(points.reduce(add), 1 / points.length);
  const e1 = unitVector(sub(points[0], c));
  const e2 = cross(n, e1);
  const turn = (p: Vec3) => Math.atan2(dot(sub(p, c), e2), dot(sub(p, c), e1));
  return [...points].sort((p, q) => turn(p) - turn(q));
}

/** The outline of the side of a solid that looks along `n`: four corners, or a circle for a round end. */
export function sideOutline(s: Solid & { corners?: Vec3[] }, n: Vec3): Vec3[] {
  const k =
    s.kind === "bar" && Math.abs(dot(n, s.e[2])) > 0.05 ? 2 : [0, 1, 2].reduce((b, i) => (Math.abs(dot(n, s.e[i])) > Math.abs(dot(n, s.e[b])) ? i : b), 0);
  const sign = Math.sign(dot(n, s.e[k])) || 1;
  const out = mul(s.e[k], sign);
  const mid = add(s.c, mul(out, s.h[k]));
  if (s.round && k === 2)
    return Array.from({ length: 32 }, (_, i) =>
      add(mid, add(mul(s.e[0], s.h[0] * Math.cos((i * Math.PI) / 16)), mul(s.e[1], s.h[0] * Math.sin((i * Math.PI) / 16)))),
    );
  if (s.kind === "bar" && s.corners?.length) {
    // The corners of the ends as cut come in pairs, A then B.
    const own = k === 2 ? s.corners.filter((_, i) => i % 2 === (sign > 0 ? 1 : 0)) : s.corners.filter((c) => dot(sub(c, s.c), out) > s.h[k] - 0.5);
    if (own.length === 4) return inOrder(own, out);
  }
  const [i, j] = [0, 1, 2].filter((x) => x !== k);
  // A round side shows as the strip that looks that way.
  const part = s.round ? 0.7 : 1;
  const wide = (x: number) => s.h[x] * (x === 2 ? 1 : part);
  return (
    [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ] as const
  ).map(([a, b]) => add(mid, add(mul(s.e[i], a * wide(i)), mul(s.e[j], b * wide(j)))));
}

/** A new plate lying on a long side of a bar, its width along the bar: where it was clicked, and in the middle. */
export function platesOnFace(m: MemberDraft, p: ProfileLite, face: Face, clicked: Vec3 | null): PlatePlace[] {
  const f = sectionFrame(m.a, m.b, m);
  const n = faceNormal(m, face);
  if (!f || !n || face.end) return [];
  const deep = (face.axis === "x" ? Math.max(p.widthMm, p.heightMm) : Math.min(p.widthMm, p.heightMm)) / 2;
  const e2 = cross(n, f.dir);
  const at =
    (t: number): PlatePlace["frame"] =>
    (w, h) => {
      const c = add(add(m.a, mul(f.dir, t)), mul(n, deep));
      return { origin: roundPoint(sub(sub(c, mul(f.dir, w / 2)), mul(e2, h / 2))), u: roundPoint(mul(f.dir, w)), v: roundPoint(mul(e2, h)), side: 1 };
    };
  const spot = clicked && Math.max(0, Math.min(f.length, Math.round(dot(sub(clicked, m.a), f.dir))));
  return [
    ...(spot !== null ? [{ key: "spot", label: tr("Na stranu šipke, na kliknutom mestu"), frame: at(spot) }] : []),
    { key: "middle", label: tr("Na stranu šipke, na sredinu dužine"), frame: at(f.length / 2) },
  ];
}
