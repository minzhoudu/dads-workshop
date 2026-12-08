"use client";

import { useState } from "react";

/** Number input that only reports values inside [min, max], so half-typed input never reaches the generators. */
export function NumberField({
  value,
  min,
  max,
  unit,
  onChange,
  className = "",
}: {
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (value: number) => void;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(String(value));
  }

  const parsed = Number(text.replace(",", "."));
  const valid = text.trim() !== "" && Number.isFinite(parsed) && (min === undefined || parsed >= min) && (max === undefined || parsed <= max);

  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        className={`input tabular-nums ${unit ? "pr-10" : ""} ${valid ? "" : "border-red-600 focus:border-red-500"}`}
        value={text}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = Number(t.replace(",", "."));
          if (t.trim() !== "" && Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) {
            setLastValue(n);
            onChange(n);
          }
        }}
        title={!valid && min !== undefined && max !== undefined ? `Dozvoljeno ${min} – ${max}` : undefined}
      />
      {unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-steel-500">{unit}</span>}
    </div>
  );
}
