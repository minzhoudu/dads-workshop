import { endOnPlate, nextPanelLabel, panelCentre, panelCorners } from "@/lib/panels";
import { assemblyNames, cleanName, freshAssemblies, levels, pathIn, putIn, rebase, wholeAssemblies, within } from "./assembly";
import { numberCopies } from "@/lib/sketch/labels";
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
 * The plates that go with pieces `indices`. A plate of an assembly goes with that assembly taken
 * whole, wherever it lies, or with the chosen pieces of that assembly it lies on; never with pieces
 * of another one it happens to overlap. A loose plate goes with any pieces it lies on.
 */
export function platesWith(members: MemberDraft[], panels: PanelDraft[], indices: number[]): number[] {
  const list = indices.filter((i) => i < members.length).map((i) => members[i]);
  if (!list.length || !panels.length) return [];
  const whole = wholeAssemblies(members, indices);
  const named = new Set(assemblyNames(members));
  return panels.flatMap((p, k) => {
    // A name no piece carries any more ties the plate to nothing.
    const own = p.assembly && named.has(p.assembly) ? p.assembly : null;
    if (own && whole.some((name) => within(own, name))) return [k];
    const chosen = new Set(indices);
    const borne = members.some((m, i) => !chosen.has(i) && endOnPlate(p, mid(m)));
    return liesOn(p, own ? list.filter((m) => m.assembly === own) : list, borne) ? [k] : [];
  });
}

const mid = (m: MemberDraft): Vec3 => [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2];

/**
 * Whether plate `p` lies on the pieces: its middle is within the box of their ends (give or take a
 * little), like a sheet over a frame, or an end of one of them is on it, like an anchor plate under a post.
 * A plate `borne` by other pieces lying along it (a top on its frame) does not go with a post that only
 * ends at it: a leg mitred into the frame reaches up to the top, but the top is not the leg's.
 */
function liesOn(p: PanelDraft, pieces: MemberDraft[], borne = false): boolean {
  if (!pieces.length) return false;
  const c = panelCentre(p);
  const inside = [0, 1, 2].every((k) => {
    const xs = pieces.flatMap((m) => [m.a[k], m.b[k]]);
    return c[k] >= Math.min(...xs) - PLATE_REACH && c[k] <= Math.max(...xs) + PLATE_REACH;
  });
  return inside || (!borne && pieces.some((m) => endOnPlate(p, m.a) || endOnPlate(p, m.b)));
}

const r1 = (n: number) => Math.round(n * 10) / 10 || 0;

/**
 * The pieces ready to keep as a part: moved so the lowest corner of their ends is at the origin, in
 * one assembly named after the part, so an inserted part is picked with one click.
 * Assemblies inside it stay, with their links.
 */
export function partFromPieces(pieces: MemberDraft[], name: string, panels: PanelDraft[] = []): { members: MemberDraft[]; panels: PanelDraft[] } {
  // The innermost assembly they are all in gives way to the part's own; a single piece needs none.
  const all = [...pieces, ...panels];
  const around = all[0]?.assembly ? (levels(all[0].assembly).findLast((path) => all.every((x) => within(x.assembly, path))) ?? null) : null;
  const top = all.length > 1 ? pathIn(null, cleanName(name) || "Deo") : null;
  const named = <T extends { assembly?: string }>(x: T): T =>
    putIn(x, x.assembly && x.assembly !== around ? rebase(x.assembly, around, top) : (top ?? undefined));
  const min = [0, 1, 2].map((k) => Math.min(...pieces.flatMap((m) => [m.a[k], m.b[k]]), ...panels.flatMap((p) => panelCorners(p).map((c) => c[k]))));
  const shift = (p: Vec3): Vec3 => [r1(p[0] - min[0]), r1(p[1] - min[1]), r1(p[2] - min[2])];
  return {
    members: pieces.map((m) => named({ ...m, group: "", a: shift(m.a), b: shift(m.b) })),
    panels: panels.map((p) => named({ ...p, group: "", origin: shift(p.origin) })),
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

/**
 * Copies of pieces `indices` and the plates on them, moved by `d`, added to the drawing: the pieces
 * numbered on, plates named "Ploča n" given the next free names. Returns the new drawing and the
 * indices of the new pieces.
 */
export function addCopies(
  members: MemberDraft[],
  panels: PanelDraft[],
  pieces: MemberDraft[],
  plates: PanelDraft[],
  d: Vec3,
  /** The open assembly: copies made in it stay in it. */
  keep: string | null = null,
): { members: MemberDraft[]; panels: PanelDraft[]; added: number[] } {
  const move = (p: Vec3): Vec3 => [r1(p[0] + d[0]), r1(p[1] + d[1]), r1(p[2] + d[2])];
  const fresh = freshAssemblies(
    members,
    panels,
    numberCopies(
      members,
      pieces.map((m) => ({ ...m, a: move(m.a), b: move(m.b) })),
    ),
    plates,
    keep,
  );
  const copies = fresh.members;
  let all = panels;
  for (const p of fresh.panels) {
    const q = { ...p, origin: move(p.origin) };
    all = [...all, /^Ploča \d+$/.test(p.label) ? { ...q, label: nextPanelLabel(all) } : q];
  }
  return { members: [...members, ...copies], panels: all, added: copies.map((_, k) => members.length + k) };
}
