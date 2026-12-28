import { tr } from "@/lib/i18n";
import { assemblyNames, cleanName, freeLink, levels, linkOf, mirroredPath, movePath, pathIn, rebase, titleOf, withLink, within } from "@/lib/assembly";
import { sectionFrame } from "@/lib/joints";
import { mirrorMember, mirrorPanel } from "@/lib/mirror";
import { numberCopies } from "@/lib/sketch/labels";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { carryMember, carryPanel, SAME_AFTER, type Drawing, type Motion } from "@/lib/viewer3d/change";
import { add, cross, dot, len, mul, roundPoint, sub, turnVector, unitVector } from "@/lib/viewer3d/vec";

/*
 * Linked copies of an assembly (components). The copies are ordinary pieces and plates at
 * their own places, so the cut list, the prices and the drawings know nothing of them; only the number
 * in their names says they are the same (see lib/assembly). Nothing says where a copy stands: the
 * motion that brings one onto another is found from the pieces themselves, which come in the same
 * order in all of them. After each change `syncLinked` finds the copy that was changed and makes the
 * same change in the others.
 */

type Profiles = Map<string, ProfileLite>;

/** What one assembly is made of, and where in the drawing's lists. */
interface Content {
  path: string;
  members: MemberDraft[];
  panels: PanelDraft[];
  at: number[];
  panelsAt: number[];
}

/** How one copy lies to another: mirrored in x = 0 or not, then turned and moved. */
export interface Pose extends Motion {
  flip: boolean;
}

function contentOf(d: Drawing, path: string): Content {
  const at = d.members.flatMap((m, i) => (within(m.assembly, path) ? [i] : []));
  const panelsAt = d.panels.flatMap((p, k) => (within(p.assembly, path) ? [k] : []));
  return { path, at, panelsAt, members: at.map((i) => d.members[i]), panels: panelsAt.map((k) => d.panels[k]) };
}

const pointsOf = (c: Pick<Content, "members" | "panels">): Vec3[] => [
  ...c.members.flatMap((m) => [m.a, m.b]),
  ...c.panels.flatMap((p) => [p.origin, add(p.origin, p.u), add(p.origin, p.v)]),
];

/** Text that is the same for equal values, however their keys are ordered (jsonb reorders them). */
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join()}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => `${k}:${canon(x)}`)
          .join()}}`
      : String(v);

/** By how many degrees the section can be turned and still look the same; 0 for any angle. Holes and hardware fix it. */
function symmetry(m: MemberDraft, byCode: Profiles): number {
  if (m.holes?.length || m.fittings?.length) return 360;
  const kind = byCode.get(m.profileCode)?.kind;
  if (kind === "round_tube" || kind === "round_bar") return 0;
  return (kind && SAME_AFTER[kind]) || 360;
}

/** Everything about a piece but its place, its name and its group. */
const memberTraits = (m: MemberDraft, path: string) =>
  canon([
    m.profileCode,
    !!m.miterA,
    !!m.miterB,
    !!m.fitA,
    !!m.fitB,
    m.holes?.length ? m.holes : 0,
    m.fittings?.length ? m.fittings : 0,
    rebase(m.assembly!, path, null) ?? "",
  ]);

const panelTraits = (p: PanelDraft, path: string) => canon([p.material, p.side, p.inset ?? 0, p.cut ?? 0, rebase(p.assembly!, path, null) ?? ""]);

const mirrored = (c: Content): Content => ({
  ...c,
  members: c.members.map((m) => ({ ...mirrorMember(m, 0, 0), assembly: mirroredPath(m.assembly, c.path) })),
  panels: c.panels.map((p) => ({ ...mirrorPanel(p, 0, 0), assembly: mirroredPath(p.assembly, c.path) })),
});

/** A frame on three points, or on two and a direction: e1 along them, e3 square to all. */
function frameOn(p0: Vec3, p1: Vec3, side: Vec3): [Vec3, Vec3, Vec3] | null {
  const e1 = unitVector(sub(p1, p0));
  const n = cross(e1, side);
  if (len(n) < 1e-6) return null;
  const e3 = unitVector(n);
  return [e1, cross(e3, e1), e3];
}

/** The turn (axis and degrees) that carries frame `f` onto frame `g`. */
function turnBetween(f: [Vec3, Vec3, Vec3], g: [Vec3, Vec3, Vec3]): { axis: Vec3; deg: number } {
  // Row i, column j of the turn: the sum of g's i times f's j.
  const r = [0, 1, 2].map((i) => [0, 1, 2].map((j) => f.reduce((s, e, k) => s + g[k][i] * e[j], 0)));
  const cos = Math.max(-1, Math.min(1, (r[0][0] + r[1][1] + r[2][2] - 1) / 2));
  const skew: Vec3 = [r[2][1] - r[1][2], r[0][2] - r[2][0], r[1][0] - r[0][1]];
  let deg = (Math.atan2(len(skew) / 2, cos) * 180) / Math.PI;
  if (deg < 0.004) return { axis: [0, 1, 0], deg: 0 };
  let axis: Vec3;
  if (deg < 179) axis = unitVector(skew);
  else {
    // Near half a turn the skew part fades out; a column of its symmetric part lies along the axis.
    const k = [0, 1, 2].reduce((b, i) => (r[i][i] > r[b][b] ? i : b), 0);
    axis = unitVector([0, 1, 2].map((i) => r[i][k] + r[k][i] + (i === k ? -2 * cos : 0)) as Vec3);
    if (dot(axis, skew) < 0) axis = mul(axis, -1);
  }
  // Points are rounded to 0.1 mm, so a turn that was square or whole comes out a hair off.
  const main = axis.findIndex((v) => Math.abs(v) > 0.99999);
  if (main >= 0) axis = [0, 1, 2].map((i) => (i === main ? Math.sign(axis[main]) : 0)) as Vec3;
  const half = Math.round(deg * 2) / 2;
  if (Math.abs(deg - half) < 0.02) deg = half;
  return { axis, deg };
}

/**
 * The motion that brings `from` onto `to`, piece by piece in order, or null when they are not the
 * same thing. `flip` mirrors it first. `slack` allows that many mm between them.
 */
function poseBetween(from: Content, to: Content, flip: boolean, byCode: Profiles, slack = 0): Pose | null {
  if (from.members.length !== to.members.length || from.panels.length !== to.panels.length) return null;
  const src = flip ? mirrored(from) : from;
  if (src.members.some((m, i) => memberTraits(m, from.path) !== memberTraits(to.members[i], to.path))) return null;
  if (src.panels.some((p, k) => panelTraits(p, from.path) !== panelTraits(to.panels[k], to.path))) return null;
  const ps = pointsOf(src);
  const qs = pointsOf(to);
  if (!ps.length) return null;
  const far = (d: (i: number) => number) => ps.reduce((b, _, i) => (d(i) > d(b) ? i : b), 0);
  const i1 = far((i) => len(sub(ps[i], ps[0])));
  if (len(sub(ps[i1], ps[0])) < 1) return null;
  const dir = unitVector(sub(ps[i1], ps[0]));
  const off = (i: number) => len(cross(dir, sub(ps[i], ps[0])));
  const i2 = far(off);
  let sides: [Vec3, Vec3];
  if (off(i2) > 5) sides = [sub(ps[i2], ps[0]), sub(qs[i2], qs[0])];
  else {
    // All on one line: the section that shows best how it is turned tells the rest.
    const k = src.members.reduce((b, m, i) => (symmetry(m, byCode) > symmetry(src.members[b], byCode) ? i : b), 0);
    const f = sectionFrame(src.members[k].a, src.members[k].b, src.members[k]);
    const g = sectionFrame(to.members[k].a, to.members[k].b, to.members[k]);
    if (!f || !g) return null;
    sides = [f.ex, g.ex];
  }
  const f = frameOn(ps[0], ps[i1], sides[0]);
  const g = frameOn(qs[0], qs[i1], sides[1]);
  if (!f || !g) return null;
  const { axis, deg } = turnBetween(f, g);
  const turn = (v: Vec3) => (deg ? turnVector(v, axis, deg) : v);
  const gaps = ps.map((p, i) => sub(qs[i], turn(p)));
  const square = Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-9;
  let shift = mul(
    gaps.reduce((s, v) => add(s, v)),
    1 / gaps.length,
  );
  if (square) shift = roundPoint(shift);
  const limit = (square ? 0.15 : 0.5) + slack;
  if (gaps.some((v) => len(sub(v, shift)) > limit)) return null;
  for (let i = 0; i < src.members.length; i++) {
    const a = sectionFrame(src.members[i].a, src.members[i].b, src.members[i]);
    const b = sectionFrame(to.members[i].a, to.members[i].b, to.members[i]);
    const same = symmetry(to.members[i], byCode);
    if (!a || !b || !same) continue;
    const ex = turn(a.ex);
    const t = (Math.atan2(dot(ex, b.ey), dot(ex, b.ex)) * 180) / Math.PI / same;
    if (Math.abs(t - Math.round(t)) * same > 0.3) return null;
  }
  return { flip, turn, at: (p) => roundPoint(add(turn(p), shift)) };
}

const flipBetween = (a: string, b: string) => linkOf(a)?.sign !== linkOf(b)?.sign;

/** Whether two assemblies of the drawing are the same thing, standing elsewhere: 1, or -1 when one is the other mirrored. */
export function sameShape(d: Drawing, a: string, b: string, byCode: Profiles): 1 | -1 | null {
  const [x, y] = [contentOf(d, a), contentOf(d, b)];
  return poseBetween(x, y, false, byCode) ? 1 : poseBetween(x, y, true, byCode) ? -1 : null;
}

const posedMember = (m: MemberDraft, pose: Pose, byCode: Profiles) => carryMember(pose.flip ? mirrorMember(m, 0, 0) : m, pose, byCode.get(m.profileCode)?.kind);
const posedPanel = (p: PanelDraft, pose: Pose) => carryPanel(pose.flip ? mirrorPanel(p, 0, 0) : p, pose);

/** `list` with the items at `at` replaced by `next`: in their places as far as they go, the rest at the end, so the order inside an assembly holds. */
function replaceAt<T>(list: T[], at: number[], next: T[]): T[] {
  const gone = new Set(at.slice(next.length));
  const put = new Map(at.map((i, k) => [i, next[k]]));
  return [...list.flatMap((x, i) => (gone.has(i) ? [] : [put.get(i) ?? x])), ...next.slice(at.length)];
}

/** The items of the changed copy with, for each, the one of the copy before the change it was. */
function origins<T>(was: T[], now: T[]): (number | null)[] {
  const index = new Map(was.map((x, j) => [x, j]));
  return now.map((x, i) => index.get(x) ?? (was.length === now.length ? i : null));
}

/**
 * The drawing after a change (`before` → `after`), with the change made to one copy of a linked
 * assembly made to all of them. Moving or turning a whole copy changes nothing in the others. A copy
 * that is no longer the same thing as the changed one was is let go from the link. `open` is the
 * assembly being worked in: its change wins when several copies changed.
 */
export function syncLinked(before: Drawing, after: Drawing, byCode: Profiles, open: string | null = null): Drawing {
  const marked = (x: { assembly?: string }) => !!x.assembly?.includes("⧉");
  if (before === after || !(after.members.some(marked) || after.panels.some(marked))) return after;
  const byLink = new Map<number, string[]>();
  for (const path of assemblyNames(after.members, after.panels)) {
    const link = linkOf(path);
    if (link) byLink.set(link.id, [...(byLink.get(link.id) ?? []), path]);
  }
  const depth = (paths: string[]) => Math.max(...paths.map((p) => levels(p).length));
  // The inner ones first: what an outer one holds is then already in step.
  const ids = [...byLink].filter(([, paths]) => paths.length > 1).sort((a, b) => depth(b[1]) - depth(a[1]));
  let out = after;
  for (const [id] of ids) {
    // Read again: an outer copy rebuilt, or an inner one let go, may have changed the paths.
    const paths = assemblyNames(out.members, out.panels).filter((p) => linkOf(p)?.id === id);
    const copies = paths.map((path) => {
      const now = contentOf(out, path);
      const was = contentOf(before, path);
      const there = was.at.length + was.panelsAt.length > 0;
      const same = there && was.members.length === now.members.length && was.panels.length === now.panels.length;
      const still = same && now.members.every((m, i) => m === was.members[i]) && now.panels.every((p, k) => p === was.panels[k]);
      return { now, was: there ? was : null, changed: there && !still && !poseBetween(was, now, false, byCode) };
    });
    const changed = copies.filter((c) => c.changed);
    const src = changed.find((c) => open && within(open, c.now.path)) ?? changed[0];
    if (!src?.was) continue;
    if (changed.length > 1 && copies.every((c) => c === src || poseBetween(src.now, c.now, flipBetween(src.now.path, c.now.path), byCode))) continue;
    const memberFrom = origins(src.was.members, src.now.members);
    const panelFrom = origins(src.was.panels, src.now.panels);
    for (const c of copies) {
      if (c === src) continue;
      // Unchanged itself (or moved as a whole), it is taken where it stands now.
      const base = c.changed ? c.was! : c.now;
      const path = c.now.path;
      const flip = flipBetween(src.now.path, path);
      const pose = poseBetween(src.was, base, flip, byCode, 1.5);
      if (!pose) {
        out = { ...out, ...movePath(out.members, out.panels, path, withLink(path, null)) };
        continue;
      }
      const place = (assembly: string | undefined) => {
        const to = rebase(assembly!, src.now.path, path);
        return flip ? mirroredPath(to, path) : to;
      };
      const added: MemberDraft[] = [];
      const members = src.now.members.map((m, i) => {
        const j = memberFrom[i];
        if (j !== null && m === src.was!.members[j]) return base.members[j];
        const next = { ...posedMember(m, pose, byCode), assembly: place(m.assembly) };
        if (j !== null) return { ...next, label: base.members[j].label, group: base.members[j].group };
        const [named] = numberCopies([...out.members, ...added], [next]);
        added.push(named);
        return named;
      });
      const panels = src.now.panels.map((p, k) => {
        const j = panelFrom[k];
        if (j !== null && p === src.was!.panels[j]) return base.panels[j];
        const next = { ...posedPanel(p, pose), assembly: place(p.assembly) };
        return j !== null ? { ...next, label: base.panels[j].label, group: base.panels[j].group } : next;
      });
      // The places in the lists as they are now; an earlier copy may have shifted them.
      const { at, panelsAt } = contentOf(out, path);
      out = { members: replaceAt(out.members, at, members), panels: replaceAt(out.panels, panelsAt, panels) };
    }
  }
  return out;
}

/** The linked copies of assembly `path` on the drawing, itself with them. */
export function linkedPaths(d: Drawing, path: string): string[] {
  const id = linkOf(path)?.id;
  return id === undefined ? [] : assemblyNames(d.members, d.panels).filter((p) => linkOf(p)?.id === id);
}

/** `path` after assemblies `from` were given the paths `to`, outer ones first. */
const follow = (path: string, moves: [string, string][]) => moves.reduce((p, [from, to]) => (within(p, from) ? (rebase(p, from, to) ?? p) : p), path);

/** Gives each assembly of `paths` the link `linkFor` says; returns the drawing and their new paths. */
function relink(d: Drawing, paths: string[], linkFor: (i: number) => { id: number; sign: 1 | -1 } | null): Drawing & { paths: string[] } {
  let out = d;
  const moves: [string, string][] = [];
  paths.forEach((path, i) => {
    const from = follow(path, moves);
    const to = withLink(from, linkFor(i));
    out = movePath(out.members, out.panels, from, to);
    moves.push([from, to]);
  });
  return { ...out, paths: paths.map((p) => follow(p, moves)) };
}

/**
 * "Poveži": the assemblies `paths`, which are the same thing, become linked copies of each other (one
 * alone starts a link for its later copies). Null when one of them is something else.
 */
export function linkTogether(d: Drawing, paths: string[], byCode: Profiles): (Drawing & { paths: string[] }) | null {
  const signs = paths.map((p, i) => (i ? sameShape(d, paths[0], p, byCode) : 1));
  if (signs.some((s) => s === null)) return null;
  const id = freeLink(d.members, d.panels);
  return relink(d, paths, (i) => ({ id, sign: signs[i]! }));
}

/** "Učini nezavisnim": the assemblies `paths` stop following the others; several of one link stay linked with each other. */
export function makeUnique(d: Drawing, paths: string[]): Drawing & { paths: string[] } {
  let free = freeLink(d.members, d.panels);
  const groups = new Map<number, { n: number; id: number }>();
  for (const p of paths) {
    const id = linkOf(p)?.id;
    if (id === undefined) continue;
    const g = groups.get(id) ?? { n: 0, id: free++ };
    g.n++;
    groups.set(id, g);
  }
  return relink(d, paths, (i) => {
    const link = linkOf(paths[i]);
    const g = link && groups.get(link.id);
    return link && g && g.n > 1 ? { id: g.id, sign: link.sign } : null;
  });
}

/** A linked assembly of the drawing for each number in use. */
function firstOfLinks(d: Drawing): Map<number, string> {
  const out = new Map<number, string>();
  for (const p of assemblyNames(d.members, d.panels)) {
    const id = linkOf(p)?.id;
    if (id !== undefined && !out.has(id)) out.set(id, p);
  }
  return out;
}

/**
 * Pieces from elsewhere (the clipboard, a saved part) ready to be added to the drawing: their linked
 * assemblies get numbers of their own, unless the drawing has the very same thing under that number.
 */
export function adoptLinks(d: Drawing, items: Drawing, byCode: Profiles): Drawing {
  const taken = firstOfLinks(d);
  let free = Math.max(freeLink(d.members, d.panels), freeLink(items.members, items.panels));
  const ids = new Map<number, number>();
  for (const [id, p] of firstOfLinks(items)) {
    const there = taken.get(id);
    const same = there && poseBetween(contentOf(items, p), contentOf(d, there), flipBetween(p, there), byCode);
    ids.set(id, !there || same ? id : free++);
  }
  if ([...ids].every(([a, b]) => a === b)) return items;
  const path = (p: string) =>
    levels(p).reduce<string | null>((into, level) => {
      const link = linkOf(level);
      return withLink(pathIn(into, titleOf(level)), link && { ...link, id: ids.get(link.id)! });
    }, null)!;
  const set = <T extends { assembly?: string }>(x: T): T => (x.assembly ? { ...x, assembly: path(x.assembly) } : x);
  return { members: items.members.map(set), panels: items.panels.map(set) };
}

/**
 * A saved part ready to be added to the drawing: one assembly called `name`, linked with the copies
 * of the same part already there. A single piece is added as it is.
 */
export function partAsAssembly(d: Drawing, part: Drawing, name: string, byCode: Profiles): Drawing {
  const all = [...part.members, ...part.panels];
  if (all.length < 2 && !all[0]?.assembly) return part;
  // One assembly saved whole stays that one; anything else is put together into one.
  const tops = new Set(all.map((x) => x.assembly && levels(x.assembly)[0]));
  const top = tops.size === 1 && [...tops][0] ? [...tops][0]! : pathIn(null, cleanName(name) || tr("Deo"));
  const into = <T extends { assembly?: string }>(x: T): T => (tops.size === 1 && x.assembly ? x : { ...x, assembly: rebase(x.assembly ?? "", null, top) });
  const own = adoptLinks(d, { members: part.members.map(into), panels: part.panels.map(into) }, byCode);
  const path = assemblyNames(own.members, own.panels)[0];
  if (linkOf(path)) return own;
  const body = contentOf(own, path);
  let link: { id: number; sign: 1 | -1 } | null = null;
  for (const [id, p] of firstOfLinks(d)) {
    const sign = linkOf(p)!.sign;
    if (poseBetween(body, contentOf(d, p), false, byCode)) link = { id, sign };
    else if (poseBetween(body, contentOf(d, p), true, byCode)) link = { id, sign: sign > 0 ? -1 : 1 };
    if (link) break;
  }
  link ??= { id: Math.max(freeLink(d.members, d.panels), freeLink(own.members, own.panels)), sign: 1 };
  return movePath(own.members, own.panels, path, withLink(path, link));
}
