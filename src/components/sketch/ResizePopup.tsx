"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { measure, parseNumber } from "@/lib/format";
import type { MemberDraft } from "@/lib/types";

/** What typing `value` would do (with the side chosen, when there are sides): the new pieces and a sentence, or why not. */
export type ResizePlan = (members: MemberDraft[], value: number, side: 0 | 1) => { members: MemberDraft[]; note: string } | { error: string };

/**
 * A small box over the drawing for typing a new size for a dimension; `plan` says what that does,
 * e.g. stretch the model or move the selection.
 */
export function ResizePopup({
  x,
  y,
  title,
  current,
  sides,
  initialSide,
  members,
  plan,
  allowZero = false,
  onApply,
  onClose,
}: {
  /** Where it was opened, in px on the window. */
  x: number;
  y: number;
  title: string;
  current: number;
  /** Labels for the two ways it can go, or none when there is only one. */
  sides: [string, string] | null;
  initialSide: 0 | 1;
  members: MemberDraft[];
  plan: ResizePlan;
  /** A clear distance may be typed as 0 (touching); a size may not. */
  allowZero?: boolean;
  onApply: (next: MemberDraft[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(String(Math.round(current * 10) / 10).replace(".", ","));
  const [side, setSide] = useState<0 | 1>(initialSide);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  const value = parseNumber(text) ?? NaN;
  const valid = Number.isFinite(value) && (allowZero ? value >= 0 : value > 0);
  const result = valid && Math.abs(value - current) >= 0.05 ? plan(members, value, side) : null;
  const error = !valid ? tr("Upiši meru u milimetrima.") : result && "error" in result ? result.error : null;

  function apply() {
    if (result && !("error" in result)) onApply(result.members);
    else if (!error) onClose();
  }

  const W = 270;
  const left = Math.max(8, Math.min(x - W / 2, document.documentElement.clientWidth - W - 8));
  const below = y + 230 < window.innerHeight;
  const top = below ? y + 14 : Math.max(8, y - 14 - 210);

  return (
    <div
      className="fixed z-40 rounded-lg border border-steel-600 bg-steel-900 p-3 text-sm shadow-2xl"
      style={{ left, top, width: W }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="font-semibold text-steel-100">{title}</span>
        <span className="text-xs text-steel-400">{tr("sada {0} mm", measure(current))}</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          className="input py-1.5 text-right font-mono"
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          aria-label={tr("Nova mera u milimetrima")}
        />
        <span className="text-xs text-steel-400">{tr("mm")}</span>
      </div>
      {sides && (
        <>
          <div className="mt-2.5 text-xs text-steel-400">{tr("Na koju stranu raste:")}</div>
          <div className="mt-1 flex rounded-md border border-steel-700 p-0.5 text-xs">
            {sides.map((label, k) => (
              <button
                key={k}
                onClick={() => setSide(k as 0 | 1)}
                className={`flex-1 rounded px-2 py-1 ${side === k ? "bg-steel-700 text-steel-100" : "text-steel-400 hover:text-steel-200"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <p className={`mt-2 min-h-8 text-xs leading-snug ${error ? "text-red-300" : "text-steel-400"}`}>
        {error ?? (result && !("error" in result) ? result.note : tr("Upiši novu meru i pritisni Enter."))}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={onClose}>
          {tr("Odustani")}
        </button>
        <button className="btn btn-primary px-3 py-1.5 text-xs" disabled={!result || "error" in result} onClick={apply}>
          {tr("Primeni")}
        </button>
      </div>
    </div>
  );
}
