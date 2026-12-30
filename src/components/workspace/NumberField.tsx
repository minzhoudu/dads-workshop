"use client";

import { tr } from "@/lib/i18n";
import { useState } from "react";
import type { Currency } from "@/lib/currency";
import { inputLength, inputMoney, inputNumber, moneyUnit, parseLength, parseMoney, parseNumber } from "@/lib/format";
import { getPrefs, tx } from "@/lib/i18n";

/** What the database can hold; a bigger number would only be refused on saving. */
const BIGGEST = 999_999_999;

/**
 * Number input that only reports values inside [min, max], so half-typed input never reaches the
 * generators. With `late` it reports only once the number is finished (Enter or leaving the field),
 * for measures where the numbers passed on the way ("1", "12" towards "1200") would do damage;
 * Escape then takes the typing back.
 * Lengths come and go in mm; the field shows them and takes them in the unit the user has chosen.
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
  mixed = false,
  money,
  length = unit === "mm" || unit === "Ø",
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
  /** Several things with different values: the field starts empty and any number typed is reported. */
  mixed?: boolean;
  /** The value is a length in mm; needed only where `unit` does not say so. */
  length?: boolean;
  /** The value is an amount in dinars, shown and typed in this currency. */
  money?: Currency;
}) {
  const show = (v: number) => (money ? inputMoney(v, money) : length ? inputLength(v) : inputNumber(v));
  const rate = money?.rate;
  const shown = mixed ? "" : show(value);
  const [text, setText] = useState(shown);
  const [last, setLast] = useState({ value, mixed, rate });
  if (value !== last.value || mixed !== last.mixed || rate !== last.rate) {
    setLast({ value, mixed, rate });
    setText(shown);
  }

  const read = (t: string) => {
    const n = money ? parseMoney(t, money) : length ? parseLength(t) : parseNumber(t, dotDecimal);
    return n !== null && (min === undefined || n >= min) && n <= max ? n : null;
  };
  const valid = read(text) !== null || (mixed && text === "");

  function report(t: string) {
    const n = read(t);
    // In other units and currencies the field shows a rounded value; leaving it as it was must not change the value.
    if (n === null || ((n === value || t === shown) && !mixed)) return;
    setLast({ value: n, mixed: false, rate });
    onChange(n);
  }

  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={!valid || undefined}
        className={`input tabular-nums ${unit || money ? "pr-10" : ""} ${valid ? "" : "border-red-600 focus:border-red-500"}`}
        value={text}
        placeholder={mixed ? tr("različite") : undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (!late) report(e.target.value);
        }}
        onBlur={late ? (e) => report(e.target.value) : undefined}
        onKeyDown={
          late
            ? (e) => {
                if (e.key === "Enter") report(e.currentTarget.value);
                if (e.key === "Escape" && text !== shown) {
                  e.stopPropagation();
                  setText(shown);
                }
              }
            : undefined
        }
        title={!valid && min !== undefined ? (max < BIGGEST ? tr("Dozvoljeno {0} – {1}", show(min), show(max)) : tr("Najmanje {0}", show(min))) : undefined}
      />
      {(unit || money) && (
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-steel-500">
          {money ? moneyUnit(money) : unit === "mm" ? getPrefs().units : tx(unit!)}
        </span>
      )}
    </div>
  );
}
