/** A point on screen, px. */
type P = [number, number];

/** A rectangle over the 3D view, px from its top left. */
export interface ScreenBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The convex outline around points (Andrew's monotone chain). */
export function hull(points: P[]): P[] {
  const ps = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (ps.length < 3) return ps;
  const half = (list: P[]) => {
    const out: P[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(ps), ...half(ps.reverse())];
}

/**
 * Whether the rectangle takes a piece seen at `points`: it touches the piece's outline, or with
 * `whole` holds all of it. Touching goes by the separating axis test on the outline.
 */
export function insideBox(points: P[], r: ScreenBox, whole: boolean): boolean {
  if (!points.length) return false;
  if (whole) return points.every(([x, y]) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY);
  const poly = hull(points);
  const corners: P[] = [
    [r.minX, r.minY],
    [r.maxX, r.minY],
    [r.maxX, r.maxY],
    [r.minX, r.maxY],
  ];
  const axes: P[] = [
    [1, 0],
    [0, 1],
    ...poly.map((p, k): P => {
      const q = poly[(k + 1) % poly.length];
      return [p[1] - q[1], q[0] - p[0]];
    }),
  ];
  return axes.every(([ax, ay]) => {
    if (Math.abs(ax) + Math.abs(ay) < 1e-9) return true;
    const a = poly.map(([x, y]) => x * ax + y * ay);
    const b = corners.map(([x, y]) => x * ax + y * ay);
    return Math.max(...a) >= Math.min(...b) && Math.max(...b) >= Math.min(...a);
  });
}
