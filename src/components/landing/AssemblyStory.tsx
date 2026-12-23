"use client";

import { usePrefs } from "@/lib/i18n/client";
import { key, tr } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { number, toUnit } from "@/lib/format";
import { BenchFaces, benchView, Dimension } from "./BenchDrawing";
import { BENCH, BENCH_SIZE, clamp01, ease, project, type Part, type V3 } from "./iso";

const STEPS = [
  {
    get title() {
      return tr("Nacrtaj konstrukciju");
    },
    get text() {
      return tr(
        "Šipke crtaš od tačke do tačke u 3D ili na crtežu u 2D. Krajevi se sami lepe za uglove, sredine i ivice drugih delova, a tačnu meru samo ukucaš.",
      );
    },
  },
  {
    get title() {
      return tr("Spoji, dodaj ploče i rupe");
    },
    get text() {
      return tr(
        "Spojevi u gerung ili sučeono, lim ili drvo u ramu, rupe kroz jedan ili oba zida, okov iz cenovnika. Sklop kopiraš, a izmena na jednoj kopiji važi za sve.",
      );
    },
  },
  {
    get title() {
      return tr("Krojna lista se pravi sama");
    },
    get text() {
      return tr(
        "Dužine sečenja sa uglovima, rupe i pozicije za radionicu. Delove slaže na šipke od 6 m i pokazuje koliko ostaje, a limove raspoređuje na table.",
      );
    },
  },
  {
    get title() {
      return tr("Cena i ponuda za kupca");
    },
    get text() {
      return tr("Čelik po šipki ili po kilogramu, ploče, okov, sati rada, režija i marža. Jednim klikom dobiješ radionički list ili ponudu u PDF-u.");
    },
  },
];

/** The example's cut list: a workbench of 40×40 tube, 2 mm sheet and a plywood top. */
const CUTS: [string, string, number][] = [
  ["1", key("Noga"), 850],
  ["2", key("Duga poprečna"), 1320],
  ["3", key("Kratka poprečna"), 620],
];
const BAR = 6000;
/** Twelve cuts with the default 3 mm kerf each. */
const used = 4 * CUTS.reduce((s, c) => s + c[2] + 3, 0);
const bars = Math.ceil(used / BAR);

/** The example's price, from the app's starting price list. */
const PRICE = (() => {
  const steel = bars * 1944;
  const sheets = 4550 + 8200;
  const work = 5 * 2000;
  const base = steel + sheets + work;
  const extra = Math.round(base * 1.1 * 1.2) - base;
  return {
    rows: [
      [key("Čelik, 2 šipke"), steel],
      [key("Lim 2 mm i šperploča"), sheets],
      [key("Rad, 5 h"), work],
      [key("Režija 10 % i marža 20 %"), extra],
    ] as [string, number][],
    total: base + extra,
  };
})();

const REDUCED = "(prefers-reduced-motion: reduce)";

/** Whether the visitor asked for less motion; false while the page is rendered on the server. */
export function useReducedMotion() {
  return useSyncExternalStore(
    (changed) => {
      const q = window.matchMedia(REDUCED);
      q.addEventListener("change", changed);
      return () => q.removeEventListener("change", changed);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

const W = 640;
const H = 520;

/**
 * The story of one job told while the page scrolls: the bench is drawn, gets its plates, its measures
 * and its cut list, and ends as a price. The picture stays in place while the steps go by.
 */
export function AssemblyStory() {
  usePrefs();
  const section = useRef<HTMLElement>(null);
  const [p, setP] = useState(0);
  const still = useReducedMotion();

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = section.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setP(clamp01(-r.top / Math.max(1, r.height - window.innerHeight)));
    };
    const soon = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, []);

  const n = STEPS.length;
  const at = p * n;
  const active = Math.min(n - 1, Math.floor(at));
  /** How far step `k` has gone, 0–1. */
  const stepT = (k: number) => clamp01(at - k);
  const partT = (part: Part) => (still ? 1 : ease(clamp01((stepT(part.step) - part.at[0]) / (part.at[1] - part.at[0]))));
  const shift = (part: Part): V3 => {
    const t = partT(part);
    return [part.from[0] * (1 - t), part.from[1] * (1 - t), part.from[2] * (1 - t)];
  };
  const { L, W: D, H: Z } = BENCH_SIZE;
  const measures = still ? (active >= 2 ? 1 : 0) : stepT(2);
  const price = still ? (active >= 3 ? 1 : 0) : ease(clamp01(stepT(3) * 1.6));
  // The bench steps back and aside to make room for the cut list and the offer.
  const fit = benchView(still ? 0.6 : 0.35 + p * 0.45, 0.5, W, H, 0.72 - 0.12 * ease(clamp01(measures * 2)));
  const view = { ...fit, cx: fit.cx - 70 * price, cy: fit.cy + 30 * ease(clamp01(measures * 2)) - 30 * price };
  // Sparks where the top frame's rails meet the legs, as each one comes in.
  const sparks = BENCH.filter((b) => b.id.startsWith("top-") || b.id.startsWith("low-")).flatMap((b) => {
    const t = still ? 1 : clamp01((at - b.step - b.at[1]) * 6);
    const glow = t > 0 && t < 1 ? 1 - t : 0;
    const y = (b.min[1] + b.max[1]) / 2;
    const ends: V3[] =
      b.max[0] - b.min[0] > b.max[2] - b.min[2]
        ? [
            [b.min[0], y, (b.min[2] + b.max[2]) / 2],
            [b.max[0], y, (b.min[2] + b.max[2]) / 2],
          ]
        : [
            [(b.min[0] + b.max[0]) / 2, y, b.min[2]],
            [(b.min[0] + b.max[0]) / 2, y, b.max[2]],
          ];
    return glow ? ends.map((e, i) => ({ key: `${b.id}-${i}`, at: project(view, e), glow })) : [];
  });

  return (
    <section ref={section} className="relative" style={{ height: `${n * 90 + 60}vh` }} aria-label={tr("Kako radi")}>
      <div className="sticky top-14 flex h-[calc(100svh-3.5rem)] flex-col gap-4 py-6 md:flex-row md:items-center md:gap-10">
        <ol className="relative order-2 flex-none md:order-1 md:max-w-md md:flex-1">
          {STEPS.map((s, k) => (
            <li
              key={s.title}
              className={`transition-all duration-500 ${k === active ? "opacity-100" : "pointer-events-none absolute inset-x-0 top-0 opacity-0 md:pointer-events-auto md:static md:opacity-35"} md:mb-6`}
              aria-current={k === active ? "step" : undefined}
            >
              <div className="flex items-baseline gap-3">
                <span className={`font-mono text-sm ${k === active ? "text-spark-400" : "text-steel-500"}`}>0{k + 1}</span>
                <h3 className="text-xl font-semibold text-steel-100 md:text-2xl">{s.title}</h3>
              </div>
              <p className={`mt-2 pl-8 text-sm leading-relaxed text-steel-300 md:text-base ${k === active ? "" : "md:hidden"}`}>{s.text}</p>
            </li>
          ))}
          <div className="mt-4 ml-8 h-1 w-40 overflow-hidden rounded-full bg-steel-800" aria-hidden>
            <div className="h-full rounded-full bg-gradient-to-r from-spark-500 to-spark-300" style={{ width: `${p * 100}%` }} />
          </div>
        </ol>

        <div className="blueprint relative order-1 min-h-0 flex-1 overflow-hidden rounded-2xl ring-1 ring-sky-200/15 md:order-2 md:h-[min(78vh,640px)] md:flex-[1.4]">
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
            <BenchFaces view={view} shift={shift} fade={(part) => (still ? 1 : Math.min(1, partT(part) * 3))} />
            {sparks.map((s) => (
              <g key={s.key} opacity={s.glow}>
                <circle cx={s.at[0]} cy={s.at[1]} r={14} fill="url(#spark)" />
                <circle cx={s.at[0]} cy={s.at[1]} r={3} fill="#fff7e6" />
              </g>
            ))}
            <Dimension view={view} a={[0, 0, D + 160]} b={[L, 0, D + 160]} label={toUnit(1400)} t={clamp01(measures * 3)} />
            <Dimension view={view} a={[-160, 0, 0]} b={[-160, 0, D]} label={toUnit(700)} t={clamp01(measures * 3 - 0.5)} side={-1} />
            <Dimension view={view} a={[L + 160, 0, 0]} b={[L + 160, Z, 0]} label={toUnit(880)} t={clamp01(measures * 3 - 1)} side={-1} />
            <defs>
              <radialGradient id="spark">
                <stop offset="0" stopColor="#ffd9b0" />
                <stop offset="0.4" stopColor="#ff8a3d" stopOpacity="0.8" />
                <stop offset="1" stopColor="#ff6a1a" stopOpacity="0" />
              </radialGradient>
            </defs>
          </svg>

          <div
            className={`absolute top-3 left-3 w-60 rounded-lg bg-steel-950/90 p-3 font-mono text-[11px] text-steel-300 shadow-2xl ring-1 ring-steel-700 transition-all duration-500 max-sm:w-52 max-sm:text-[10px] ${price > 0.3 ? "max-md:opacity-0!" : ""}`}
            style={{ opacity: clamp01(measures * 2 - 0.6), transform: `translateY(${(1 - clamp01(measures * 2 - 0.6)) * 16}px)` }}
          >
            <div className="mb-1.5 flex items-baseline justify-between font-sans">
              <span className="text-[10px] font-semibold tracking-[0.14em] text-spark-400 uppercase">{tr("Krojna lista")}</span>
              <span className="text-[10px] text-steel-500">{tr("KV 40×40×1,8")}</span>
            </div>
            {CUTS.map(([pos, name, len]) => (
              <div key={pos} className="flex justify-between gap-2 border-b border-steel-800 py-0.5 whitespace-nowrap">
                <span>
                  {pos}. {tr(name)}
                </span>
                <span className="text-steel-100">{tr("4 × {0} mm", toUnit(len))}</span>
              </div>
            ))}
            <div className="mt-1.5 text-steel-400">{tr("{0} šipke od 6 m · ostaje {1} mm", bars, toUnit(bars * BAR - used))}</div>
          </div>

          <div
            className="absolute right-3 bottom-3 w-64 rounded-lg bg-steel-950/90 p-3 text-xs text-steel-300 shadow-2xl ring-1 ring-steel-700 max-sm:w-56"
            style={{ opacity: price, transform: `translateY(${(1 - price) * 24}px)` }}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10px] font-semibold tracking-[0.14em] text-spark-400 uppercase">{tr("Ponuda")}</span>
              <span className="rounded bg-spark-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-spark-300 ring-1 ring-spark-500/30">{tr("PDF")}</span>
            </div>
            {PRICE.rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2 py-0.5">
                <span>{tr(label)}</span>
                <span className="font-mono text-steel-100">{number(value)}</span>
              </div>
            ))}
            <div className="mt-1.5 flex items-baseline justify-between border-t border-steel-700 pt-1.5">
              <span className="font-semibold text-steel-100">{tr("Ukupno")}</span>
              <span className="font-mono text-lg font-semibold text-spark-400">{tr("{0} din", number(Math.round(PRICE.total * price)))}</span>
            </div>
          </div>
          <div
            className={`absolute bottom-3 left-3 rounded bg-steel-950/70 px-2 py-0.5 text-[10px] text-sky-100/70 transition-opacity ${price > 0.3 ? "max-md:opacity-0" : ""}`}
          >
            {tr("Primer: radni sto 1400 × 700 × 880 mm")}
          </div>
        </div>
      </div>
    </section>
  );
}
