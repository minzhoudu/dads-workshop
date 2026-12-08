import { ExtrudeGeometry, Matrix4, Path, Shape, Vector3 } from "three";
import type { ProfileLite, Vec3 } from "@/lib/types";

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

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Z = new Vector3(0, 0, 1);

/**
 * Places a unit-length profile on the bar from `a` to `b`: local Z runs along the bar and is
 * scaled to its length. The larger side of the section points along the model's depth (Z), as the
 * 2D views assume when they draw the smaller side; a bar that itself runs along Z turns it to X.
 * Returns null for a bar of no length.
 */
export function memberMatrix(a: Vec3, b: Vec3): Matrix4 | null {
  const dir = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  if (len < 0.5) return null;
  dir.divideScalar(len);
  const ref = Math.abs(dir.dot(AXIS_Z)) > 0.9 ? AXIS_X : AXIS_Z;
  const ex = ref
    .clone()
    .sub(dir.clone().multiplyScalar(ref.dot(dir)))
    .normalize();
  const ey = new Vector3().crossVectors(dir, ex);
  return new Matrix4()
    .makeBasis(ex, ey, dir)
    .multiply(new Matrix4().makeScale(1, 1, len))
    .setPosition(a[0], a[1], a[2]);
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
