import { localName, tr } from "@/lib/i18n";
import { within } from "@/lib/assembly";
import { resolveCuts, sectionFrame, sectionPoints } from "./joints";
import { cutArea, holesSummary, outlinePoints, type Pt } from "./plates";
import { project, type P2, type ViewDef } from "./sketch/views";
import type { CatalogItemLite, ItemDraft, MemberDraft, PanelDraft, PanelPlace, PlateCut, ProfileLite, Vec3 } from "./types";

export type { PanelPlace };

/*
 * Panels: flat plates laid on a frame or into its opening (a trailer floor, a shelf, a gate's
 * sheet infill). A panel is a rectangle given by a corner and two edges, `origin`, `u` and `v`,
 * on its reference face; its thickness, set by the material, grows from that face along the
 * normal n = u × v (`side` 1), away from it (−1), or both ways from the middle (0).
 */

export type PanelKind = "lim" | "rebrasti" | "trapezni" | "polikarbonat" | "drvo";

export interface PanelMaterial {
  /** Catalog code: the price list entry the panel is bought as. */
  code: string;
  label: string;
  kind: PanelKind;
  thicknessMm: number;
  /** Size of one sheet as bought, long side first; null when sold by the square metre. */
  sheet: [number, number] | null;
  kgPerM2: number;
}

export const PANEL_MATERIALS: PanelMaterial[] = [
  {
    code: "LIM_15_1000x2000",
    get label() {
      return localName("Crni lim 1,5 mm");
    },
    kind: "lim",
    thicknessMm: 1.5,
    sheet: [2000, 1000],
    kgPerM2: 11.8,
  },
  {
    code: "LIM_2_1000x2000",
    get label() {
      return localName("Crni lim 2 mm");
    },
    kind: "lim",
    thicknessMm: 2,
    sheet: [2000, 1000],
    kgPerM2: 15.7,
  },
  {
    code: "LIM_3_1250x2500",
    get label() {
      return localName("Crni lim 3 mm");
    },
    kind: "lim",
    thicknessMm: 3,
    sheet: [2500, 1250],
    kgPerM2: 23.6,
  },
  {
    code: "LIM_REBRASTI_4",
    get label() {
      return localName("Rebrasti lim 4/6 mm");
    },
    kind: "rebrasti",
    thicknessMm: 4,
    sheet: [2000, 1000],
    kgPerM2: 33.8,
  },
  {
    code: "TR_LIM",
    get label() {
      return localName("Trapezni lim 0,5 mm");
    },
    kind: "trapezni",
    thicknessMm: 0.5,
    sheet: null,
    kgPerM2: 4.5,
  },
  {
    code: "POLIKARBONAT_10",
    get label() {
      return localName("Polikarbonat 10 mm");
    },
    kind: "polikarbonat",
    thicknessMm: 10,
    sheet: [6000, 2100],
    kgPerM2: 1.7,
  },
  {
    code: "SPER_VODO_15",
    get label() {
      return localName("Vodootporna šperploča 15 mm");
    },
    kind: "drvo",
    thicknessMm: 15,
    sheet: [2500, 1250],
    kgPerM2: 10,
  },
  {
    code: "OSB_15",
    get label() {
      return localName("OSB ploča 15 mm");
    },
    kind: "drvo",
    thicknessMm: 15,
    sheet: [2500, 1250],
    kgPerM2: 9.5,
  },
];

const FALLBACK: PanelMaterial = {
  code: "",
  get label() {
    return tr("Ploča");
  },
  kind: "lim",
  thicknessMm: 2,
  sheet: null,
  kgPerM2: 15.7,
};

export function panelMaterial(code: string): PanelMaterial {
  return PANEL_MATERIALS.find((m) => m.code === code) ?? { ...FALLBACK, code, label: code };
}

/** Fill and outline colours per kind, for the 2D drawing and the 3D view. */
export const PANEL_COLORS: Record<PanelKind, { fill: string; stroke: string }> = {
  lim: { fill: "#94a3b8", stroke: "#cbd5e1" },
  rebrasti: { fill: "#a1a1aa", stroke: "#d4d4d8" },
  trapezni: { fill: "#7dd3fc", stroke: "#bae6fd" },
  polikarbonat: { fill: "#a5f3fc", stroke: "#cffafe" },
  drvo: { fill: "#c08a55", stroke: "#e7c39b" },
};

// ---- vectors ----
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const roundV = (v: Vec3): Vec3 => [r1(v[0]), r1(v[1]), r1(v[2])];

export const panelNormal = (p: PanelDraft): Vec3 => unit(cross(p.u, p.v));

/** Width and height (the lengths of `u` and `v`), mm, and the area in m². */
export function panelSize(p: PanelDraft): { w: number; h: number; areaM2: number } {
  const w = len(p.u);
  const h = len(p.v);
  return { w, h, areaM2: (w * h) / 1e6 };
}

/** How far the plate's two faces lie from its reference face along the normal, mm. */
export function panelFaces(p: PanelDraft): [number, number] {
  const t = panelMaterial(p.material).thicknessMm;
  return p.side === 1 ? [0, t] : p.side === -1 ? [-t, 0] : [-t / 2, t / 2];
}

/** A point of the plate's plane (x along u, y along v, mm) at height `z` along the normal, in the model. */
export function panelPoint(p: PanelDraft, [x, y]: Pt, z = 0): Vec3 {
  return add(add(add(p.origin, mul(unit(p.u), x)), mul(unit(p.v), y)), mul(panelNormal(p), z));
}

/** The real area (a cut plate without its holes) in m², and the weight. */
export function panelArea(p: PanelDraft): { areaM2: number; kg: number } {
  const { w, h } = panelSize(p);
  const areaM2 = cutArea(p.cut, w, h) / 1e6;
  return { areaM2, kg: areaM2 * panelMaterial(p.material).kgPerM2 };
}

/** The eight corners of the plate: the four of the face nearer −n first, then the four nearer +n. */
export function panelCorners(p: PanelDraft): Vec3[] {
  const n = panelNormal(p);
  const [lo, hi] = panelFaces(p);
  const face = [p.origin, add(p.origin, p.u), add(add(p.origin, p.u), p.v), add(p.origin, p.v)];
  return [...face.map((c) => add(c, mul(n, lo))), ...face.map((c) => add(c, mul(n, hi)))];
}

// ---- filling a frame ----

export interface FillPlan {
  /** The panel's normal; "+" places go to this side. */
  n: Vec3;
  build: (place: PanelPlace, material: string, inset: number) => PanelDraft | { error: string };
}

/** A direction as a word, for the options in the fill dialog: gore, dole, napred, nazad, desno, levo. */
export function sideWord(n: Vec3): string {
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(n[i]) > Math.abs(n[best]) ? i : best), 0);
  const pos = n[k] > 0;
  return tr([pos ? "desno" : "levo", pos ? "gore" : "dole", pos ? "napred" : "nazad"][k]);
}

/**
 * Works out the plane and the extent of the bars `indices` (which should lie in one plane, like the
 * four sides of a frame) and returns a builder for a panel over or inside them. `at` is a point in
 * the opening to fill (a click, or an existing panel's middle); without it the opening is taken
 * around the middle of the bars that bound it.
 */
export function planFill(members: MemberDraft[], byCode: Map<string, ProfileLite>, indices: number[], at?: Vec3): FillPlan | { error: string } {
  const cuts = resolveCuts(members, byCode);
  const bars = indices.flatMap((i) => {
    const m = members[i];
    const p = m && byCode.get(m.profileCode);
    const f = m && sectionFrame(m.a, m.b, m);
    return p && f ? [{ i, m, p, f }] : [];
  });
  if (bars.length < 2) return { error: tr("Izaberi bar dve šipke koje okružuju polje (npr. sve četiri strane rama).") };

  // The plane: the two most different directions among the bars; for parallel bars, the direction across them.
  let n: Vec3 | null = null;
  let best = 0.15;
  for (let x = 0; x < bars.length; x++) {
    for (let y = x + 1; y < bars.length; y++) {
      const c = cross(bars[x].f.dir, bars[y].f.dir);
      if (len(c) > best) {
        best = len(c);
        n = unit(c);
      }
    }
  }
  if (!n) {
    const d = bars[0].f.dir;
    const mid = (m: MemberDraft) => mul(add(m.a, m.b), 0.5);
    let far: Vec3 | null = null;
    for (const b of bars.slice(1)) {
      const w = sub(mid(b.m), mid(bars[0].m));
      const across = sub(w, mul(d, dot(w, d)));
      if (len(across) > (far ? len(far) : 1)) far = across;
    }
    if (!far) return { error: tr("Izabrane šipke leže jedna na drugoj, pa ne okružuju nikakvo polje.") };
    n = unit(cross(d, far));
  }
  // Up for a lying panel; otherwise the positive direction of the axis it faces.
  const k = [0, 1, 2].reduce((b, i) => (Math.abs(n![i]) > Math.abs(n![b]) ? i : b), 0);
  if (n[k] < 0) n = mul(n, -1);
  const normal = n;

  // In-plane axes: along the longest bar, and across it.
  const longest = bars.reduce((a, b) => (b.f.length > a.f.length ? b : a));
  const e1 = unit(sub(longest.f.dir, mul(normal, dot(longest.f.dir, normal))));
  const e2 = cross(normal, e1);

  // Each bar's corners, cut ends included, in (e1, e2, n) coordinates.
  const boxes = bars.map((b) => {
    const pts: Vec3[] = [];
    const cut = cuts[b.i];
    for (const s of sectionPoints(b.f, b.p)) {
      pts.push(add(add(b.m.a, s), mul(b.f.dir, -dot(cut.a.k, s))));
      pts.push(add(add(b.m.b, s), mul(b.f.dir, dot(cut.b.k, s))));
    }
    const q = pts.map((p) => [dot(p, e1), dot(p, e2), dot(p, normal)] as const);
    const mid = mul(add(b.m.a, b.m.b), 0.5);
    return {
      lo: [Math.min(...q.map((x) => x[0])), Math.min(...q.map((x) => x[1])), Math.min(...q.map((x) => x[2]))],
      hi: [Math.max(...q.map((x) => x[0])), Math.max(...q.map((x) => x[1])), Math.max(...q.map((x) => x[2]))],
      c: [dot(mid, e1), dot(mid, e2), dot(mid, normal)],
      /** Runs along e1 (so it bounds the field in e2), or along e2. */
      alongE1: Math.abs(dot(b.f.dir, e1)) >= Math.abs(dot(b.f.dir, e2)),
      size: Math.max(b.p.widthMm, b.p.heightMm),
    };
  });
  const lo = [0, 1, 2].map((a) => Math.min(...boxes.map((b) => b.lo[a])));
  const hi = [0, 1, 2].map((a) => Math.max(...boxes.map((b) => b.hi[a])));
  const centres = boxes.map((b) => b.c[2]);
  const spread = Math.max(...centres) - Math.min(...centres);
  if (spread > Math.max(...boxes.map((b) => b.size)) + 1) {
    return { error: tr("Izabrane šipke nisu u istoj ravni (npr. uz ram je izabrana i noga). Izaberi samo šipke koje okružuju polje.") };
  }

  // The opening: between the inner faces of the bars on either side of the middle; an open side
  // (no bar there) goes to the outer edge.
  const boundingOf = (axis: 0 | 1) => boxes.filter((b) => (axis === 0 ? !b.alongE1 : b.alongE1));
  // The middle of the opening on each axis: the given point, else halfway between the bars across
  // that axis (for a gate with a middle rail, between the two rails picked), else the middle of all.
  const mid = ([0, 1] as const).map((axis) => {
    if (at) return dot(at, axis === 0 ? e1 : e2);
    const across = boundingOf(axis);
    return across.length ? across.reduce((s, b) => s + b.c[axis], 0) / across.length : (lo[axis] + hi[axis]) / 2;
  });
  const inner = (axis: 0 | 1): [number, number] => {
    const bounding = boundingOf(axis);
    const before = bounding.filter((b) => b.c[axis] < mid[axis]).map((b) => b.hi[axis]);
    const after = bounding.filter((b) => b.c[axis] > mid[axis]).map((b) => b.lo[axis]);
    return [before.length ? Math.max(...before) : lo[axis], after.length ? Math.min(...after) : hi[axis]];
  };
  /**
   * Over the bars: out to the outer face of a bar at the edge of the frame, but only to the middle of a
   * bar inside it (a middle rail), so a plate over one half of a frame covers that half and a plate
   * over the other half meets it there. A bar under the middle itself bounds nothing (a plate laid over
   * the whole frame, changed again, stays whole).
   */
  const outer = (axis: 0 | 1): [number, number] => {
    const bounding = boundingOf(axis).filter((b) => !(b.lo[axis] < mid[axis] && mid[axis] < b.hi[axis]));
    const before = bounding.filter((b) => b.c[axis] < mid[axis]).reduce<(typeof boxes)[number] | null>((x, b) => (!x || b.hi[axis] > x.hi[axis] ? b : x), null);
    const after = bounding.filter((b) => b.c[axis] > mid[axis]).reduce<(typeof boxes)[number] | null>((x, b) => (!x || b.lo[axis] < x.lo[axis] ? b : x), null);
    return [!before || before.lo[axis] <= lo[axis] + 1 ? lo[axis] : before.c[axis], !after || after.hi[axis] >= hi[axis] - 1 ? hi[axis] : after.c[axis]];
  };
  const middle = centres.reduce((s, c) => s + c, 0) / centres.length;
  // A bar running across the middle of the field splits it into two openings.
  const splitter = ([0, 1] as const).some((axis) => boundingOf(axis).some((b) => b.lo[axis] < mid[axis] && mid[axis] < b.hi[axis]));

  return {
    n: normal,
    build(place, material, inset) {
      const over = place.startsWith("over");
      if (!over && splitter) {
        return { error: tr("Preko sredine polja ide šipka, pa tu ima više otvora. Ispuni svaki otvor posebno: alatom Ploča klikni unutar svakog otvora.") };
      }
      const [a0, a1] = over ? outer(0) : inner(0);
      const [b0, b1] = over ? outer(1) : inner(1);
      const x0 = a0 + inset;
      const x1 = a1 - inset;
      const y0 = b0 + inset;
      const y1 = b1 - inset;
      if (x1 - x0 < 5 || y1 - y0 < 5) {
        return {
          error: over
            ? tr("Polje je premalo za ploču.")
            : tr("Između izabranih šipki nema otvora. Izaberi šipke sa svih strana polja ili stavi ploču preko rama."),
        };
      }
      const level = place === "over+" || place === "inside+" ? hi[2] : place === "over-" || place === "inside-" ? lo[2] : middle;
      // Over: the plate starts at the bars' face and grows outward. Inside: it lies flush with that face.
      const side: PanelDraft["side"] = place === "over+" || place === "inside-" ? 1 : place === "over-" || place === "inside+" ? -1 : 0;
      const origin = add(add(mul(e1, x0), mul(e2, y0)), mul(normal, level));
      return {
        group: "",
        label: "",
        material,
        origin: roundV(origin),
        u: roundV(mul(e1, x1 - x0)),
        v: roundV(mul(e2, y1 - y0)),
        side,
        place,
        inset,
      };
    },
  };
}

// ---- following the frame ----

/** A panel corner moves with the nearest bar end within this distance, mm. */
const FOLLOW_REACH = 200;

/**
 * Keeps panels on their frame when bars move or stretch: each corner of a panel moves the way the
 * bar end nearest to it moved. Only when the bars kept their order (pieces were changed or added);
 * after a delete the panels stay where they are.
 */
export function followPanels(before: MemberDraft[], after: MemberDraft[], panels: PanelDraft[]): PanelDraft[] {
  if (!panels.length || after.length < before.length || before === after) return panels;
  const allEnds = before.flatMap((m, i) => [
    { p: m.a, d: sub(after[i].a, m.a), i },
    { p: m.b, d: sub(after[i].b, m.b), i },
  ]);
  if (allEnds.every((e) => len(e.d) < 0.01)) return panels;
  let ends = allEnds;
  const shift = (c: Vec3): Vec3 => {
    let bestD = FOLLOW_REACH;
    let move: Vec3 = [0, 0, 0];
    for (const e of ends) {
      const dist = len(sub(e.p, c));
      if (dist < bestD) {
        bestD = dist;
        move = e.d;
      }
    }
    return add(c, move);
  };
  /**
   * A cut plate keeps its size: it moves the way the bar end nearest its middle moved, of the ends
   * that lie on the plate (an anchor plate on its post, a cover sheet on its frame). A plate merely
   * lying near a bar stays where it is.
   */
  const carry = (p: PanelDraft, pool: typeof allEnds): Vec3 => {
    const c = panelCentre(p);
    ends = pool.filter((e) => endOnPlate(p, e.p));
    let bestD = Infinity;
    let move: Vec3 = [0, 0, 0];
    for (const e of ends) {
      const dist = len(sub(e.p, c));
      if (dist < bestD) {
        bestD = dist;
        move = e.d;
      }
    }
    return move;
  };
  // A plate of an assembly goes with that assembly's bars only, never with a bar of another one
  // passing over it; when the whole assembly moves as one, its plates move with it wherever they lie.
  const owners = new Map<string, Set<number>>();
  for (const p of panels) {
    if (!p.assembly || owners.has(p.assembly)) continue;
    const own = p.assembly;
    owners.set(own, new Set(before.flatMap((m, i) => (within(m.assembly, own) ? [i] : []))));
  }
  let changed = false;
  const out = panels.map((p) => {
    const mine = p.assembly ? owners.get(p.assembly) : undefined;
    let pool = allEnds;
    if (mine?.size) {
      pool = allEnds.filter((e) => mine.has(e.i));
      const d0 = pool[0].d;
      if (pool.every((e) => len(sub(e.d, d0)) < 0.01)) {
        if (len(d0) < 0.01) return p;
        changed = true;
        return { ...p, origin: roundV(add(p.origin, d0)) };
      }
    }
    if (p.cut) {
      const d = carry(p, pool);
      if (len(d) < 0.01) return p;
      changed = true;
      return { ...p, origin: roundV(add(p.origin, d)) };
    }
    // A plate in a frame stretches with the bars of that frame only, not with any bar near a corner.
    const own = new Set(frameBars(before, p));
    ends = pool.filter((e) => own.has(e.i));
    if (!ends.length) return p;
    const c0 = shift(p.origin);
    const c1 = shift(add(p.origin, p.u));
    const c3 = shift(add(p.origin, p.v));
    const next = { ...p, origin: roundV(c0), u: roundV(sub(c1, c0)), v: roundV(sub(c3, c0)) };
    if (len(sub(next.origin, p.origin)) + len(sub(next.u, p.u)) + len(sub(next.v, p.v)) < 0.05) return p;
    changed = true;
    return next;
  });
  return changed ? out : panels;
}

/** Whether bar end `e` lies on the plate: over its face (give or take a little) and close to its plane. */
export function endOnPlate(p: PanelDraft, e: Vec3): boolean {
  const r = sub(e, p.origin);
  const x = dot(r, unit(p.u));
  const y = dot(r, unit(p.v));
  const m = 30;
  return Math.abs(dot(r, panelNormal(p))) <= 120 && x >= -m && x <= len(p.u) + m && y >= -m && y <= len(p.v) + m;
}

/**
 * The bars a plate in a frame lies in or on: bars in its plane running along one of its edges for a
 * good part of that edge (the rails and posts around an opening). Needs no profiles, so it is a little
 * generous across the edge.
 */
function frameBars(members: MemberDraft[], p: PanelDraft): number[] {
  const e1 = unit(p.u);
  const e2 = unit(p.v);
  const n = panelNormal(p);
  const w = len(p.u);
  const h = len(p.v);
  const margin = 80 + Math.abs(p.inset ?? 0);
  const out: number[] = [];
  members.forEach((m, i) => {
    const d = sub(m.b, m.a);
    const l = len(d);
    if (l < 1) return;
    const q = [m.a, m.b].map((e) => sub(e, p.origin));
    if (q.some((r) => Math.abs(dot(r, n)) > 150)) return;
    const xs = q.map((r) => dot(r, e1));
    const ys = q.map((r) => dot(r, e2));
    const along = (a: number[], b: number[], edge: number, size: number) =>
      // Runs along the edge: about level with it, and covering at least a third of it.
      b.every((v) => Math.abs(v) <= margin || Math.abs(v - size) <= margin) &&
      Math.abs(b[0] - b[1]) <= margin &&
      Math.min(Math.max(...a), edge) - Math.max(Math.min(...a), 0) >= edge / 3;
    if (Math.abs(dot(d, e1)) / l > 0.95 ? along(xs, ys, w, h) : Math.abs(dot(d, e2)) / l > 0.95 ? along(ys, xs, h, w) : false) out.push(i);
  });
  return out;
}

/** The middle of the panel's reference face. */
export const panelCentre = (p: PanelDraft): Vec3 => add(p.origin, mul(add(p.u, p.v), 0.5));

/** How a panel was placed; panels from before this was stored get the likeliest choice for their side. */
export function placeOf(p: PanelDraft): PanelPlace {
  return p.place ?? (p.side === 1 ? "over+" : p.side === -1 ? "over-" : "inside0");
}

/**
 * The bars a panel was laid on or into: bars lying in its plane (within their own thickness and the
 * plate's) whose centrelines reach the panel's area, give or take half a bar's width and the inset.
 */
export function barsOf(members: MemberDraft[], byCode: Map<string, ProfileLite>, p: PanelDraft): number[] {
  const n = panelNormal(p);
  const e1 = unit(p.u);
  const e2 = unit(p.v);
  const w = len(p.u);
  const h = len(p.v);
  const level = dot(p.origin, n);
  const t = panelMaterial(p.material).thicknessMm;
  const out: number[] = [];
  members.forEach((m, i) => {
    const prof = byCode.get(m.profileCode);
    const f = sectionFrame(m.a, m.b, m);
    if (!prof || !f || Math.abs(dot(f.dir, n)) > 0.2) return;
    const size = Math.max(prof.widthMm, prof.heightMm);
    const centre = mul(add(m.a, m.b), 0.5);
    if (Math.abs(dot(centre, n) - level) > size / 2 + t + 2) return;
    // A frame bar's centreline lies at most half its width plus the inset outside the panel.
    const margin = size / 2 + Math.abs(p.inset ?? 0) + 3;
    const q = [m.a, m.b].map((e) => {
      const r = sub(e, p.origin);
      return [dot(r, e1), dot(r, e2)];
    });
    const [x0, x1] = [Math.min(q[0][0], q[1][0]), Math.max(q[0][0], q[1][0])];
    const [y0, y1] = [Math.min(q[0][1], q[1][1]), Math.max(q[0][1], q[1][1])];
    if (x1 < -margin || x0 > w + margin || y1 < -margin || y0 > h + margin) return;
    out.push(i);
  });
  return out;
}

// ---- buying ----

/** One part laid on a sheet: its place (x along the sheet's long side), size as laid, and which piece it is. */
export interface SheetPart {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Index of the piece in the list given to `nestSheets`. */
  piece: number;
  /** Laid turned a quarter (its width runs across the sheet). */
  turned: boolean;
  /** Only a part of a piece bigger than the sheet. */
  split: boolean;
}

/** How many sheet-sized parts a piece w × h is split into, the way round that needs fewer. */
function splitCount(w: number, h: number, [SW, SH]: [number, number]): { nx: number; ny: number; swap: boolean } {
  const n = (size: number, sheet: number) => Math.ceil(size / sheet - 1e-6);
  const swap = n(w, SW) * n(h, SH) > n(h, SW) * n(w, SH);
  return swap ? { nx: n(h, SW), ny: n(w, SH), swap } : { nx: n(w, SW), ny: n(h, SH), swap };
}

/** Most parts laid out at once (some 4000 m² of sheet metal): each is tried against every sheet begun. */
export const MAX_SHEET_PARTS = 2000;

/** How many parts the panels' sheets are cut into, all materials together. */
export function sheetPartCount(panels: PanelDraft[]): number {
  return panels.reduce((s, p) => {
    const { sheet } = panelMaterial(p.material);
    if (!sheet) return s + 1;
    const { w, h } = panelSize(p);
    const { nx, ny } = splitCount(w, h, sheet);
    return s + nx * ny;
  }, 0);
}

/**
 * How pieces w × h are laid on sheets of size `sheet` (long side first): big pieces are split into
 * sheet-sized parts, then the parts are packed in rows across the sheet's long side, tallest first,
 * each lying the way it fits flatter. One list of parts per sheet. Pieces past MAX_SHEET_PARTS are
 * left out; a project with that many cannot be saved.
 */
export function nestSheets(pieces: [number, number][], sheet: [number, number]): SheetPart[][] {
  const [SW, SH] = sheet;
  const parts: { w: number; h: number; piece: number; split: boolean; swap: boolean }[] = [];
  pieces.forEach(([w0, h0], piece) => {
    const { nx, ny, swap } = splitCount(w0, h0, sheet);
    if (!(parts.length + nx * ny <= MAX_SHEET_PARTS)) return;
    const [w, h] = swap ? [h0, w0] : [w0, h0];
    for (let x = 0; x < nx; x++) {
      for (let y = 0; y < ny; y++) parts.push({ w: Math.min(SW, w - x * SW), h: Math.min(SH, h - y * SH), piece, split: nx * ny > 1, swap });
    }
  });
  const oriented = parts.map((p) => (p.h > p.w && p.h <= SW && p.w <= SH ? { ...p, w: p.h, h: p.w, swap: !p.swap } : p)).sort((p, q) => q.h - p.h || q.w - p.w);
  const sheets: { rows: { y: number; used: number; h: number }[]; height: number; parts: SheetPart[] }[] = [];
  for (const p of oriented) {
    const part = (x: number, y: number): SheetPart => ({ x, y, w: p.w, h: p.h, piece: p.piece, turned: p.swap, split: p.split });
    let placed = false;
    for (const s of sheets) {
      const row = s.rows.find((r) => r.h >= p.h && SW - r.used >= p.w);
      if (row) {
        s.parts.push(part(row.used, row.y));
        row.used += p.w;
        placed = true;
        break;
      }
      if (SH - s.height >= p.h) {
        s.rows.push({ y: s.height, used: p.w, h: p.h });
        s.parts.push(part(0, s.height));
        s.height += p.h;
        placed = true;
        break;
      }
    }
    if (!placed) sheets.push({ rows: [{ y: 0, used: p.w, h: p.h }], height: p.h, parts: [part(0, 0)] });
  }
  return sheets.map((s) => s.parts);
}

/** The sheets each material sold by the sheet is cut into, with the panel index of every part. */
export function panelLayouts(panels: PanelDraft[]): { material: string; sheet: [number, number]; sheets: (SheetPart & { panel: number })[][] }[] {
  const byMaterial = new Map<string, number[]>();
  panels.forEach((p, i) => byMaterial.set(p.material, [...(byMaterial.get(p.material) ?? []), i]));
  return [...byMaterial].flatMap(([code, list]) => {
    const sheet = panelMaterial(code).sheet;
    if (!sheet) return [];
    const sizes = list.map((i): [number, number] => {
      const s = panelSize(panels[i]);
      return [s.w, s.h];
    });
    return [{ material: code, sheet, sheets: nestSheets(sizes, sheet).map((parts) => parts.map((q) => ({ ...q, panel: list[q.piece] }))) }];
  });
}

/**
 * What to buy for the panels: whole sheets, or square metres (rounded up to 0.1) for material sold by
 * area. Cut plates (small parts cut to a shape) are counted apart, as the area of the rectangles they
 * are cut from (`cutM2`, rounded up to 0.01 m²): they come out of leftovers or a bought piece, not a
 * whole sheet each.
 */
export function panelPurchases(panels: PanelDraft[]): { catalogCode: string; quantity: number; cutM2: number }[] {
  const byMaterial = new Map<string, PanelDraft[]>();
  for (const p of panels) byMaterial.set(p.material, [...(byMaterial.get(p.material) ?? []), p]);
  return [...byMaterial].map(([code, list]) => {
    const mat = panelMaterial(code);
    const whole = mat.sheet ? list.filter((p) => !p.cut) : list;
    const cut = mat.sheet ? list.filter((p) => p.cut) : [];
    const sizes = whole.map((p) => panelSize(p));
    let quantity = 0;
    let pieceM2 = cut.reduce((s, p) => s + panelSize(p).areaM2, 0);
    if (sizes.length && mat.sheet) {
      // Whole sheets, except a last sheet used less than half: its plates are bought by the m²
      // (from an offcut or a cut piece), so one small plate doesn't cost a whole sheet.
      const sheets = nestSheets(
        sizes.map((s) => [s.w, s.h]),
        mat.sheet,
      );
      const last = sheets[sheets.length - 1];
      const used = last?.reduce((s, q) => s + q.w * q.h, 0) ?? 0;
      if (last && used < (mat.sheet[0] * mat.sheet[1]) / 2) {
        quantity = sheets.length - 1;
        pieceM2 += used / 1e6;
      } else quantity = sheets.length;
    } else if (sizes.length) quantity = Math.ceil(sizes.reduce((s, z) => s + z.areaM2, 0) * 10 - 1e-9) / 10;
    const cutM2 = Math.ceil(pieceM2 * 100 - 1e-9) / 100;
    return { catalogCode: code, quantity, cutM2 };
  });
}

/** Panel purchases as price list lines (generated, so they are recomputed and never saved as manual items). */
export function panelItems(panels: PanelDraft[], catalog: CatalogItemLite[]) {
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  return panelPurchases(panels).flatMap(({ catalogCode, quantity, cutM2 }) => {
    const c = byCode.get(catalogCode);
    if (!c) return [];
    const sheet = panelMaterial(catalogCode).sheet;
    const out: ItemDraft[] = [];
    if (c.unit === "m²") {
      // Sold by area in the price list even though a sheet size is known: buy the area.
      const qty = Math.ceil(panels.filter((p) => p.material === catalogCode).reduce((s, p) => s + panelSize(p).areaM2, 0) * 10 - 1e-9) / 10;
      return [{ catalogCode: c.code, name: tr("{0} (ploče)", c.name), quantity: qty, unit: c.unit, unitPrice: c.unitPrice, generated: true }];
    }
    if (quantity > 0) out.push({ catalogCode: c.code, name: tr("{0} (ploče)", c.name), quantity, unit: c.unit, unitPrice: c.unitPrice, generated: true });
    if (cutM2 > 0 && sheet) {
      // The sheet's price spread over its area.
      const perM2 = Math.round(c.unitPrice / ((sheet[0] * sheet[1]) / 1e6));
      out.push({ catalogCode: c.code, name: tr("{0} (delovi po m²)", c.name), quantity: cutM2, unit: "m²", unitPrice: perM2, generated: true });
    }
    return out;
  });
}

/** One line of the panel cut list: equal plates of one material. */
export interface PanelRow {
  material: string;
  label: string;
  names: string[];
  w: number;
  h: number;
  /** For cut plates: "sečeno, 4× Ø13". */
  note: string;
  count: number;
  areaM2: number;
  kg: number;
  /** Panel indices in this row. */
  indices: number[];
}

/** The same for plates cut alike: material, size (the larger side first) and shape with its holes. */
export function panelKey(p: PanelDraft): string {
  const s = panelSize(p);
  return `${p.material}|${Math.round(Math.max(s.w, s.h))}|${Math.round(Math.min(s.w, s.h))}|${p.cut ? cutKey(p.cut) : ""}`;
}

/** The shape and holes of a cut plate as text; the database gives the fields back in an order of its own. */
function cutKey(cut: PlateCut): string {
  const points = (cut.points ?? []).map((q) => [q.x, q.y, q.r ?? 0, q.c ?? 0].join(","));
  const holes = cut.holes.map((q) => [q.x, q.y, q.d].join(",")).sort();
  return [cut.shape, points.join(" "), holes.join(" ")].join(";");
}

/** Panels grouped into cut sizes (the larger side first), for the cut list and the shop sheet. */
export function panelRows(panels: PanelDraft[]): PanelRow[] {
  const rows = new Map<string, PanelRow>();
  panels.forEach((p, i) => {
    const s = panelSize(p);
    const [w, h] = [Math.round(Math.max(s.w, s.h)), Math.round(Math.min(s.w, s.h))];
    const key = panelKey(p);
    const mat = panelMaterial(p.material);
    const note = p.cut ? [p.cut.shape === "circle" ? tr("krug") : tr("sečeno"), holesSummary(p.cut.holes)].filter(Boolean).join(", ") : "";
    const row = rows.get(key) ?? { material: p.material, label: mat.label, names: [], w, h, note, count: 0, areaM2: 0, kg: 0, indices: [] };
    const real = panelArea(p);
    row.count += 1;
    row.areaM2 += real.areaM2;
    row.kg += real.kg;
    row.indices.push(i);
    if (p.label && !row.names.includes(p.label)) row.names.push(p.label);
    rows.set(key, row);
  });
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label) || b.w * b.h - a.w * a.h);
}

/** The names the app gives to panels, in either language. */
export const PANEL_LABEL = /^(?:Ploča|Panel) (\d+)$/;

/** A name for a new panel: "Ploča N", one past the highest such number in use. */
export function nextPanelLabel(panels: PanelDraft[]): string {
  let n = 0;
  for (const p of panels) {
    const m = PANEL_LABEL.exec(p.label);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return tr("Ploča {0}", n + 1);
}

// ---- 2D ----

/** Whether the view looks straight at the plate's face (so its shape and holes show true). */
function facesView(view: ViewDef, p: PanelDraft): boolean {
  return Math.abs(panelNormal(p)[view.depth]) > 0.995;
}

/**
 * The panel's outline in a view: a cut plate seen face on shows its true shape; otherwise the convex
 * hull of its corners (of both faces, and of the cut outline) projected into the view.
 */
export function panelPolygon(view: ViewDef, p: PanelDraft): P2[] {
  const { w, h } = panelSize(p);
  if (p.cut && facesView(view, p)) return outlinePoints(p.cut, w, h).map((q) => project(view, panelPoint(p, q)));
  const corners = p.cut ? panelFaces(p).flatMap((z) => outlinePoints(p.cut, w, h).map((q) => panelPoint(p, q, z))) : panelCorners(p);
  const pts = corners.map((c) => project(view, c)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P2[]) => {
    const h: P2[] = [];
    for (const q of list) {
      while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** The holes of a cut plate seen face on, as circles in the view; none when it is seen at an angle. */
/** The plate's holes as circles in a view; none unless the view looks at its face. */
export function panelHoles(view: ViewDef, p: PanelDraft): { c: P2; r: number }[] {
  if (!p.cut?.holes.length || !facesView(view, p)) return [];
  return p.cut.holes.map((x) => ({ c: project(view, panelPoint(p, [x.x, x.y])), r: x.d / 2 }));
}

/** An SVG path of the panel in a view, with its holes cut out (use fill-rule evenodd). */
export function panelPath(view: ViewDef, p: PanelDraft): string {
  const poly = panelPolygon(view, p);
  const outer = `M${poly.map((q) => `${q[0]},${q[1]}`).join("L")}Z`;
  return (
    outer +
    panelHoles(view, p)
      .map(({ c, r }) => `M${c[0] + r},${c[1]}A${r},${r} 0 1 0 ${c[0] - r},${c[1]}A${r},${r} 0 1 0 ${c[0] + r},${c[1]}Z`)
      .join("")
  );
}

/** Depth of the panel's middle in a view, for drawing order (nearer pieces drawn later). */
export function panelDepth(view: ViewDef, p: PanelDraft): number {
  const c = add(p.origin, mul(add(p.u, p.v), 0.5));
  return c[view.depth];
}
