"use client";

import { useEffect, useRef, useState } from "react";
import { number, pieces } from "@/lib/format";
import { stretch } from "@/lib/sketch/stretch";
import type { MemberDraft, Vec3 } from "@/lib/types";

/** One way to stretch: which way the far side moves, and where the cut goes (see `stretch`). */
export interface StretchSide {
  label: string;
  dir: Vec3;
  at: number;
}

/** What typing `value` would do (with the side chosen, when there are sides): the new pieces and a sentence, or why not. */
export type ResizePlan = (members: MemberDraft[], value: number, side: 0 | 1) => { members: MemberDraft[]; note: string } | { error: string };

/**
 * Stretching for a typed size: the far side of the model moves and the pieces across the cut get
 * longer or shorter, so everything stays welded together.
 */
export function stretchPlan(current: number, sides: [StretchSide, StretchSide]): ResizePlan {
  return (members, value, side) => {
    const delta = value - current;
    const s = sides[side];
    const r = stretch(members, s.dir, s.at, delta);
    if ("error" in r) return r;
    const mm = number(Math.abs(Math.round(delta * 10) / 10), delta % 1 ? 1 : 0);
    return {
      members: r.members,
      note: `${delta > 0 ? "Produžava" : "Skraćuje"} se ${pieces(r.stretched)} za ${mm} mm, pomera se ${pieces(r.moved)}. Spojevi ostaju spojeni.`,
    };
  };
}

/**
 * A small box over the drawing for typing a new size for a dimension; `plan` says what that does,
 * e.g. stretch the model (`stretchPlan`) or move the selection.
 */
export function ResizePopup({
  x,
  y,
  area,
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
  /** Where it was opened, in px inside the drawing, and the drawing's size. */
  x: number;
  y: number;
  area: { w: number; h: number };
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
  const [text, setText] = useState(String(Math.round(current)));
  const [side, setSide] = useState<0 | 1>(initialSide);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  const value = Number(text.replace(",", ".").trim());
  const valid = text.trim() !== "" && Number.isFinite(value) && (allowZero ? value >= 0 : value > 0);
  const result = valid && Math.abs(value - current) >= 0.05 ? plan(members, value, side) : null;
  const error = !valid ? "Upiši meru u milimetrima." : result && "error" in result ? result.error : null;

  function apply() {
    if (result && !("error" in result)) onApply(result.members);
    else if (!error) onClose();
  }

  const W = 270;
  const left = Math.max(8, Math.min(x - W / 2, area.w - W - 8));
  const below = y + 230 < area.h;
  const top = below ? y + 14 : Math.max(8, y - 14 - 210);

  return (
    <div
      className="absolute z-10 rounded-lg border border-steel-600 bg-steel-900 p-3 text-sm shadow-2xl"
      style={{ left, top, width: W }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="font-semibold text-steel-100">{title}</span>
        <span className="text-xs text-steel-400">sada {number(Math.round(current * 10) / 10, current % 1 ? 1 : 0)} mm</span>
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
          aria-label="Nova mera u milimetrima"
        />
        <span className="text-xs text-steel-400">mm</span>
      </div>
      {sides && (
        <>
          <div className="mt-2.5 text-xs text-steel-400">Na koju stranu raste:</div>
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
        {error ??
          (result && !("error" in result) ? result.note : "Upiši novu meru i pritisni Enter.")}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={onClose}>
          Odustani
        </button>
        <button className="btn btn-primary px-3 py-1.5 text-xs" disabled={!result || "error" in result} onClick={apply}>
          Primeni
        </button>
      </div>
    </div>
  );
}
