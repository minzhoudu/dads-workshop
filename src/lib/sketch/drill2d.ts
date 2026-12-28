import { tr } from "@/lib/i18n";
import { toUnit } from "@/lib/format";
import { holeCentre } from "@/lib/holes";
import { sectionFrame, sectionReach, type SectionFrame } from "@/lib/joints";
import { panelNormal, panelPoint, panelSize } from "@/lib/panels";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { CATCH_PX, settle, type DrillSpot } from "@/lib/viewer3d/drill";
import { add, clamp, cross, dot, mul, r1, sub, unitVector } from "@/lib/viewer3d/vec";
import { project, unproject, VIEWS, type P2, type ViewDef } from "./views";

/*
 * Drilling in a 2D view: the drill goes straight into the drawing, through the side of a bar or the
 * face of a plate that looks at the viewer. Where the click lands is caught on the middle and on the
 * holes already there, as in 3D.
 */

/** A hole about to be drilled: where, the circle it shows as in the view, and what to say of it. */
export interface DrillAim2D {
  spot: DrillSpot;
  c: P2;
  r: number;
  label: string;
  /** Measures from the hole to the nearest end, edge or hole on each side, in view coordinates. */
  dims: Dim2D[];
}

/** A measure drawn in the view, from `p` to `q`, of `mm`. */
export interface Dim2D {
  p: P2;
  q: P2;
  mm: number;
}

/** Measures along a line from the hole at `at` to its neighbours: the nearest of `others` on each side, else 0 and `size`. */
function dimsAlong(at: number, others: number[], size: number, point: (t: number) => P2): Dim2D[] {
  const prev = Math.max(0, ...others.filter((v) => v < at - 0.5));
  const next = Math.min(size, ...others.filter((v) => v > at + 0.5));
  return [
    [prev, at],
    [at, next],
  ]
    .filter(([a, b]) => b - a >= 0.5)
    .map(([a, b]) => ({ p: point(a), q: point(b), mm: r1(b - a) }));
}

/** Whether the drill can go into a side of the bar straight from this view (the bar not seen end-on). */
function barFaces(view: ViewDef, f: SectionFrame): boolean {
  const out = towardViewer(view);
  return Math.abs(dot(out, f.dir)) <= 0.5 && Math.max(Math.abs(dot(out, f.ex)), Math.abs(dot(out, f.ey))) >= SQUARE;
}

const plateFaces = (view: ViewDef, plate: PanelDraft) => Math.abs(dot(towardViewer(view), panelNormal(plate))) >= SQUARE;

/** "u pogledu „Odozgo“" for the first view where `ok`, else "u 3D". */
function elsewhere(ok: (view: ViewDef) => boolean): string {
  const v = VIEWS.find(ok);
  return v ? tr("u pogledu „{0}“", v.short) : tr("u 3D");
}

/** The drill has to come this square to a side, as the cosine of the angle (as in 3D). */
const SQUARE = 0.9998;

const axisVec = (k: number): Vec3 => [0, 1, 2].map((j) => (j === k ? 1 : 0)) as Vec3;

/** The direction out of the drawing, toward the one looking at it. */
export function towardViewer(view: ViewDef): Vec3 {
  const right = axisVec(view.u);
  const up = view.flipV ? axisVec(view.v) : (axisVec(view.v).map((x) => -x) as Vec3);
  return cross(right, up);
}

/** A model direction as it shows in the view (mm on screen per mm). */
const onScreen = (view: ViewDef, v: Vec3): P2 => [v[view.u], view.flipV ? -v[view.v] : v[view.v]];

const say = (...parts: string[]) => parts.filter(Boolean).join(" · ");

/** Where a click at `p` on bar `index` would drill a hole `d` mm wide, or why it can't. `px` is mm per screen pixel. */
export function aimBar(
  view: ViewDef,
  m: MemberDraft,
  index: number,
  profile: ProfileLite,
  p: P2,
  d: number,
  px: number,
): DrillAim2D | { error: string } | null {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return null;
  const out = towardViewer(view);
  if (Math.abs(dot(out, f.dir)) > 0.5)
    return {
      error: tr(
        "Šipka se ovde vidi s kraja: buši je {0}",
        elsewhere((v) => barFaces(v, f)),
      ),
    };
  const [nx, ny] = [dot(out, f.ex), dot(out, f.ey)];
  const axis = Math.abs(nx) > Math.abs(ny) ? ("x" as const) : ("y" as const);
  const along = axis === "x" ? nx : ny;
  if (Math.abs(along) < SQUARE)
    return {
      error: tr(
        "Nijedna strana šipke ne gleda pravo u ovaj pogled: buši je {0}",
        elsewhere((v) => barFaces(v, f)),
      ),
    };
  const side = (along > 0 ? 1 : -1) as 1 | -1;

  const [a2, b2] = [project(view, m.a), project(view, m.b)];
  const ab: P2 = [b2[0] - a2[0], b2[1] - a2[1]];
  const l2 = ab[0] ** 2 + ab[1] ** 2;
  if (l2 < 0.25) return null;
  const t = clamp(((p[0] - a2[0]) * ab[0] + (p[1] - a2[1]) * ab[1]) / l2, 0, 1);
  const length = f.length;
  const o = axis === "x" ? f.ey : f.ex;
  const o2 = onScreen(view, o);
  const o2len = o2[0] ** 2 + o2[1] ** 2;
  const w: P2 = [p[0] - (a2[0] + ab[0] * t), p[1] - (a2[1] + ab[1] * t)];
  const offRaw = o2len > 0.1 ? (w[0] * o2[0] + w[1] * o2[1]) / o2len : 0;

  const reach = CATCH_PX * px;
  const step = px < 0.5 ? 1 : px < 2 ? 5 : 10;
  const had = m.holes ?? [];
  const at = settle(
    t * length,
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
  const round = profile.kind === "round_tube" || profile.kind === "round_bar";
  const wide = sectionReach(o, f, profile);
  // A side only a few pixels wide on screen can't be aimed across: the hole goes in its middle.
  const off =
    round || (wide * 2) / px < 24
      ? { v: 0, label: round ? "" : tr("po sredini") }
      : settle(
          offRaw,
          [{ v: 0, label: tr("po sredini") }, ...had.filter((h) => h.axis === axis).map((h) => ({ v: h.off ?? 0, label: tr("u liniji sa rupom") }))],
          Math.min(reach, wide * 0.5),
          px < 0.5 ? 1 : 5,
        );
  const room = Math.max(0, wide - d / 2);
  // The whole hole stays on the bar, not half past its end.
  const edge = Math.min(d / 2, length / 2);
  const spot = { kind: "bar" as const, index, at: r1(clamp(at.v, edge, length - edge)), axis, side, off: r1(clamp(off.v, -room, room)) };
  const mm = Math.round(Math.min(spot.at, length - spot.at));
  const centre = holeCentre(m, f, { ...spot, d });
  // The measures run beside the bar, on its upper or left side on screen, clear of the profile.
  const len2 = Math.sqrt(l2);
  const side2: P2 = [ab[1] / len2, -ab[0] / len2];
  const away = Math.max(profile.widthMm, profile.heightMm) / 2 + 16 * px;
  const point = (t: number): P2 => {
    const q = project(view, add(centre, mul(f.dir, t - spot.at)));
    return [q[0] + side2[0] * away, q[1] + side2[1] * away];
  };
  return {
    spot,
    c: project(view, centre),
    r: d / 2,
    label: say(tr("{0} mm od kraja", toUnit(mm)), at.label, off.label),
    dims: dimsAlong(
      spot.at,
      had.map((h) => h.at),
      length,
      point,
    ),
  };
}

/** Where a click at `p` on plate `index` would drill, or why it can't. */
export function aimPlate(view: ViewDef, plate: PanelDraft, index: number, p: P2, d: number, px: number): DrillAim2D | { error: string } {
  const along = dot(towardViewer(view), panelNormal(plate));
  if (Math.abs(along) < SQUARE)
    return {
      error: tr(
        "Ploča se ovde vidi s ivice: buši je {0}",
        elsewhere((v) => plateFaces(v, plate)),
      ),
    };
  const { w, h } = panelSize(plate);
  const [eu, ev] = [unitVector(plate.u), unitVector(plate.v)];
  const rel = sub(unproject(view, p, plate.origin), plate.origin);
  const reach = CATCH_PX * px;
  const step = px < 0.5 ? 1 : px < 2 ? 5 : 10;
  const had = plate.cut?.holes ?? [];
  const x = settle(
    dot(rel, eu),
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
  const y = settle(
    dot(rel, ev),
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
  const spot = { kind: "plate" as const, index, x: r1(clamp(x.v, 0, w)), y: r1(clamp(y.v, 0, h)), side: (along > 0 ? 1 : -1) as 1 | -1 };
  const edge = (v: number, size: number) => toUnit(Math.min(v, size - v));
  /** Holes this near the hole's row or column count as in line with it. */
  const line = Math.max(d, 20);
  return {
    spot,
    c: project(view, panelPoint(plate, [spot.x, spot.y])),
    r: d / 2,
    label: say(tr("{0} i {1} mm od ivica", edge(spot.x, w), edge(spot.y, h)), x.label, y.label),
    // Across to the edges, or to a hole in the same row or column on the way.
    dims: [
      ...dimsAlong(
        spot.x,
        had.filter((q) => Math.abs(q.y - spot.y) <= line).map((q) => q.x),
        w,
        (t) => project(view, panelPoint(plate, [t, spot.y])),
      ),
      ...dimsAlong(
        spot.y,
        had.filter((q) => Math.abs(q.x - spot.x) <= line).map((q) => q.y),
        h,
        (t) => project(view, panelPoint(plate, [spot.x, t])),
      ),
    ],
  };
}
