import { useEffect, useRef, useState, type PointerEvent } from "react";

export type Box = [x: number, y: number, w: number, h: number];

/** How far a drawing can be zoomed in. */
const MOST = 60;
/** A press that moved less than this is still a click, px. */
const SLIP = 4;

function scaled(b: Box, base: Box, k: number, at: [number, number]): Box {
  const w = Math.min(base[2], Math.max(base[2] / MOST, b[2] * k));
  const f = w / b[2];
  if (w === base[2]) return base;
  return [at[0] - (at[0] - b[0]) * f, at[1] - (at[1] - b[1]) * f, w, b[3] * f];
}

/** Zoom with the wheel or buttons and panning by dragging, for an SVG shown through `viewBox`. */
export function useZoomBox(base: Box, on: boolean) {
  const svg = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState<{ of: string; b: Box } | null>(null);
  const key = base.join();
  // Another drawing starts from the whole of it.
  const now = on && box?.of === key ? box.b : base;
  const drag = useRef<{ id: number; x: number; y: number; from: Box; moved: boolean } | null>(null);
  const latest = useRef({ now, base, key });
  useEffect(() => {
    latest.current = { now, base, key };
  });

  useEffect(() => {
    const el = svg.current;
    if (!on || !el) return;
    // React listens for the wheel passively, and the page would scroll along.
    const onWheel = (e: WheelEvent) => {
      const m = el.getScreenCTM();
      if (!m) return;
      e.preventDefault();
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      const { now: b, base: whole, key: of } = latest.current;
      setBox({ of, b: scaled(b, whole, Math.exp(Math.max(-1, Math.min(1, e.deltaY / 300))), [p.x, p.y]) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [on]);

  const zoom = (k: number) => setBox({ of: key, b: scaled(now, base, k, [now[0] + now[2] / 2, now[1] + now[3] / 2]) });
  const handlers = on
    ? {
        onPointerDown: (e: PointerEvent<SVGSVGElement>) => {
          if (e.button === 0) drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: now, moved: false };
        },
        onPointerMove: (e: PointerEvent<SVGSVGElement>) => {
          const d = drag.current;
          const m = e.currentTarget.getScreenCTM();
          if (!d || d.id !== e.pointerId || !m) return;
          const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
          if (!d.moved) {
            if (Math.hypot(dx, dy) < SLIP) return;
            d.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          setBox({ of: key, b: [d.from[0] - dx / m.a, d.from[1] - dy / m.d, d.from[2], d.from[3]] });
        },
        onPointerUp: () => {
          // The click that ends a drag comes right after; it is told apart by `moved`.
          if (!drag.current?.moved) drag.current = null;
          else setTimeout(() => (drag.current = null));
        },
        onPointerCancel: () => {
          drag.current = null;
        },
        onClickCapture: (e: { stopPropagation: () => void }) => {
          if (drag.current?.moved) e.stopPropagation();
        },
      }
    : {};
  return { svg, viewBox: now.join(" "), zoom, handlers };
}
