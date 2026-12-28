import { tr } from "@/lib/i18n";
import { toUnit } from "@/lib/format";
import { holeAxis, holeCentre, holeSpans } from "@/lib/holes";
import { sectionFrame } from "@/lib/joints";
import { panelFaces, panelNormal, panelPoint, panelSize } from "@/lib/panels";
import { insideOutline, outlinePoints, rectCut } from "@/lib/plates";
import type { Hole, MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import type { Drawing } from "./change";
import { hit, type Eye, type SnapScene } from "./infer";
import { add, clamp, dot, mul, r1, sub, unitVector } from "./vec";

/*
 * Drilling in the 3D view: where on a bar or a plate the pointer means a hole, and the hole itself,
 * through one wall, the whole bar, or on through everything that lies against it.
 */

type Profiles = Map<string, ProfileLite>;

/** How deep a hole goes: the near wall, the whole bar, or also what touches it behind. */
export type DrillDepth = "wall" | "bar" | "all";

/** Where a hole goes: on a side of a bar, or on a plate from one of its faces (`side` 1 is the one its normal leaves). */
export type DrillSpot =
  | ({ kind: "bar"; index: number } & Pick<Hole, "at" | "axis" | "side"> & { off: number })
  | { kind: "plate"; index: number; x: number; y: number; side: 1 | -1 };

/** Two pieces closer than this lie against each other, mm. */
const TOUCH = 2;
/** The drill has to come this square to a side, as the cosine of the angle. */
const SQUARE = 0.9998;

/** A bar or plate on the drill's way, from where along it to where. */
interface Crossed {
  from: number;
  to: number;
  bar?: { index: number; hole: Omit<Hole, "d"> };
  plate?: { index: number; x: number; y: number };
}

/** The line of the drill: through `c` along the unit `dir`, into the material. */
interface Line {
  c: Vec3;
  dir: Vec3;
}

function acrossBar(m: MemberDraft, index: number, p: ProfileLite | undefined, { c, dir }: Line, d: number): Crossed | null {
  const f = p && sectionFrame(m.a, m.b, m);
  if (!p || !f) return null;
  const [cx, cy] = [dot(dir, f.ex), dot(dir, f.ey)];
  const round = p.kind === "round_tube" || p.kind === "round_bar";
  const axis = Math.abs(cx) > Math.abs(cy) ? "x" : "y";
  const along = axis === "x" ? cx : cy;
  if (Math.abs(along) < SQUARE) return null;
  const rel = sub(c, m.a);
  const at = r1(dot(rel, f.dir));
  const off = r1(dot(rel, axis === "x" ? f.ey : f.ex));
  if (at < 0 || at > f.length || (round && Math.abs(off) > 1)) return null;
  const hole: Omit<Hole, "d"> = { at, axis, side: along > 0 ? -1 : 1, ...(off && !round && { off }), through: true };
  const spans = holeSpans(p, { ...hole, d });
  if (!spans.length) return null;
  if (spans.length < 2) delete hole.through;
  const t = spans.flat().map((s) => -dot(rel, dir) + s * along);
  return { from: Math.min(...t), to: Math.max(...t), bar: { index, hole } };
}

function acrossPlate(p: PanelDraft, index: number, { c, dir }: Line): Crossed | null {
  const n = panelNormal(p);
  const along = dot(dir, n);
  if (Math.abs(along) < SQUARE) return null;
  const { w, h } = panelSize(p);
  const rel = sub(c, p.origin);
  const [x, y] = [r1(dot(rel, unitVector(p.u))), r1(dot(rel, unitVector(p.v)))];
  if (!insideOutline(outlinePoints(p.cut, w, h), [x, y])) return null;
  const t = panelFaces(p).map((z) => (z - dot(rel, n)) * Math.sign(along));
  return { from: Math.min(...t), to: Math.max(...t), plate: { index, x, y } };
}

const sameSpot = (a: Omit<Hole, "d">, b: Omit<Hole, "d">) => a.axis === b.axis && Math.abs(a.at - b.at) < 1 && Math.abs((a.off ?? 0) - (b.off ?? 0)) < 1;

/** The piece with a hole; one already at that very spot is drilled over. */
const withHole = (m: MemberDraft, hole: Hole): MemberDraft => ({
  ...m,
  holes: [...(m.holes ?? []).filter((h) => !sameSpot(h, hole) || (!hole.through && h.side !== hole.side)), hole],
});

function plateWithHole(p: PanelDraft, x: number, y: number, d: number): PanelDraft {
  const { w, h } = panelSize(p);
  const cut = p.cut ?? rectCut(w, h);
  return { ...p, cut: { ...cut, holes: [...cut.holes.filter((q) => Math.hypot(q.x - x, q.y - y) >= 1), { x, y, d }] } };
}

/** The drill's line for a hole at `spot`. */
function lineOf({ members, panels }: Drawing, spot: DrillSpot): Line | null {
  if (spot.kind === "plate") {
    const p = panels[spot.index];
    return p ? { c: panelPoint(p, [spot.x, spot.y]), dir: mul(panelNormal(p), -spot.side) } : null;
  }
  const m = members[spot.index];
  const f = m && sectionFrame(m.a, m.b, m);
  return f ? { c: holeCentre(m, f, { ...spot, d: 1 }), dir: mul(holeAxis(f, spot), -1) } : null;
}

/** The drawing with a hole `d` mm wide at `spot`, and how many bars and plates it went through. */
export function drill(
  drawing: Drawing,
  byCode: Profiles,
  spot: DrillSpot,
  d: number,
  depth: DrillDepth,
): (Drawing & { bars: number; plates: number }) | { error: string } {
  const line = lineOf(drawing, spot);
  if (!line) return { error: tr("Ovde se ne može bušiti") };
  const own =
    spot.kind === "bar"
      ? acrossBar(drawing.members[spot.index], spot.index, byCode.get(drawing.members[spot.index].profileCode), line, d)
      : acrossPlate(drawing.panels[spot.index], spot.index, line);
  if (!own) return { error: spot.kind === "bar" ? tr("Na tom mestu rupa promašuje profil") : tr("Rupa je van ploče") };
  let gone: Crossed[] = [own];
  if (depth === "wall" && own.bar) {
    const near = { ...own.bar.hole };
    delete near.through;
    gone = [{ ...own, bar: { ...own.bar, hole: near } }];
  } else if (depth === "all") {
    const rest = [
      ...drawing.members.flatMap((m, i) => (spot.kind === "bar" && i === spot.index ? [] : (acrossBar(m, i, byCode.get(m.profileCode), line, d) ?? []))),
      ...drawing.panels.flatMap((p, k) => (spot.kind === "plate" && k === spot.index ? [] : (acrossPlate(p, k, line) ?? []))),
    ].sort((a, b) => a.from - b.from);
    let reached = own.to;
    for (const x of rest) {
      // Only what starts where the last one ends: a gap is as far as the drill goes.
      if (x.from < reached - TOUCH || x.to <= reached) continue;
      if (x.from > reached + TOUCH) break;
      gone.push(x);
      reached = x.to;
    }
  }
  const bars = new Map(gone.flatMap((x) => (x.bar ? [[x.bar.index, x.bar.hole]] : [])));
  const plates = new Map(gone.flatMap((x) => (x.plate ? [[x.plate.index, x.plate]] : [])));
  return {
    members: drawing.members.map((m, i) => (bars.has(i) ? withHole(m, { ...bars.get(i)!, d }) : m)),
    panels: plates.size ? drawing.panels.map((p, k) => (plates.has(k) ? plateWithHole(p, plates.get(k)!.x, plates.get(k)!.y, d) : p)) : drawing.panels,
    bars: bars.size,
    plates: plates.size,
  };
}

/** A hole about to be drilled, with what to show of it. */
export interface DrillAim {
  spot: DrillSpot;
  /** The middle of the hole on the surface, the surface's normal and the two directions in it. */
  p: Vec3;
  n: Vec3;
  e: [Vec3, Vec3];
  /** On a bar: the nearer end, the distance from it, and the ends of the line the hole stands on. */
  near?: { end: "a" | "b"; mm: number; rest: number; line: [Vec3, Vec3] };
  label: string;
}

/** How near a line of symmetry the pointer has to be to be caught on it, px. */
export const CATCH_PX = 9;

/** The nearest of `marks` within `reach` of `v`, else `v` rounded to `step`. */
export function settle(v: number, marks: { v: number; label: string }[], reach: number, step: number): { v: number; label: string } {
  const best = marks.reduce<{ v: number; label: string } | null>(
    (b, m) => (Math.abs(m.v - v) <= reach && (!b || Math.abs(m.v - v) < Math.abs(b.v - v)) ? m : b),
    null,
  );
  return best ?? { v: Math.round(v / step) * step, label: "" };
}

/** Where a click would drill, or why not there. */
export function aimDrill(eye: Eye, x: number, y: number, scene: SnapScene, { members, panels }: Drawing, d: number): DrillAim | { error: string } | null {
  const front = hit(eye.ray(x, y), [...scene.bars, ...scene.plates]);
  if (!front) return null;
  const px = eye.mmPerPx(front.p);
  const reach = CATCH_PX * px * (eye.reach ?? 1);
  const step = px < 0.5 ? 1 : px < 2 ? 5 : 10;
  const { s } = front;
  const say = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  if (s.kind === "plate") {
    const p = panels[s.index];
    const { w, h } = panelSize(p);
    const side = dot(front.n, s.e[2]);
    if (Math.abs(side) < 0.5) return { error: tr("Buši se sa lica ploče, ne sa ivice") };
    const rel = sub(front.p, p.origin);
    const had = p.cut?.holes ?? [];
    const at = settle(
      dot(rel, s.e[0]),
      [
        { v: w / 2, label: tr("sredina širine") },
        ...had.flatMap((q) => [
          { v: q.x, label: tr("u liniji sa rupom") },
          { v: w - q.x, label: tr("simetrično") },
        ]),
      ],
      reach,
      step,
    );
    const up = settle(
      dot(rel, s.e[1]),
      [
        { v: h / 2, label: tr("sredina visine") },
        ...had.flatMap((q) => [
          { v: q.y, label: tr("u liniji sa rupom") },
          { v: h - q.y, label: tr("simetrično") },
        ]),
      ],
      reach,
      step,
    );
    const spot = { kind: "plate" as const, index: s.index, x: r1(clamp(at.v, 0, w)), y: r1(clamp(up.v, 0, h)), side: (side > 0 ? 1 : -1) as 1 | -1 };
    const edge = (v: number, size: number) => toUnit(Math.min(v, size - v));
    return {
      spot,
      p: add(panelPoint(p, [spot.x, spot.y]), mul(s.e[2], dot(sub(front.p, p.origin), s.e[2]))),
      n: front.n,
      e: [s.e[0], s.e[1]],
      label: say(tr("{0} i {1} mm od ivica", edge(spot.x, w), edge(spot.y, h)), at.label, up.label),
    };
  }
  const m = members[s.index];
  const along = dot(front.n, s.e[2]);
  if (Math.abs(along) > 0.5) return { error: tr("Ovo je kraj šipke: buši se sa strane") };
  const length = s.h[2] * 2;
  const [nx, ny] = [dot(front.n, s.e[0]), dot(front.n, s.e[1])];
  const axis = Math.abs(nx) > Math.abs(ny) ? ("x" as const) : ("y" as const);
  const side = ((axis === "x" ? nx : ny) > 0 ? 1 : -1) as 1 | -1;
  const o = axis === "x" ? s.e[1] : s.e[0];
  const n = mul(axis === "x" ? s.e[0] : s.e[1], side);
  const [deep, wide] = axis === "x" ? [s.h[0], s.h[1]] : [s.h[1], s.h[0]];
  const rel = sub(front.p, m.a);
  const had = m.holes ?? [];
  const at = settle(
    dot(rel, s.e[2]),
    [
      { v: length / 2, label: tr("sredina šipke") },
      ...had.flatMap((h) => [
        { v: length - h.at, label: tr("simetrično sa rupom") },
        { v: h.at, label: tr("u ravni rupe") },
      ]),
    ],
    reach,
    step,
  );
  const off = s.round
    ? { v: 0, label: "" }
    : settle(
        dot(rel, o),
        [{ v: 0, label: tr("po sredini") }, ...had.filter((h) => h.axis === axis).flatMap((h) => [{ v: h.off ?? 0, label: tr("u liniji sa rupom") }])],
        Math.min(reach, wide * 0.5),
        px < 0.5 ? 1 : 5,
      );
  const spot = {
    kind: "bar" as const,
    index: s.index,
    at: r1(clamp(at.v, 0, length)),
    axis,
    side,
    off: r1(clamp(off.v, -Math.max(0, wide - d / 2), Math.max(0, wide - d / 2))),
  };
  const on = (t: number) => add(add(add(m.a, mul(s.e[2], t)), mul(o, spot.off)), mul(n, deep));
  const end = spot.at <= length / 2 ? "a" : "b";
  const mm = end === "a" ? spot.at : r1(length - spot.at);
  return { spot, p: on(spot.at), n, e: [s.e[2], o], near: { end, mm, rest: r1(length - mm), line: [on(0), on(length)] }, label: say(at.label, off.label) };
}

/** The same place on the bar, `mm` from the end that was nearer. */
export function drillAt(aim: DrillAim, mm: number): DrillSpot | null {
  if (aim.spot.kind !== "bar" || !aim.near) return null;
  const length = aim.near.mm + aim.near.rest;
  return mm < 0 || mm > length ? null : { ...aim.spot, at: r1(aim.near.end === "a" ? mm : length - mm) };
}
