import type { P2 } from "./views";
import type { Rect } from "./spacing";

/**
 * Selection rectangle, as when selecting files in Windows: it picks every piece it touches, in
 * whichever direction it is dragged. With Alt held it picks only pieces lying entirely inside,
 * e.g. the infill bars of a gate without the frame around them.
 *
 * (The first version used the CAD convention, inside to the right and touching to the left; a
 * left-to-right drag that skipped most pieces looked like a bug, so direction no longer matters.)
 */
export type MarqueeMode = "inside" | "touch";

export function marqueeMode(insideOnly: boolean): MarqueeMode {
  return insideOnly ? "inside" : "touch";
}

export function rectFrom(a: P2, b: P2): Rect {
  return { minX: Math.min(a[0], b[0]), minY: Math.min(a[1], b[1]), maxX: Math.max(a[0], b[0]), maxY: Math.max(a[1], b[1]) };
}

const inRect = (p: P2, r: Rect) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minY && p[1] <= r.maxY;

/** True when every corner of the piece's outline is inside the rectangle. */
export function polygonInside(poly: P2[], r: Rect): boolean {
  return poly.length > 0 && poly.every((p) => inRect(p, r));
}

/** True when a convex outline and the rectangle overlap (separating axis test). */
export function polygonTouches(poly: P2[], r: Rect): boolean {
  if (!poly.length) return false;
  const corners: P2[] = [
    [r.minX, r.minY],
    [r.maxX, r.minY],
    [r.maxX, r.maxY],
    [r.minX, r.maxY],
  ];
  const axes: P2[] = [
    [1, 0],
    [0, 1],
  ];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k];
    const q = poly[(k + 1) % poly.length];
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    if (Math.abs(ex) + Math.abs(ey) > 1e-9) axes.push([-ey, ex]);
  }
  for (const [ax, ay] of axes) {
    let pMin = Infinity;
    let pMax = -Infinity;
    for (const [x, y] of poly) {
      const d = x * ax + y * ay;
      pMin = Math.min(pMin, d);
      pMax = Math.max(pMax, d);
    }
    let rMin = Infinity;
    let rMax = -Infinity;
    for (const [x, y] of corners) {
      const d = x * ax + y * ay;
      rMin = Math.min(rMin, d);
      rMax = Math.max(rMax, d);
    }
    if (pMax < rMin || rMax < pMin) return false;
  }
  return true;
}
