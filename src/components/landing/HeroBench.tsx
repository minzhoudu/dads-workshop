"use client";

import { usePrefs } from "@/lib/i18n/client";
import { tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useReducedMotion } from "./AssemblyStory";
import { BenchFaces, benchView, Dimension } from "./BenchDrawing";
import { BENCH_SIZE } from "./iso";

const W = 560;
const H = 420;

/** The bench on a blueprint, turning slowly back and forth; still for those who ask for less motion. */
export function HeroBench() {
  usePrefs();
  const [yaw, setYaw] = useState(0.55);
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setYaw(0.55 + Math.sin((now - start) / 2600) * 0.32);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [still]);
  const view = benchView(yaw, 0.5, W, H, 0.7);
  const { L, W: D, H: Z } = BENCH_SIZE;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={tr("Radni sto 1400 × 700 × 880 mm nacrtan u aplikaciji")}>
      <BenchFaces view={view} blueprint />
      <Dimension view={view} a={[0, 0, D + 140]} b={[L, 0, D + 140]} label="1400" t={1} />
      <Dimension view={view} a={[L + 140, 0, D]} b={[L + 140, Z, D]} label="880" t={1} side={-1} />
      <Dimension view={view} a={[L + 140, 0, 0]} b={[L + 140, 0, D]} label="700" t={1} side={-1} />
    </svg>
  );
}
