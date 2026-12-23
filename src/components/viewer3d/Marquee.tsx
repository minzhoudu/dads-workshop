import { type RefObject, useEffect, useRef, useState } from "react";
import type { ScreenBox } from "@/lib/viewer3d/marquee";

/** Less than this is a click, not a drag, px. */
const SLIP = 4;

/**
 * The rectangle dragged over the 3D view to select what it touches (with Alt only what is wholly in
 * it). `onDone` gets it when the button comes up, or null for a click and when it was given up.
 */
export function Marquee({
  from,
  within,
  onDone,
}: {
  from: { x: number; y: number };
  within: RefObject<HTMLElement | null>;
  onDone: (r: ScreenBox | null, inside: boolean) => void;
}) {
  const [to, setTo] = useState<{ x: number; y: number; alt: boolean } | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const box = (x: number, y: number): ScreenBox | null => {
      const r = within.current?.getBoundingClientRect();
      if (!r || Math.hypot(x - from.x, y - from.y) <= SLIP) return null;
      return { minX: Math.min(x, from.x) - r.left, maxX: Math.max(x, from.x) - r.left, minY: Math.min(y, from.y) - r.top, maxY: Math.max(y, from.y) - r.top };
    };
    const onMove = (e: PointerEvent) => {
      const r = within.current?.getBoundingClientRect();
      if (r) setOrigin({ x: r.left, y: r.top });
      setTo({ x: e.clientX, y: e.clientY, alt: e.altKey });
    };
    const onUp = (e: PointerEvent) => done.current(box(e.clientX, e.clientY), e.altKey);
    const giveUp = () => done.current(null, false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      giveUp();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", giveUp);
    window.addEventListener("blur", giveUp);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", giveUp);
      window.removeEventListener("blur", giveUp);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [from, within]);
  if (!to || !origin || Math.hypot(to.x - from.x, to.y - from.y) <= SLIP) return null;
  return (
    <div
      className={`pointer-events-none absolute z-10 border ${to.alt ? "border-sky-300 bg-sky-300/15" : "border-dashed border-spark-400 bg-spark-400/15"}`}
      style={{
        left: Math.min(to.x, from.x) - origin.x,
        top: Math.min(to.y, from.y) - origin.y,
        width: Math.abs(to.x - from.x),
        height: Math.abs(to.y - from.y),
      }}
    />
  );
}
