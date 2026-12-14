import { endOnPlate, panelArea, panelCentre, panelKey } from "./panels";
import type { MemberDraft, PanelDraft, Vec3 } from "./types";

/**
 * Assemblies ("sklopovi"): pieces welded into one element, named on each piece (`assembly`). A click
 * picks the whole assembly; opening it ("Uđi u sklop") lets single pieces be picked again.
 */

/** Longest name a project can be saved with; made-up names ("Krilo 2") stay within it too. */
export const MAX_ASSEMBLY_NAME = 120;

/** The first free name "base n", counting from `from`; a long base is shortened to leave room for the number. */
function numberedName(base: string, from: number, used: ReadonlySet<string>): string {
  for (let n = from; ; n++) {
    const tail = base ? ` ${n}` : String(n);
    const name = base.slice(0, MAX_ASSEMBLY_NAME - tail.length).trimEnd() + tail;
    if (!used.has(name)) return name;
  }
}

/** The names of the assemblies on the drawing, in drawing order. */
export function assemblyNames(members: MemberDraft[], panels: PanelDraft[] = []): string[] {
  const out: string[] = [];
  for (const x of [...members, ...panels]) if (x.assembly && !out.includes(x.assembly)) out.push(x.assembly);
  return out;
}

/** The pieces of assembly `name`. */
export function assemblyIndices(members: MemberDraft[], name: string): number[] {
  return members.flatMap((m, i) => (m.assembly === name ? [i] : []));
}

/**
 * What picking `indices` selects: each piece with its whole assembly, except the pieces of the open
 * assembly (`open`), which are picked one by one. Order is kept, each index once.
 */
export function expandPick(members: MemberDraft[], indices: number[], open: string | null): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (i: number) => {
    if (!seen.has(i)) {
      seen.add(i);
      out.push(i);
    }
  };
  for (const i of indices) {
    const name = members[i]?.assembly;
    if (name && name !== open) assemblyIndices(members, name).forEach(add);
    else add(i);
  }
  return out;
}

/** The assemblies wholly in the selection, by name. */
export function wholeAssemblies(members: MemberDraft[], sel: number[]): string[] {
  const set = new Set(sel);
  return assemblyNames(sel.map((i) => members[i]).filter(Boolean)).filter((n) => assemblyIndices(members, n).every((i) => set.has(i)));
}

/** "Sklop 3": one past the highest number in use, or the first free name starting with `base`. */
export function nextAssemblyName(members: MemberDraft[], panels: PanelDraft[] = [], base = "Sklop"): string {
  const used = new Set(assemblyNames(members, panels));
  if (base !== "Sklop" && !used.has(base)) return base;
  return numberedName(base, base === "Sklop" ? 1 : 2, used);
}

/** A name like "Krilo" for joining the selection: the group they all share, else "Sklop N". */
export function suggestAssemblyName(members: MemberDraft[], panels: PanelDraft[], sel: number[]): string {
  const groups = [...new Set(sel.map((i) => members[i]?.group).filter(Boolean))];
  // Template groups are named "Krilo – ram", "Krilo – ispuna": the common start names the whole.
  const heads = [...new Set(groups.map((g) => g.split(" – ")[0].trim()))];
  const base = heads.length === 1 && heads[0] && heads[0] !== "Delovi" && heads[0] !== "Novi delovi" ? heads[0] : "Sklop";
  const own = wholeAssemblies(members, sel);
  if (own.length === 1 && base === "Sklop") return own[0];
  return nextAssemblyName(
    members.map((m, i) => (sel.includes(i) ? { ...m, assembly: undefined } : m)),
    panels,
    base,
  );
}

/**
 * Joins the pieces `sel` and the plates `plates` into assembly `name`. Pieces taken from other
 * assemblies leave them; an assembly left with nothing is gone.
 */
export function joinAssembly(
  members: MemberDraft[],
  panels: PanelDraft[],
  sel: number[],
  plates: number[],
  name: string,
): { members: MemberDraft[]; panels: PanelDraft[] } {
  const set = new Set(sel);
  const plateSet = new Set(plates);
  // Plates of an assembly taken whole go along, even when they lie off its bars.
  const taken = new Set(wholeAssemblies(members, sel));
  return {
    members: members.map((m, i) => (set.has(i) ? { ...m, assembly: name } : m)),
    panels: panels.map((p, k) => (plateSet.has(k) || (p.assembly && taken.has(p.assembly)) ? { ...p, assembly: name } : p)),
  };
}

/** The drawing without pieces `indices`; an assembly removed whole takes its plates with it. */
export function withoutPieces(members: MemberDraft[], panels: PanelDraft[], indices: number[]): { members: MemberDraft[]; panels: PanelDraft[] } {
  const drop = new Set(indices);
  const gone = new Set(wholeAssemblies(members, indices));
  return {
    members: members.filter((_, i) => !drop.has(i)),
    panels: gone.size ? panels.filter((p) => !p.assembly || !gone.has(p.assembly)) : panels,
  };
}

/** Takes pieces `indices` out of their assembly `name`; with the last of them its plates are let go too. */
export function leaveAssembly(members: MemberDraft[], panels: PanelDraft[], indices: number[], name: string): { members: MemberDraft[]; panels: PanelDraft[]; empty: boolean } {
  const set = new Set(indices);
  const empty = assemblyIndices(members, name).every((i) => set.has(i));
  if (empty) return { ...splitAssemblies(members, panels, [name]), empty };
  return {
    members: members.map((m, i) => {
      if (!set.has(i) || m.assembly !== name) return m;
      const { assembly: _a, ...rest } = m;
      void _a;
      return rest;
    }),
    panels,
    empty,
  };
}

/** Splits the assemblies `names` back into loose pieces and plates. */
export function splitAssemblies(members: MemberDraft[], panels: PanelDraft[], names: string[]): { members: MemberDraft[]; panels: PanelDraft[] } {
  const set = new Set(names);
  const loose = <T extends { assembly?: string }>(x: T): T => {
    if (!x.assembly || !set.has(x.assembly)) return x;
    const { assembly: _gone, ...rest } = x;
    void _gone;
    return rest as T;
  };
  return { members: members.map(loose), panels: panels.map(loose) };
}

/** Renames assembly `from` to `to` on every piece and plate. */
export function renameAssembly(members: MemberDraft[], panels: PanelDraft[], from: string, to: string): { members: MemberDraft[]; panels: PanelDraft[] } {
  return {
    members: members.map((m) => (m.assembly === from ? { ...m, assembly: to } : m)),
    panels: panels.map((p) => (p.assembly === from ? { ...p, assembly: to } : p)),
  };
}

/**
 * Copies of whole assemblies become assemblies of their own: "Krilo" copied next to "Krilo" is
 * "Krilo 2". Names not on the drawing yet (pasted after cutting, a saved part) are kept. Inside an
 * open assembly (`keep`) everything added goes into it, like a bar drawn there: a piece outside it
 * would be locked. `batch` splits the copies into that many pieces each, every batch a new instance
 * (an array of copies), with an equal share of the plates.
 */
export function freshAssemblies(
  members: MemberDraft[],
  panels: PanelDraft[],
  copies: MemberDraft[],
  plates: PanelDraft[] = [],
  keep: string | null = null,
  batch = copies.length,
): { members: MemberDraft[]; panels: PanelDraft[] } {
  if (keep) {
    const into = <T extends { assembly?: string }>(x: T): T => (x.assembly === keep ? x : { ...x, assembly: keep });
    return { members: copies.map(into), panels: plates.map(into) };
  }
  const used = new Set(assemblyNames(members, panels));
  // Names the copies bring along are not given to others, or two assemblies would become one.
  const reserved = new Set([...used, ...assemblyNames(copies, plates)]);
  const fresh = (name: string): string => {
    // A longer number is part of the name ("Nalog 20261213001"), not a count to go on from.
    const m = /^(.*?)\s*(\d{1,6})$/.exec(name);
    const counted = m && !/\d$/.test(m[1]) ? m : null;
    return numberedName(counted ? counted[1] : name, counted ? Number(counted[2]) + 1 : 2, reserved);
  };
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
      const name = x.assembly;
      if (!name) return x;
      let to = map.get(name);
      if (!to) {
        to = used.has(name) ? fresh(name) : name;
        map.set(name, to);
        used.add(to);
        reserved.add(to);
      }
      return to === name ? x : { ...x, assembly: to };
    };
    outMembers.push(...chunk.map(rename));
    outPlates.push(...plates.slice(b * plateShare, (b + 1) * plateShare).map(rename));
  });
  return { members: outMembers, panels: outPlates };
}

/** One kind of assembly for the cut list: identical ones counted together. */
export interface AssemblyRow {
  /** The names of the identical assemblies, "Levo krilo", "Desno krilo". */
  names: string[];
  quantity: number;
  /** Its pieces by position number, with how many of each in one assembly. */
  parts: { no: number; quantity: number }[];
  plates: number;
  /** Weight of one assembly, kg: its bars and plates. */
  weightKg: number;
}

/**
 * The assemblies of the drawing for the cut list: two assemblies are the same when they are made of
 * the same positions in the same numbers, with the same plates.
 */
export function assemblyRows(
  members: MemberDraft[],
  panels: PanelDraft[],
  memberPos: number[],
  weightOf: (no: number) => number,
): AssemblyRow[] {
  const rows = new Map<string, AssemblyRow>();
  for (const name of assemblyNames(members, panels)) {
    const count = new Map<number, number>();
    for (const i of assemblyIndices(members, name)) {
      const no = memberPos[i];
      if (no) count.set(no, (count.get(no) ?? 0) + 1);
    }
    const parts = [...count].sort((a, b) => a[0] - b[0]).map(([no, quantity]) => ({ no, quantity }));
    const own = panels.filter((p) => p.assembly === name);
    const plates = own.length;
    if (!parts.length && !plates) continue;
    const key = `${parts.map((p) => `${p.no}x${p.quantity}`).join(",")}|${own.map(panelKey).sort().join(";")}`;
    const row = rows.get(key);
    if (row) {
      row.quantity++;
      row.names.push(name);
    } else {
      rows.set(key, { names: [name], quantity: 1, parts, plates, weightKg: parts.reduce((s, p) => s + weightOf(p.no) * p.quantity, 0) + own.reduce((s, p) => s + panelArea(p).kg, 0) });
    }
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
  const around = assemblyNames(on).filter((name) => {
    const list = members.filter((m) => m.assembly === name);
    return [0, 1, 2].every((k) => {
      const xs = list.flatMap((m) => [m.a[k], m.b[k]]);
      return c[k] >= Math.min(...xs) - 60 && c[k] <= Math.max(...xs) + 60;
    });
  });
  return around.length === 1 ? around[0] : undefined;
}

/**
 * The assembly a click on plate `p` picks whole: its own, when that one has pieces and is not the
 * one open. Null when the plate is picked alone.
 */
export function plateOwner(members: MemberDraft[], p: PanelDraft | undefined, open: string | null): string | null {
  const name = p?.assembly;
  return name && name !== open && members.some((m) => m.assembly === name) ? name : null;
}

/** Inside an open assembly, the plates outside it stand still like its other pieces. */
export function plateLocked(p: PanelDraft | undefined, open: string | null): boolean {
  return !!open && p?.assembly !== open;
}

/** Plates `ks` put into assembly `name`, or taken out of theirs when `name` is null. */
export function setPlatesAssembly(panels: PanelDraft[], ks: number[], name: string | null): PanelDraft[] {
  const set = new Set(ks);
  return panels.map((p, k) => {
    if (!set.has(k)) return p;
    const { assembly: _a, ...rest } = p;
    void _a;
    return name ? { ...rest, assembly: name } : rest;
  });
}
