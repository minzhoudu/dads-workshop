import { panelCentre, panelCorners } from "@/lib/panels";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";

/** A saved part ("Moji delovi") as the client gets it. */
export interface PartRow {
  id: number;
  name: string;
  members: MemberDraft[];
  /** Plates that go with the pieces, in the same coordinates. */
  panels: PanelDraft[];
  updatedAt: string;
}

/** How far outside the pieces' box a plate's middle may lie and still go with them, mm. */
const PLATE_REACH = 60;

/**
 * The plates that go with pieces `indices`: those whose middle lies within the box of the pieces'
 * ends (give or take a little), like a sheet over a frame or an anchor plate under a post.
 */
export function platesWith(members: MemberDraft[], panels: PanelDraft[], indices: number[]): number[] {
  const list = indices.filter((i) => i < members.length).map((i) => members[i]);
  if (!list.length || !panels.length) return [];
  const lo = [0, 1, 2].map((k) => Math.min(...list.flatMap((m) => [m.a[k], m.b[k]])) - PLATE_REACH);
  const hi = [0, 1, 2].map((k) => Math.max(...list.flatMap((m) => [m.a[k], m.b[k]])) + PLATE_REACH);
  return panels.flatMap((p, k) => {
    const c = panelCentre(p);
    return [0, 1, 2].every((i) => c[i] >= lo[i] && c[i] <= hi[i]) ? [k] : [];
  });
}

const r1 = (n: number) => Math.round(n * 10) / 10 || 0;

/**
 * The pieces ready to keep as a part: moved so the lowest corner of their ends is at the origin, and
 * all in one group named after the part, so an inserted part shows up as one group.
 */
export function partFromPieces(pieces: MemberDraft[], name: string, panels: PanelDraft[] = []): { members: MemberDraft[]; panels: PanelDraft[] } {
  const min = [0, 1, 2].map((k) => Math.min(...pieces.flatMap((m) => [m.a[k], m.b[k]]), ...panels.flatMap((p) => panelCorners(p).map((c) => c[k]))));
  const shift = (p: Vec3): Vec3 => [r1(p[0] - min[0]), r1(p[1] - min[1]), r1(p[2] - min[2])];
  return {
    members: pieces.map((m) => ({ ...m, group: name, a: shift(m.a), b: shift(m.b) })),
    panels: panels.map((p) => ({ ...p, group: name, origin: shift(p.origin) })),
  };
}

/** "2 ploče" for the plates of a part, or nothing. */
export function platesWord(n: number): string {
  if (!n) return "";
  const d = n % 10;
  const dd = n % 100;
  return `${n} ${d === 1 && dd !== 11 ? "ploča" : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? "ploče" : "ploča"}`;
}

/** "1 deo", "3 dela", "7 delova". */
export function piecesWord(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return `${n} deo`;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return `${n} dela`;
  return `${n} delova`;
}
