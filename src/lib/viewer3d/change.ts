import { putIn } from "@/lib/assembly";
import { sectionFrame, type SectionLie } from "@/lib/joints";
import { FLIP_PLACE } from "@/lib/mirror";
import { followPanels, panelNormal, panelSize } from "@/lib/panels";
import { addCopies, platesWith } from "@/lib/parts";
import { resizeCut } from "@/lib/plates";
import { setLength } from "@/lib/sketch/ops";
import { pullCut, stretch } from "@/lib/sketch/stretch";
import type { MemberDraft, PanelDraft, ProfileKind, ProfileLite, Vec3 } from "@/lib/types";
import { MIN_PULL, type PlateEdge, type PullSpot } from "./aims";
import type { Copies } from "./typed";
import { add, dot, mul, roundPoint, sub, turnVector } from "./vec";

/*
 * What the 3D tools do to the drawing: pieces and plates moved or turned, copies of them in a row or
 * around a point, and ends pulled longer. All of it returns a new drawing and leaves the old one be.
 */

export interface Drawing {
  members: MemberDraft[];
  panels: PanelDraft[];
}

/** What a tool works on: pieces, or one plate of its own shape. */
export interface Target {
  members: number[];
  plate: number | null;
}

/** A move by `d`, or a turn by `deg` about the line through `c` along the unit `axis`. */
export type Change = { kind: "shift"; d: Vec3 } | { kind: "turn"; c: Vec3; axis: Vec3; deg: number };

const times = (ch: Change, k: number): Change => (ch.kind === "shift" ? { ...ch, d: mul(ch.d, k) } : { ...ch, deg: ch.deg * k });

/** Most pieces a project can be saved with (the save refuses more). */
export const MAX_PIECES = 2000;

/** Turns that leave the section looking the same: a tube is the same upside down, a square one on every side. */
export const SAME_AFTER: Partial<Record<ProfileKind, number>> = { rect_tube: 180, flat_bar: 180, square_tube: 90, square_bar: 90 };

/**
 * The `turned` and `roll` that point the larger side of the section of the piece from `a` to `b`
 * along `want`. With `kind`, the plainest of the turns that look the same is taken.
 */
export function lieToward(a: Vec3, b: Vec3, want: Vec3, kind?: ProfileKind): SectionLie {
  const f = sectionFrame(a, b);
  if (!f) return {};
  if (kind === "round_tube" || kind === "round_bar") return {};
  let deg = Math.round(((Math.atan2(dot(want, f.ey), dot(want, f.ex)) * 180) / Math.PI) * 100) / 100;
  const same = kind && SAME_AFTER[kind];
  if (same) deg = deg - Math.round(deg / same) * same;
  const is = (v: number) => Math.abs(deg - v) < 0.02;
  if (is(0)) return {};
  if (is(90) || (same === 180 && is(-90))) return { turned: true };
  if (is(-90)) return { turned: true, roll: 180 };
  if (is(180) || is(-180)) return { roll: 180 };
  return { roll: deg };
}

/** A rigid motion: where points go (`at`) and how directions turn (`turn`). */
export interface Motion {
  at: (p: Vec3) => Vec3;
  turn: (v: Vec3) => Vec3;
}

/** The piece moved by a rigid motion, its section with it. */
export function carryMember(m: MemberDraft, { at, turn }: Motion, kind?: ProfileKind): MemberDraft {
  const out: MemberDraft = { ...m, a: at(m.a), b: at(m.b) };
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return out;
  delete out.turned;
  delete out.roll;
  // Holes and hardware sit on a side of the section, so there only the very same turn will do.
  const plain = m.holes?.length || m.fittings?.length ? undefined : kind;
  return { ...out, ...lieToward(out.a, out.b, turn(f.ex), plain) };
}

/** The motion that turns about the line through `c` along `axis`. */
const turning = (c: Vec3, axis: Vec3, deg: number): Motion => ({ at: (p) => roundPoint(add(c, turnVector(sub(p, c), axis, deg))), turn: (v) => turnVector(v, axis, deg) });

/** The piece turned about the line through `c` along `axis`, its section with it. */
export const turnMember = (m: MemberDraft, c: Vec3, axis: Vec3, deg: number, kind?: ProfileKind): MemberDraft => carryMember(m, turning(c, axis, deg), kind);

/** The way of a plate's normal that counts as its "+" side: up, or along the axis it faces (see planFill). */
function plusSide(n: Vec3): Vec3 {
  const k = [0, 1, 2].reduce((b, i) => (Math.abs(n[i]) > Math.abs(n[b]) + 1e-6 ? i : b), 0);
  return n[k] < 0 ? mul(n, -1) : n;
}

/** The plate moved by a rigid motion. */
export function carryPanel(p: PanelDraft, { at, turn }: Motion): PanelDraft {
  const out: PanelDraft = { ...p, origin: at(p.origin), u: roundPoint(turn(p.u)), v: roundPoint(turn(p.v)) };
  if (p.place && dot(turn(plusSide(panelNormal(p))), plusSide(panelNormal(out))) < 0) out.place = FLIP_PLACE[p.place];
  return out;
}

export const turnPanel = (p: PanelDraft, c: Vec3, axis: Vec3, deg: number): PanelDraft => carryPanel(p, turning(c, axis, deg));

const kindOf = (byCode: Map<string, ProfileLite>, m: MemberDraft) => byCode.get(m.profileCode)?.kind;

/** The drawing with `target` moved or turned; plates on the pieces go along. */
export function changed({ members, panels }: Drawing, byCode: Map<string, ProfileLite>, target: Target, ch: Change): Drawing {
  const set = new Set(target.members);
  if (ch.kind === "shift") {
    const at = (p: Vec3) => roundPoint(add(p, ch.d));
    if (target.plate !== null) return { members, panels: panels.map((p, k) => (k === target.plate ? { ...p, origin: at(p.origin) } : p)) };
    const next = members.map((m, i) => (set.has(i) ? { ...m, a: at(m.a), b: at(m.b) } : m));
    return { members: next, panels: followPanels(members, next, panels) };
  }
  const sheets = new Set(target.plate === null ? platesWith(members, panels, target.members) : [target.plate]);
  return {
    members: set.size ? members.map((m, i) => (set.has(i) ? turnMember(m, ch.c, ch.axis, ch.deg, kindOf(byCode, m)) : m)) : members,
    panels: sheets.size ? panels.map((p, k) => (sheets.has(k) ? turnPanel(p, ch.c, ch.axis, ch.deg) : p)) : panels,
  };
}

/** A trial move, to see which plates the pieces carry. */
const TRIAL: Vec3 = [137, 0, 0];

/** Whether the trial move took plate `p` along whole (as `q`), not stretched with its frame. */
const carried = (p: PanelDraft, q: PanelDraft) =>
  Math.abs(q.origin[0] - p.origin[0] - TRIAL[0]) < 0.2 && q.u.every((c, i) => Math.abs(c - p.u[i]) < 0.2) && q.v.every((c, i) => Math.abs(c - p.v[i]) < 0.2);

/** The pieces and plates that go along when `target` is moved. */
export function movingParts(d: Drawing, byCode: Map<string, ProfileLite>, target: Target): { members: number[]; plates: number[] } {
  if (target.plate !== null) return { members: target.members, plates: [target.plate] };
  const trial = target.members.length ? changed(d, byCode, target, { kind: "shift", d: TRIAL }).panels : d.panels;
  return { members: target.members, plates: trial.flatMap((q, k) => (q !== d.panels[k] && carried(d.panels[k], q) ? [k] : [])) };
}

/** The plates copied along with `target`. */
export const platesOf = ({ members, panels }: Drawing, target: Target) => (target.plate === null ? platesWith(members, panels, target.members) : [target.plate]);

/**
 * Copies of `target`, the last one changed by `ch` (`divide`) or each one changed by `ch` from the one
 * before. A copy that a full circle brings back onto the original is left out.
 */
export function copied(
  drawing: Drawing,
  byCode: Map<string, ProfileLite>,
  target: Target,
  ch: Change,
  { n, divide }: Copies,
  open: string | null,
): (Drawing & { target: Target }) | { error: string } {
  if (drawing.members.length + n * target.members.length > MAX_PIECES || n > 500) return { error: `Previše kopija: projekat može imati najviše ${MAX_PIECES} delova` };
  const pieces = target.members.map((i) => drawing.members[i]);
  const sheets = platesOf(drawing, target).map((k) => {
    const p = drawing.panels[k];
    if (target.plate === null) return p;
    // A plate copied on its own leaves its assembly, unless it goes into the open one.
    return putIn(p, open ?? undefined);
  });
  let { members, panels } = drawing;
  const added: number[] = [];
  for (let k = 1; k <= n; k++) {
    const step = times(ch, divide ? k / n : k);
    if (step.kind === "turn" && Math.abs(step.deg) > 0 && Math.abs(step.deg / 360 - Math.round(step.deg / 360)) < 1e-6) continue;
    const turn = step.kind === "turn" ? step : null;
    const r = addCopies(
      members,
      panels,
      turn ? pieces.map((m) => turnMember(m, turn.c, turn.axis, turn.deg, kindOf(byCode, m))) : pieces,
      turn ? sheets.map((p) => turnPanel(p, turn.c, turn.axis, turn.deg)) : sheets,
      step.kind === "shift" ? step.d : [0, 0, 0],
      open,
    );
    members = r.members;
    panels = r.panels;
    added.push(...r.added);
  }
  return { members, panels, target: { members: added, plate: target.plate === null ? null : panels.length - 1 } };
}

// ---- pulling ----

/** What is pulled: ends of bars (several parallel ones together), or an edge of a plate. `whole` takes everything past the end along. */
export interface Pull {
  ends: { i: number; end: "a" | "b" }[];
  edge: { k: number; edge: PlateEdge } | null;
  whole: boolean;
}

/** The ends pulled with `spot`: those of the other selected bars that point the same way. */
export function pulledWith(members: MemberDraft[], selected: number[], spot: PullSpot, whole: boolean): Pull {
  if (spot.kind === "plate") return { ends: [], edge: { k: spot.index, edge: spot.edge }, whole: false };
  const ends: Pull["ends"] = [{ i: spot.index, end: spot.end }];
  if (!whole && selected.includes(spot.index)) {
    for (const i of selected) {
      const f = i === spot.index ? null : sectionFrame(members[i].a, members[i].b);
      const c = f ? dot(f.dir, spot.dir) : 0;
      if (Math.abs(c) > 0.9999) ends.push({ i, end: c > 0 ? "b" : "a" });
    }
  }
  return { ends, edge: null, whole };
}

function pullPlate(p: PanelDraft, edge: PlateEdge, delta: number): PanelDraft {
  const { w, h } = panelSize(p);
  const along = edge[0] === "u";
  const back = edge[1] === "-";
  const e1 = mul(p.u, 1 / w);
  const e2 = mul(p.v, 1 / h);
  if (p.cut?.shape === "circle") {
    // A disc changes its diameter: the far side stays, and it stays centred the other way.
    const d = w + delta;
    const shift = add(mul(along ? e1 : e2, back ? -delta : 0), mul(along ? e2 : e1, -delta / 2));
    return { ...p, origin: roundPoint(add(p.origin, shift)), u: roundPoint(mul(e1, d)), v: roundPoint(mul(e2, d)), cut: resizeCut(p.cut, w, h, d, d) };
  }
  const [w1, h1] = along ? [w + delta, h] : [w, h + delta];
  return {
    ...p,
    origin: back ? roundPoint(add(p.origin, mul(along ? e1 : e2, -delta))) : p.origin,
    u: roundPoint(mul(e1, w1)),
    v: roundPoint(mul(e2, h1)),
    ...(p.cut && { cut: resizeCut(p.cut, w, h, w1, h1) }),
  };
}

/** The drawing with the ends (or the edge) pulled `delta` mm out along `dir`. */
export function pulled({ members, panels }: Drawing, pull: Pull, dir: Vec3, delta: number): Drawing | { error: string } {
  if (pull.edge) {
    const { k, edge } = pull.edge;
    const { w, h } = panelSize(panels[k]);
    if ((edge[0] === "u" ? w : h) + delta < MIN_PULL) return { error: "Ploča bi ostala bez širine" };
    return { members, panels: panels.map((p, j) => (j === k ? pullPlate(p, edge, delta) : p)) };
  }
  let next: MemberDraft[];
  if (pull.whole) {
    const { i, end } = pull.ends[0];
    const m = members[i];
    const tip = dot(m[end], dir);
    const root = dot(m[end === "a" ? "b" : "a"], dir);
    // Where the gap is widest along the bar pulled; everything past it goes along.
    const at = pullCut(members, dir, tip, root) ?? (tip + root) / 2;
    const r = stretch(members, dir, at > root ? at : (tip + root) / 2, delta);
    if ("error" in r) return r;
    next = r.members;
  } else {
    const ends = new Map(pull.ends.map((e) => [e.i, e.end]));
    const lengths = pull.ends.map(({ i }) => sectionFrame(members[i].a, members[i].b)?.length ?? 0);
    if (Math.min(...lengths) + delta < MIN_PULL) return { error: "Šipka bi ostala bez dužine" };
    next = members.map((m, i) => {
      const end = ends.get(i);
      return end ? setLength(m, (sectionFrame(m.a, m.b)?.length ?? 0) + delta, end === "a" ? "b" : "a") : m;
    });
  }
  return { members: next, panels: followPanels(members, next, panels) };
}

