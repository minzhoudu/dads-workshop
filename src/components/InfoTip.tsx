"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * A "?" next to a label that explains it. Opens on hover and keyboard focus, and on a tap, since a
 * phone has no hover; closes on a second tap, a tap elsewhere or Escape.
 */
export function InfoTip({ children, align = "left", label = tr("Objašnjenje") }: { children: ReactNode; align?: "left" | "right"; label?: string }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const open = pinned || hovered;

  useEffect(() => {
    if (!pinned) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [pinned]);

  return (
    <span ref={ref} className="relative inline-flex" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        className={`flex h-4 w-4 items-center justify-center rounded-full border text-[10px] leading-none font-semibold transition-colors ${
          open ? "border-spark-400 text-spark-300" : "border-steel-500 text-steel-400 hover:border-steel-300 hover:text-steel-200"
        }`}
        onClick={() => setPinned((p) => !p)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
      >
        ?
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`absolute top-6 z-30 w-64 max-w-[calc(100vw-3rem)] rounded-md border border-steel-600 bg-steel-900 p-3 text-xs leading-relaxed font-normal text-steel-200 normal-case shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </span>
      )}
    </span>
  );
}
