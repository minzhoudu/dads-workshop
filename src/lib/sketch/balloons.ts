/** A drawn piece as a 2D line between its projected ends; an end-on piece has `a` equal to `b`. */
export interface BalloonSource {
  pos: number;
  a: [number, number];
  b: [number, number];
}

export interface Balloon {
  pos: number;
  x: number;
  y: number;
}

/** Spots tried along a piece, from its middle outwards. */
const ALONG = [0.5, 0.3, 0.7, 0.15, 0.85];

/**
 * One position-number balloon per cut-list position, placed on one of its pieces where it does not
 * cover another balloon. Longer pieces are tried first, and along each piece the middle first; if
 * every spot collides, the one furthest from the others is used.
 */
export function placeBalloons(shapes: BalloonSource[], r: number): Balloon[] {
  const byPos = new Map<number, { s: BalloonSource; len: number }[]>();
  for (const s of shapes) {
    const list = byPos.get(s.pos) ?? [];
    list.push({ s, len: Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) });
    byPos.set(s.pos, list);
  }
  const minGap = 2.2 * r;
  const placed: Balloon[] = [];
  for (const pos of [...byPos.keys()].sort((x, y) => x - y)) {
    const pieces = byPos.get(pos)!.sort((x, y) => y.len - x.len);
    let best: { x: number; y: number; clear: number } | null = null;
    search: for (const { s, len } of pieces) {
      for (const t of len < 4 * r ? [0.5] : ALONG) {
        const x = s.a[0] + (s.b[0] - s.a[0]) * t;
        const y = s.a[1] + (s.b[1] - s.a[1]) * t;
        const clear = placed.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.y - y)), Infinity);
        if (!best || clear > best.clear) best = { x, y, clear };
        if (clear >= minGap) break search;
      }
    }
    if (best) placed.push({ pos, x: best.x, y: best.y });
  }
  return placed;
}
