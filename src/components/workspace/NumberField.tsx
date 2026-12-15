"use client";

import { useState } from "react";
import { inputNumber, parseNumber } from "@/lib/format";

/** What the database can hold; a bigger number would only be refused on saving. */
const BIGGEST = 999_999_999;

/**
 * Number input that only reports values inside [min, max], so half-typed input never reaches the
 * generators. With `late` it reports only once the number is finished (Enter or leaving the field),
 * for measures where the numbers passed on the way ("1", "12" towards "1200") would do damage;
 * Escape then takes the typing back.
 */
export function NumberField({
  value,
  min,
  max = BIGGEST,
  unit,
  onChange,
  late = false,
  dotDecimal = false,
  label,
  className = "",
}: {
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (value: number) => void;
  late?: boolean;
  /** "1.250" is one and a quarter here, not a thousand two hundred and fifty (quantities). */
  dotDecimal?: boolean;
  /** Read out for the field where no visible label is tied to it. */
  label?: string;
  className?: string;
}) {
  const [text, setText] = useState(inputNumber(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(inputNumber(value));
  }

  const read = (t: string) => {
    const n = parseNumber(t, dotDecimal);
    return n !== null && (min === undefined || n >= min) && n <= max ? n : null;
  };
  const valid = read(text) !== null;

  function report(t: string) {
    const n = read(t);
    if (n === null || n === value) return;
    setLastValue(n);
    onChange(n);
  }

  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={!valid || undefined}
        className={`input tabular-nums ${unit ? "pr-10" : ""} ${valid ? "" : "border-red-600 focus:border-red-500"}`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (!late) report(e.target.value);
        }}
        onBlur={late ? (e) => report(e.target.value) : undefined}
        onKeyDown={
          late
            ? (e) => {
                if (e.key === "Enter") report(e.currentTarget.value);
                if (e.key === "Escape" && text !== inputNumber(value)) {
                  e.stopPropagation();
                  setText(inputNumber(value));
                }
              }
            : undefined
        }
        title={!valid && min !== undefined ? (max < BIGGEST ? `Dozvoljeno ${inputNumber(min)} – ${inputNumber(max)}` : `Najmanje ${inputNumber(min)}`) : undefined}
      />
      {unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-steel-500">{unit}</span>}
    </div>
  );
}
