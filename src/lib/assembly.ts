import { tr } from "@/lib/i18n";
import { endOnPlate, panelArea, panelCentre, panelKey } from "./panels";
import type { MemberDraft, PanelDraft, Vec3 } from "./types";

/**
 * Assemblies ("sklopovi"): pieces welded into one element, named on each piece (`assembly`). A click
 * picks the whole assembly; opening it ("Uđi u sklop") lets single pieces be picked again.
 *
 * An assembly can stand in another one, so the name is a path, outermost first: "Regal › Stranica".
 * A name may carry a link, "Stranica ⧉3": the assemblies with the same number are linked copies, and
 * a change to one is made to all (see lib/linked). "⧉-3" is a mirrored copy. The path goes wherever
 * the piece goes, so moving, copying and saving keep both without knowing about them. Show a path
 * only through `titleOf` or `pathTitle`.
 */

/** Longest name of one assembly; made-up names ("Krilo 2") stay within it too. */
export const MAX_ASSEMBLY_NAME = 120;
/** Longest path a piece can be saved with, names of all the assemblies around it and their links. */
export const MAX_ASSEMBLY_PATH = 1000;

const SEP = " › ";
const LINK = /\s?⧉(-?)(\d+)$/;

/** A name as it may be typed, without the two signs that have a meaning in a path. */
export const cleanName = (name: string) => name.replace(/[›⧉]/g, " ").replace(/\s+/g, " ").trim();

const join = (parent: string | null, leaf: string) => (parent ? parent + SEP + leaf : leaf);

/** Path `name` in the assembly `parent` (or on its own); the name is cleaned. */
export const pathIn = (parent: string | null, name: string) => join(parent, cleanName(name));

/** The assembly the assembly `path` stands in, or null. */
export function parentOf(path: string): string | null {
  const i = path.lastIndexOf(SEP);
  return i < 0 ? null : path.slice(0, i);
}

const leafOf = (path: string) => path.slice(path.lastIndexOf(SEP) + (path.includes(SEP) ? SEP.length : 1));

/** The name of the assembly itself, "Stranica". */
export const titleOf = (path: string) => leafOf(path).replace(LINK, "");

/** The whole path for reading, "Regal › Stranica". */
export const pathTitle = (path: string) =>
  path
    .split(SEP)
    .map((x) => x.replace(LINK, ""))
    .join(SEP);

/** Whether a piece with path `path` is in assembly `name`, directly or deeper. */
export const within = (path: string | undefined, name: string) => path === name || !!path?.startsWith(name + SEP);

/** The link of an assembly: the number it shares with its copies, and whether it is a mirrored one. */
export function linkOf(path: string): { id: number; sign: 1 | -1 } | null {
  const m = LINK.exec(leafOf(path));
  return m ? { id: Number(m[2]), sign: m[1] ? -1 : 1 } : null;
}

/** `path` with the link of its own name replaced (or taken off). */
export function withLink(path: string, link: { id: number; sign: 1 | -1 } | null): string {
  const bare = path.replace(LINK, "");
  return link ? `${bare} ⧉${link.sign < 0 ? "-" : ""}${link.id}` : bare;
}

/** `path` moved from under `from` to under `to` (null: out of every assembly). */
export function rebase(path: string, from: string | null, to: string | null): string | undefined {
  const rest = from === null ? path : path.slice(from.length + SEP.length);
  return rest ? join(to, rest) : (to ?? undefined);
}

/** All the assemblies on `path`, outermost first. */
export function levels(path: string): string[] {
  const out: string[] = [];
  for (let i = path.indexOf(SEP); i >= 0; i = path.indexOf(SEP, i + 1)) out.push(path.slice(0, i));
  out.push(path);
  return out;
}

/** The links on `path` below `base` turned to the other hand, for pieces that were mirrored. */
export function mirroredPath(path: string | undefined, base: string | null): string | undefined {
  if (!path || (base && !within(path, base)) || path === base) return path;
  const rest = base ? path.slice(base.length + SEP.length) : path;
  return join(
    base,
    rest
      .split(SEP)
      .map((x) => x.replace(LINK, (_, minus: string, id: string) => ` ⧉${minus ? "" : "-"}${id}`))
      .join(SEP),
  );
}

/** `x` with its assembly set, or without one. */
export function putIn<T extends { assembly?: string }>(x: T, path: string | undefined): T {
  if (x.assembly === path) return x;
  if (path) return { ...x, assembly: path };
  const { assembly: _a, ...rest } = x;
  void _a;
  return rest as T;
}

/** The first free name "base n", counting from `from`; a long base is shortened to leave room for the number. */
function numberedName(base: string, from: number, used: ReadonlySet<string>): string {
  for (let n = from; ; n++) {
    const tail = base ? ` ${n}` : String(n);
    const name = base.slice(0, MAX_ASSEMBLY_NAME - tail.length).trimEnd() + tail;
    if (!used.has(name)) return name;
  }
}

/**
 * Groups were names on pieces for showing, hiding and colouring sets of them; assemblies do all of that
 * now. A drawing without any assembly yet (an older project, a template made only of groups) gets an
 * assembly for each group of two or more pieces, with the plates of that group ("Krov – rogovi" goes
 * into "Krov"). A drawing that already
 * has assemblies keeps them as they are: what stands alone in it was left so on purpose, like the posts
 * of a gate. Either way the group names are dropped, so a later load changes nothing more.
 */
export function fromGroups<M extends { group: string; assembly?: string }, P extends { group: string; assembly?: string }>(
  members: M[],
  panels: P[],
): { members: M[]; panels: P[] } {
  const bare = <T extends { group: string }>(x: T): T => (x.group ? { ...x, group: "" } : x);
  if (members.some((m) => m.assembly) || panels.some((p) => p.assembly) || !members.some((m) => m.group)) {
    return { members: members.map(bare), panels: panels.map(bare) };
  }
  const count = new Map<string, number>();
  for (const m of members) if (m.group.trim()) count.set(m.group, (count.get(m.group) ?? 0) + 1);
  const used = new Set<string>();
  const name = new Map<string, string>();
  for (const [group, n] of count) {
    if (n < 2) continue;
    // Template groups are named "Krov – rogovi": the part goes into an assembly of the whole.
    const [head, ...rest] = group.split(" – ");
    const short = (x: string) => cleanName(x).slice(0, MAX_ASSEMBLY_NAME).trimEnd();
    const tail = short(rest.join(" – "));
    const outer = short(head) || tr("Sklop");
    // A group of the whole's own name stays apart: "Krov" and "Krov – rogovi" are two assemblies side by side.
    const nested = tail && !((count.get(head.trim()) ?? 0) >= 2);
    const base = nested ? pathIn(outer, tail[0].toUpperCase() + tail.slice(1)) : short(group) || tr("Sklop");
    const free = used.has(base) ? numberedName(base, 2, used) : base;
    used.add(free);
    name.set(group, free);
  }
  const put = <T extends { group: string; assembly?: string }>(x: T): T => {
    const a = name.get(x.group);
    return a ? { ...bare(x), assembly: a } : bare(x);
  };
  return { members: members.map(put), panels: panels.map(put) };
}

/** The assemblies on the drawing by path, in drawing order, each after the one it stands in. */
export function assemblyNames(members: { assembly?: string }[], panels: { assembly?: string }[] = []): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const list of [members, panels])
    for (const { assembly } of list) {
      if (!assembly || seen.has(assembly)) continue;
      seen.add(assembly);
      for (const path of levels(assembly)) out.add(path);
    }
  return [...out];
}

/** The pieces of assembly `name`, with those of the assemblies in it. */
export function assemblyIndices(members: MemberDraft[], name: string): number[] {
  return members.flatMap((m, i) => (within(m.assembly, name) ? [i] : []));
}

/**
 * The assembly a click on something with path `path` picks: the outermost one, or inside the open
 * assembly (`open`) the next one in. Null when the piece is picked alone.
 */
export function unitOf(path: string | undefined, open: string | null): string | null {
  if (!path || path === open) return null;
  const from = open && within(path, open) ? open.length + SEP.length : 0;
  const i = path.indexOf(SEP, from);
  return i < 0 ? path : path.slice(0, i);
}

/** The assembly a double click on something with path `path` opens: the next one in, or from outside the open one, the one standing beside it. */
export function nextIn(path: string | undefined, open: string | null): string | null {
  let at = open;
  while (at && !within(path, at)) at = parentOf(at);
  return unitOf(path, at);
}

/** Copied pieces without the open assembly they were copied in: pasted elsewhere, they don't bring it along. */
export const outOf = <T extends { assembly?: string }>(list: T[], open: string | null): T[] =>
  open ? list.map((x) => (within(x.assembly, open) ? putIn(x, rebase(x.assembly!, open, null)) : x)) : list;

/**
 * What picking `indices` selects: each piece with its whole assembly, except the pieces of the open
 * assembly (`open`), which are picked one by one. Order is kept, each index once.
 */
export function expandPick(members: MemberDraft[], indices: number[], open: string | null): number[] {
  const out = new Set<number>();
  const done = new Set<string>();
  for (const i of indices) {
    const unit = unitOf(members[i]?.assembly, open);
    if (!unit) out.add(i);
    else if (!done.has(unit)) {
      done.add(unit);
      for (const j of assemblyIndices(members, unit)) out.add(j);
    }
  }
  return [...out];
}

/** The assemblies wholly in the selection, by path: the outermost ones only, and inside an open one those in it. */
export function wholeAssemblies(members: MemberDraft[], sel: number[], open: string | null = null): string[] {
  const set = new Set(sel);
  const missing = new Set<string>();
  members.forEach((m, i) => {
    if (m.assembly && !set.has(i)) for (const path of levels(m.assembly)) missing.add(path);
  });
  const out: string[] = [];
  for (const path of assemblyNames(sel.map((i) => members[i]).filter(Boolean))) {
    if (missing.has(path) || (open && (path === open || !within(path, open))) || out.some((o) => within(path, o))) continue;
    out.push(path);
  }
  return out;
}

/** The names already taken by the assemblies standing directly in `parent` (or on their own). */
export function takenNames(members: { assembly?: string }[], panels: { assembly?: string }[], parent: string | null): string[] {
  return assemblyNames(members, panels)
    .filter((path) => parentOf(path) === parent)
    .map(titleOf);
}

/** A free name in `parent`: "Sklop 3", or `base`, or "`base` 2". */
export function nextAssemblyName(members: MemberDraft[], panels: PanelDraft[] = [], base = tr("Sklop"), parent: string | null = null): string {
  const used = new Set(takenNames(members, panels, parent));
  if (base !== tr("Sklop") && !used.has(base)) return base;
  return numberedName(base, base === tr("Sklop") ? 1 : 2, used);
}

/** A name for joining the selection: with one assembly and more, that one's; else "Sklop N". */
export function suggestAssemblyName(members: MemberDraft[], panels: PanelDraft[], sel: number[], open: string | null = null): string {
  const own = wholeAssemblies(members, sel, open);
  if (own.length === 1) return titleOf(own[0]);
  return nextAssemblyName(members, panels, tr("Sklop"), open);
}

/** The names that can't be given to the selection joined in `open`: those of the other assemblies there. */
export function namesBesides(members: MemberDraft[], panels: PanelDraft[], sel: number[], open: string | null): string[] {
  const set = new Set(sel);
  const own = new Set(
    wholeAssemblies(members, sel, open)
      .filter((p) => parentOf(p) === open)
      .map(titleOf),
  );
  return takenNames(
    members.filter((_, i) => !set.has(i)),
    panels,
    open,
  ).filter((n) => !own.has(n));
}

/**
 * Joins the pieces `sel` and the plates `plates` into an assembly called `name`, standing in `open`
 * (or on its own). Whole assemblies in the selection stand in the new one as they are; given the name
 * of one of them, the rest is added to that one instead. `link` makes its later copies linked.
 */
export function joinAssembly(
  members: MemberDraft[],
  panels: PanelDraft[],
  sel: number[],
  plates: number[],
  name: string,
  open: string | null = null,
  link: number | null = null,
): { members: MemberDraft[]; panels: PanelDraft[]; path: string } {
  const set = new Set(sel);
  const plateSet = new Set(plates);
  const own = wholeAssemblies(members, sel, open).filter((p) => parentOf(p) === open);
  const into = own.find((p) => titleOf(p) === cleanName(name));
  const path = into ?? withLink(pathIn(open, name), link ? { id: link, sign: 1 } : null);
  // The plates of an assembly taken whole go along, even when they lie off its bars.
  const move = <T extends { assembly?: string }>(x: T, picked: boolean): T => {
    const unit = unitOf(x.assembly, open);
    const nested = unit && own.includes(unit) ? unit : null;
    if (!picked && !nested) return x;
    if (into && nested === into) return x;
    return putIn(x, nested ? rebase(x.assembly!, open, path) : path);
  };
  return { members: members.map((m, i) => move(m, set.has(i))), panels: panels.map((p, k) => move(p, plateSet.has(k))), path };
}

/** The drawing without pieces `indices`; an assembly removed whole takes its plates with it. */
export function withoutPieces(members: MemberDraft[], panels: PanelDraft[], indices: number[]): { members: MemberDraft[]; panels: PanelDraft[] } {
  const drop = new Set(indices);
  const gone = wholeAssemblies(members, indices);
  return {
    members: members.filter((_, i) => !drop.has(i)),
    panels: gone.length ? panels.filter((p) => !gone.some((name) => within(p.assembly, name))) : panels,
  };
}

/**
 * Takes pieces `indices` out of assembly `name`, to the one it stands in; with the last of them its
 * plates are let go too. The assembly is then no copy of its linked ones any more.
 */
export function leaveAssembly(
  members: MemberDraft[],
  panels: PanelDraft[],
  indices: number[],
  name: string,
): { members: MemberDraft[]; panels: PanelDraft[]; path: string | null } {
  const set = new Set(indices);
  if (assemblyIndices(members, name).every((i) => set.has(i))) return { ...splitAssemblies(members, panels, [name]), path: null };
  const out = members.map((m, i) => (set.has(i) && within(m.assembly, name) ? putIn(m, rebase(m.assembly!, name, parentOf(name))) : m));
  const path = withLink(name, null);
  return { ...movePath(out, panels, name, path), path };
}

/** Splits the assemblies `names` back into loose pieces and plates; the assemblies in them stay, one level up. */
export function splitAssemblies(members: MemberDraft[], panels: PanelDraft[], names: string[]): { members: MemberDraft[]; panels: PanelDraft[] } {
  const loose = <T extends { assembly?: string }>(x: T): T => {
    const name = names.find((n) => within(x.assembly, n));
    return name ? putIn(x, rebase(x.assembly!, name, parentOf(name))) : x;
  };
  return { members: members.map(loose), panels: panels.map(loose) };
}

/** Gives assembly `from` the path `to`, on every piece and plate in it. */
export function movePath(members: MemberDraft[], panels: PanelDraft[], from: string, to: string): { members: MemberDraft[]; panels: PanelDraft[] } {
  const move = <T extends { assembly?: string }>(x: T): T => (within(x.assembly, from) ? putIn(x, rebase(x.assembly!, from, to)) : x);
  return { members: members.map(move), panels: panels.map(move) };
}

/** Renames assembly `path`; its link stays. */
export function renameAssembly(
  members: MemberDraft[],
  panels: PanelDraft[],
  path: string,
  name: string,
): { members: MemberDraft[]; panels: PanelDraft[]; path: string } {
  const to = withLink(pathIn(parentOf(path), name), linkOf(path));
  return { ...movePath(members, panels, path, to), path: to };
}

/** The links of the assemblies on `path`, outermost first. */
const linksOn = (path: string) => levels(path).flatMap((p) => linkOf(p)?.id ?? []);

/** A number no linked assembly on the drawing has yet. */
export function freeLink(members: { assembly?: string }[], panels: { assembly?: string }[] = []): number {
  return Math.max(0, ...assemblyNames(members, panels).flatMap((p) => linkOf(p)?.id ?? [])) + 1;
}

/** The links that can't go into assembly `open`: its own, and those with one of its own in them, which would then hold themselves. */
function closedLinks(list: { assembly?: string }[], open: string | null): Set<number> {
  const around = new Set(open ? linksOn(open) : []);
  const out = new Set(around);
  if (around.size)
    for (const path of assemblyNames(list)) {
      const ids = linksOn(path);
      ids.forEach((id, i) => ids.slice(i + 1).some((x) => around.has(x)) && out.add(id));
    }
  return out;
}

/**
 * Copies of whole assemblies become assemblies of their own: "Krilo" copied next to "Krilo" is
 * "Krilo 2", still linked when "Krilo" is. Names not on the drawing yet (pasted after cutting, a saved
 * part) are kept. Inside an open assembly (`open`) everything added goes into it, like a bar drawn
 * there: a piece outside it would be locked. `batch` splits the copies into that many pieces each,
 * every batch a new instance (an array of copies), with an equal share of the plates.
 */
export function freshAssemblies(
  members: MemberDraft[],
  panels: PanelDraft[],
  copies: MemberDraft[],
  plates: PanelDraft[] = [],
  open: string | null = null,
  batch = copies.length,
): { members: MemberDraft[]; panels: PanelDraft[] } {
  // Where a copy stands under the open assembly; a path from elsewhere goes in as it is.
  const inner = (path: string | undefined) => (path && open && within(path, open) ? rebase(path, open, null) : path);
  const outermost = (path: string) => levels(path)[0];
  const used = new Set(takenNames(members, panels, open));
  // Names the copies bring along are not given to others, or two assemblies would become one.
  const reserved = new Set(used);
  for (const { assembly } of [...copies, ...plates]) {
    const path = inner(assembly);
    if (path) reserved.add(titleOf(outermost(path)));
  }
  const closed = closedLinks([...members, ...panels, ...copies, ...plates], open);
  const fresh = (name: string): string => {
    // A longer number is part of the name ("Nalog 20261213001"), not a count to go on from.
    const m = /^(.*?)\s*(\d{1,6})$/.exec(name);
    const counted = m && !/\d$/.test(m[1]) ? m : null;
    return numberedName(counted ? counted[1] : name, counted ? Number(counted[2]) + 1 : 2, reserved);
  };
  /** `path` under `to`, without the links that can't be there. */
  const rebuilt = (path: string, to: string): string =>
    levels(path).reduce((into, level, i) => {
      if (!i) return to;
      const link = linkOf(level);
      return withLink(pathIn(into, titleOf(level)), link && !closed.has(link.id) ? link : null);
    }, to);
  const batches: MemberDraft[][] = [];
  const size = Math.max(1, batch);
  for (let s = 0; s < copies.length; s += size) batches.push(copies.slice(s, s + size));
  if (!batches.length) batches.push([]);
  const plateShare = Math.ceil(plates.length / batches.length);
  const outMembers: MemberDraft[] = [];
  const outPlates: PanelDraft[] = [];
  batches.forEach((chunk, b) => {
    const map = new Map<string, string>();
    const rename = <T extends { assembly?: string }>(x: T): T => {
      const path = inner(x.assembly);
      if (!path) return putIn(x, open ?? undefined);
      const top = outermost(path);
      let to = map.get(top);
      if (!to) {
        const title = titleOf(top);
        const name = used.has(title) ? fresh(title) : title;
        const link = linkOf(top);
        to = withLink(pathIn(open, name), link && !closed.has(link.id) ? link : null);
        map.set(top, to);
        used.add(name);
        reserved.add(name);
      }
      return putIn(x, rebuilt(path, to));
    };
    outMembers.push(...chunk.map(rename));
    outPlates.push(...plates.slice(b * plateShare, (b + 1) * plateShare).map(rename));
  });
  return { members: outMembers, panels: outPlates };
}

/** One kind of assembly for the cut list: identical ones counted together. */
export interface AssemblyRow {
  /** The paths of the identical assemblies. */
  paths: string[];
  /** Their names, "Levo krilo", "Desno krilo", each once. */
  names: string[];
  quantity: number;
  /** The pieces standing directly in it, by position number, with how many of each in one assembly. */
  parts: { no: number; quantity: number }[];
  /** The assemblies standing in it, by name, with how many of each. They have rows of their own, before this one. */
  subs: { name: string; quantity: number }[];
  plates: number;
  /** Weight of one assembly, kg: its bars and plates, with those of the assemblies in it. */
  weightKg: number;
}

/**
 * The assemblies of the drawing for the cut list: two assemblies are the same when they are made of
 * the same positions in the same numbers, with the same plates and the same assemblies in them.
 */
export function assemblyRows(members: MemberDraft[], panels: PanelDraft[], memberPos: number[], weightOf: (no: number) => number): AssemblyRow[] {
  const rows = new Map<string, AssemblyRow>();
  /** The row each assembly went to, for the ones around it. */
  const rowOf = new Map<string, AssemblyRow>();
  const depth = (path: string) => levels(path).length;
  // The inner ones first: they are welded first, and the outer ones count them.
  const paths = assemblyNames(members, panels).sort((a, b) => depth(b) - depth(a));
  for (const path of paths) {
    const count = new Map<number, number>();
    members.forEach((m, i) => {
      const no = m.assembly === path ? memberPos[i] : 0;
      if (no) count.set(no, (count.get(no) ?? 0) + 1);
    });
    const parts = [...count].sort((a, b) => a[0] - b[0]).map(([no, quantity]) => ({ no, quantity }));
    const inner = new Map<AssemblyRow, number>();
    for (const [p, row] of rowOf) if (parentOf(p) === path) inner.set(row, (inner.get(row) ?? 0) + 1);
    const own = panels.filter((p) => p.assembly === path);
    if (!parts.length && !own.length && !inner.size) continue;
    const all = [...rows.values()];
    const subKey = [...inner]
      .map(([row, n]) => `${all.indexOf(row)}x${n}`)
      .sort()
      .join(",");
    const key = `${parts.map((p) => `${p.no}x${p.quantity}`).join(",")}|${own.map(panelKey).sort().join(";")}|${subKey}`;
    let row = rows.get(key);
    if (row) {
      row.quantity++;
      row.paths.push(path);
      if (!row.names.includes(titleOf(path))) row.names.push(titleOf(path));
    } else {
      row = {
        paths: [path],
        names: [titleOf(path)],
        quantity: 1,
        parts,
        subs: [...inner].map(([r, quantity]) => ({ name: r.names[0], quantity })),
        plates: own.length,
        weightKg:
          parts.reduce((sum, p) => sum + weightOf(p.no) * p.quantity, 0) +
          own.reduce((sum, p) => sum + panelArea(p).kg, 0) +
          [...inner].reduce((sum, [r, n]) => sum + r.weightKg * n, 0),
      };
      rows.set(key, row);
    }
    rowOf.set(path, row);
  }
  return [...rows.values()];
}

/**
 * The assembly a new plate joins: the one open, else the one of the bars it lies on whose box holds
 * its middle (a sheet laid on a joined frame). None when no single assembly does.
 */
export function plateAssembly(members: MemberDraft[], plate: PanelDraft, open: string | null): string | undefined {
  if (open) return open;
  const mid = (m: MemberDraft): Vec3 => [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2];
  const on = members.filter((m) => endOnPlate(plate, m.a) || endOnPlate(plate, m.b) || endOnPlate(plate, mid(m)));
  // Of the assemblies it touches, the one around its middle (a sheet on one leaf may graze the next).
  const c = panelCentre(plate);
  const units = [...new Set(on.map((m) => unitOf(m.assembly, null)).filter((n) => n !== null))];
  const around = units.filter((name) => {
    const list = members.filter((m) => within(m.assembly, name));
    return [0, 1, 2].every((k) => {
      const xs = list.flatMap((m) => [m.a[k], m.b[k]]);
      return c[k] >= Math.min(...xs) - 60 && c[k] <= Math.max(...xs) + 60;
    });
  });
  if (around.length !== 1) return undefined;
  // Deeper in, the innermost one that holds every bar it lies on.
  const under = on.filter((m) => within(m.assembly, around[0]));
  return levels(under[0].assembly!).findLast((path) => under.every((m) => within(m.assembly, path)));
}

/**
 * The assembly a click on plate `p` picks whole: its own, when that one has pieces and is not the
 * one open. Null when the plate is picked alone.
 */
export function plateOwner(members: MemberDraft[], p: PanelDraft | undefined, open: string | null): string | null {
  const name = unitOf(p?.assembly, open);
  return name && members.some((m) => within(m.assembly, name)) ? name : null;
}

/** Inside an open assembly, the plates outside it stand still like its other pieces. */
export function plateLocked(p: PanelDraft | undefined, open: string | null): boolean {
  return !!open && !within(p?.assembly, open);
}

/** Plates `ks` put into assembly `name`, or taken out of theirs when `name` is null. */
export function setPlatesAssembly(panels: PanelDraft[], ks: number[], name: string | null): PanelDraft[] {
  const set = new Set(ks);
  return panels.map((p, k) => (set.has(k) ? putIn(p, name ?? undefined) : p));
}
