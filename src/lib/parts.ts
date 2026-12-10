import type { MemberDraft, Vec3 } from "@/lib/types";

/** A saved part ("Moji delovi") as the client gets it. */
export interface PartRow {
  id: number;
  name: string;
  members: MemberDraft[];
  updatedAt: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10 || 0;

/**
 * The pieces ready to keep as a part: moved so the lowest corner of their ends is at the origin, and
 * all in one group named after the part, so an inserted part shows up as one group.
 */
export function partFromPieces(pieces: MemberDraft[], name: string): MemberDraft[] {
  const min = [0, 1, 2].map((k) => Math.min(...pieces.flatMap((m) => [m.a[k], m.b[k]])));
  const shift = (p: Vec3): Vec3 => [r1(p[0] - min[0]), r1(p[1] - min[1]), r1(p[2] - min[2])];
  return pieces.map((m) => ({ ...m, group: name, a: shift(m.a), b: shift(m.b) }));
}

/** "1 deo", "3 dela", "7 delova". */
export function piecesWord(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return `${n} deo`;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return `${n} dela`;
  return `${n} delova`;
}
