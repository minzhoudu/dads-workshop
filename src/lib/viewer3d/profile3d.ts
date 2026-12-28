import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix4,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { fittingSolids, type Finish, type SolidShape } from "@/lib/fittings";
import { holeCentre, holeSpans, holesOn } from "@/lib/holes";
import { sectionFrame, type MemberCut, type SectionLie } from "@/lib/joints";
import { panelCorners, panelFaces, panelNormal, panelSize } from "@/lib/panels";
import { circlePoints, outlinePoints } from "@/lib/plates";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";

/**
 * Cross-section of a profile in its own plane, centred on the bar's centreline, in mm.
 * The larger side lies along local X and the smaller along local Y (see `memberMatrix`).
 */
export function profileShape(p: Pick<ProfileLite, "kind" | "widthMm" | "heightMm" | "thicknessMm">): Shape {
  const big = Math.max(p.widthMm, p.heightMm, 1);
  const small = Math.max(Math.min(p.widthMm, p.heightMm), 1);
  const w = big / 2;
  const h = small / 2;
  // Wall thickness, kept inside the section so a hole never closes up or turns inside out.
  const t = Math.min(Math.max(p.thicknessMm, 0.5), small / 2 - 0.25);

  const rect = <T extends Path>(s: T, hw: number, hh: number): T => {
    s.moveTo(-hw, -hh);
    s.lineTo(hw, -hh);
    s.lineTo(hw, hh);
    s.lineTo(-hw, hh);
    s.closePath();
    return s;
  };
  const poly = (pts: [number, number][]) => {
    const s = new Shape();
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    s.closePath();
    return s;
  };

  switch (p.kind) {
    case "square_tube":
    case "rect_tube": {
      const s = rect(new Shape(), w, h);
      if (t > 0 && t < h) s.holes.push(rect(new Path(), w - t, h - t));
      return s;
    }
    case "round_tube": {
      const s = new Shape().absarc(0, 0, w, 0, Math.PI * 2, false);
      if (t < w) s.holes.push(new Path().absarc(0, 0, w - t, 0, Math.PI * 2, true));
      return s;
    }
    case "round_bar":
      return new Shape().absarc(0, 0, w, 0, Math.PI * 2, false);
    case "angle":
      return poly([
        [-w, -h],
        [w, -h],
        [w, -h + t],
        [-w + t, -h + t],
        [-w + t, h],
        [-w, h],
      ]);
    case "u_channel":
      return poly([
        [-w, -h],
        [w, -h],
        [w, h],
        [w - t, h],
        [w - t, -h + t],
        [-w + t, -h + t],
        [-w + t, h],
        [-w, h],
      ]);
    case "flat_bar":
    case "square_bar":
    default:
      return rect(new Shape(), w, h);
  }
}

/** The profile extruded over a length of 1 mm; `memberMatrix` stretches it to the bar's length. */
export function profileGeometry(p: Pick<ProfileLite, "kind" | "widthMm" | "heightMm" | "thicknessMm">): ExtrudeGeometry {
  return new ExtrudeGeometry(profileShape(p), { depth: 1, bevelEnabled: false, steps: 1, curveSegments: 20 });
}

/**
 * Places a unit-length profile on the bar from `a` to `b`: local Z runs along the bar and is
 * scaled to its length, local X/Y follow `sectionFrame` (the larger side along the model's depth,
 * or upright for a turned bar). Returns null for a bar of no length.
 */
export function memberMatrix(a: Vec3, b: Vec3, lie?: SectionLie): Matrix4 | null {
  const f = sectionFrame(a, b, lie);
  if (!f) return null;
  const v = (p: Vec3) => new Vector3(p[0], p[1], p[2]);
  return new Matrix4()
    .makeBasis(v(f.ex), v(f.ey), v(f.dir))
    .multiply(new Matrix4().makeScale(1, 1, f.length))
    .setPosition(a[0], a[1], a[2]);
}

/**
 * The unit-length profile with its ends cut as `cut` says, for a bar placed by `memberMatrix(a, b, lie)`:
 * each end face is tilted so the bar reaches `k·s` past its centreline end at section point s.
 */
export function cutGeometry(base: BufferGeometry, a: Vec3, b: Vec3, cut: MemberCut, lie?: SectionLie): BufferGeometry {
  const f = sectionFrame(a, b, lie);
  const g = base.clone();
  if (!f) return g;
  const dot = (u: Vec3, w: Vec3) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const ka = [dot(cut.a.k, f.ex), dot(cut.a.k, f.ey)];
  const kb = [dot(cut.b.k, f.ex), dot(cut.b.k, f.ey)];
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setZ(i, z < 0.5 ? -(ka[0] * x + ka[1] * y) / f.length : 1 + (kb[0] * x + kb[1] * y) / f.length);
  }
  pos.needsUpdate = true;

  // The sides stay in their planes; only the end faces (group 0 of an extrusion) turn, so they get new normals.
  const normal = g.getAttribute("normal");
  const cap = g.groups.find((gr) => gr.materialIndex === 0);
  if (normal && cap) {
    const p0 = new Vector3();
    const p1 = new Vector3();
    const p2 = new Vector3();
    const scale = new Vector3(1, 1, f.length);
    for (let t = cap.start; t + 2 < cap.start + cap.count; t += 3) {
      p0.fromBufferAttribute(pos, t).multiply(scale);
      p1.fromBufferAttribute(pos, t + 1).multiply(scale);
      p2.fromBufferAttribute(pos, t + 2).multiply(scale);
      // Normal in the stretched (world-sized) space, taken back to the unit geometry's space.
      const n = p1.sub(p0).cross(p2.sub(p0)).multiply(scale).normalize();
      for (let k = 0; k < 3; k++) normal.setXYZ(t + k, n.x, n.y, n.z);
    }
    normal.needsUpdate = true;
  }
  g.computeBoundingSphere();
  return g;
}

/** Bounding box of all bar ends, padded by the largest profile, as [min, max]. */
export function modelBounds(points: Vec3[], pad: number): [Vec3, Vec3] {
  if (!points.length)
    return [
      [-500, -500, -500],
      [500, 500, 500],
    ];
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[k] - pad);
      max[k] = Math.max(max[k], p[k] + pad);
    }
  }
  return [min, max];
}

/** A plate as a box: the unit cube stretched along the panel's edges and thickness (see lib/panels). */
export function panelGeometry(p: PanelDraft): BufferGeometry {
  if (p.cut) return cutPlateGeometry(p);
  const c = panelCorners(p);
  const o = new Vector3(...c[0]);
  const u = new Vector3(...c[1]).sub(o);
  const v = new Vector3(...c[3]).sub(o);
  const t = new Vector3(...c[4]).sub(o);
  // A plate of no thickness still needs a face to draw.
  if (t.length() < 0.1) t.copy(new Vector3().crossVectors(u, v).normalize().multiplyScalar(0.1));
  const m = new Matrix4().makeBasis(u, v, t).setPosition(o);
  return new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5).applyMatrix4(m);
}

/** A cut plate: its outline with the holes, extruded by the thickness and placed in the model. */
function cutPlateGeometry(p: PanelDraft): BufferGeometry {
  const { w, h } = panelSize(p);
  const shape = new Shape(outlinePoints(p.cut, w, h).map(([x, y]) => new Vector2(x, y)));
  for (const x of p.cut?.holes ?? [])
    shape.holes.push(
      new Path(
        circlePoints(x.x, x.y, x.d / 2, Math.PI / 12)
          .map(([a, b]) => new Vector2(a, b))
          .reverse(),
      ),
    );
  const [lo, hi] = panelFaces(p);
  const depth = Math.max(hi - lo, 0.1);
  const n = panelNormal(p);
  const e1 = new Vector3(...p.u).normalize();
  const e2 = new Vector3(...p.v).normalize();
  const nv = new Vector3(...n);
  const m = new Matrix4().makeBasis(e1, e2, nv).setPosition(new Vector3(...p.origin).addScaledVector(nv, lo));
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 }).applyMatrix4(m);
}

/** A unit cylinder along Y, from y = −½ to ½, of diameter 1: one hole's bore, placed by `holeMatrices`. */
export function holeGeometry(): CylinderGeometry {
  return new CylinderGeometry(0.5, 0.5, 1, 20, 1, false);
}

/** How far a hole's bore stands out of the wall on each side, mm, so its end shows on the surface as the hole. */
const PROUD = 0.25;

/**
 * Where each wall a piece's holes pass through is drilled, as matrices for `holeGeometry`: a bore as
 * wide as the hole and as long as the wall is thick, in model coordinates, with the hole's index in
 * `m.holes` (so a click on it can change or remove that hole).
 */
export function holeMatrices(m: MemberDraft, p: ProfileLite): { hole: number; matrix: Matrix4 }[] {
  const f = sectionFrame(m.a, m.b, m);
  if (!f || !m.holes?.length) return [];
  const out: { hole: number; matrix: Matrix4 }[] = [];
  const on = new Set(holesOn(m, f.length));
  for (const [k, hole] of m.holes.entries()) {
    if (!on.has(hole)) continue;
    const c = holeCentre(m, f, hole);
    const along = hole.axis === "x" ? f.ex : f.ey;
    const across = hole.axis === "x" ? f.ey : f.ex;
    const ax = new Vector3(...along);
    for (const [s0, s1] of holeSpans(p, hole)) {
      const mid = (s0 + s1) / 2;
      const o = new Vector3(c[0] + along[0] * mid, c[1] + along[1] * mid, c[2] + along[2] * mid);
      out.push({
        hole: k,
        matrix: new Matrix4()
          .makeBasis(
            new Vector3(...across).multiplyScalar(hole.d),
            ax.clone().multiplyScalar(s1 - s0 + 2 * PROUD),
            new Vector3(...f.dir).multiplyScalar(hole.d),
          )
          .setPosition(o),
      });
    }
  }
  return out;
}

/**
 * How hardware looks by what it is made of. The scene has lights but nothing to reflect, so metal is
 * kept only half metallic: fully metallic it would look almost black.
 */
export const FINISH_LOOK: Record<Finish, { color: string; metalness: number; roughness: number }> = {
  steel: { color: "#b4bcc5", metalness: 0.45, roughness: 0.4 },
  zinc: { color: "#dde2e7", metalness: 0.45, roughness: 0.3 },
  black: { color: "#2b2e33", metalness: 0.15, roughness: 0.5 },
  rubber: { color: "#1a1b1d", metalness: 0, roughness: 0.95 },
  brass: { color: "#d4ab35", metalness: 0.5, roughness: 0.35 },
  hole: { color: "#0a0d10", metalness: 0, roughness: 1 },
};

/**
 * The solids hardware is built from, each filling the unit cube around the origin and placed by
 * `fittingMatrices`; round ones run along Y, a cone and a pyramid narrowing toward +Y.
 */
export function fittingGeometries(): Record<SolidShape, BufferGeometry> {
  const pyramid = new CylinderGeometry(0, Math.SQRT1_2, 1, 4, 1);
  pyramid.rotateY(Math.PI / 4);
  // A ring 1 across and 0.4 across its hole, its tube stretched to the whole height.
  const torus = new TorusGeometry(0.35, 0.15, 16, 48);
  torus.rotateX(Math.PI / 2);
  torus.scale(1, 1 / 0.3, 1);
  return {
    box: new BoxGeometry(1, 1, 1),
    cyl: new CylinderGeometry(0.5, 0.5, 1, 32, 1),
    cone: new CylinderGeometry(0.3, 0.5, 1, 32, 1),
    pyramid,
    sphere: new SphereGeometry(0.5, 24, 16),
    torus,
  };
}

/** The solids of a piece's hardware as matrices for `fittingGeometries`, with the fitting's index in `m.fittings`. */
export function fittingMatrices(
  m: MemberDraft,
  p: ProfileLite | undefined,
  itemOf: (code: string) => { code: string; name: string } | undefined,
): { fit: number; shape: SolidShape; finish: Finish; matrix: Matrix4 }[] {
  if (!m.fittings?.length) return [];
  return m.fittings.flatMap((x, k) =>
    fittingSolids(m, x, p, itemOf(x.code)).map((s) => ({
      fit: k,
      shape: s.shape,
      finish: s.finish,
      matrix: new Matrix4().makeBasis(new Vector3(...s.axes[0]), new Vector3(...s.axes[1]), new Vector3(...s.axes[2])).setPosition(...s.centre),
    })),
  );
}
