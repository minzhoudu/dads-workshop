"use client";

import { localName, tr } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import type { Position } from "@/lib/cutlist";
import type { Currency } from "@/lib/currency";
import { money, moneyUnit, number, quantity } from "@/lib/format";
import type { CostSection, PriceBreakdown } from "@/lib/pricing";
import type { ItemDraft, LaborMode, SettingsLite, SteelPricing } from "@/lib/types";
import { InfoTip } from "@/components/InfoTip";
import { customerLines } from "@/components/print/sheets";
import { NumberField } from "./NumberField";

interface Props {
  price: PriceBreakdown;
  currency: Currency;
  laborHours: number;
  laborEstimate: number | null;
  onLaborHours: (v: number) => void;
  laborMode: LaborMode;
  onLaborMode: (v: LaborMode) => void;
  /** The fixed work amount; null follows the material cost. */
  laborFixed: number | null;
  onLaborFixed: (v: number | null) => void;
  laborRate: number | null;
  overheadPct: number | null;
  markupPct: number | null;
  defaults: SettingsLite;
  onLaborRate: (v: number | null) => void;
  onOverheadPct: (v: number | null) => void;
  onMarkupPct: (v: number | null) => void;
  extraFee: number;
  onExtraFee: (v: number) => void;
  steelPricing: SteelPricing;
  onSteelPricing: (v: SteelPricing) => void;
  quoteTitle: string;
  positions: Position[];
  items: ItemDraft[];
  onPrintQuote: () => void;
  /** Every amount with how it is worked out, under "Obračun po stavkama". */
  costing: { sections: CostSection[]; total: number };
  onPrintCosting: () => void;
}

export function PricePanel(props: Props) {
  const { price, currency: cur } = props;
  /** The material cost has fractions of a dinar, which nobody wants in the field; in euros the field rounds to cents itself. */
  const wholeDinars = (v: number) => (cur.code === "RSD" ? Math.round(v) : v);
  const [copied, setCopied] = useState(false);
  const rate = props.laborRate ?? props.defaults.laborRate;
  const overhead = props.overheadPct ?? props.defaults.overheadPct;
  const markup = props.markupPct ?? props.defaults.markupPct;

  /** Short offer for a message to the customer: like the printed quote, without overhead and markup. */
  async function copyQuote() {
    const c = customerLines({ price, extraFee: props.extraFee, overheadPct: overhead, markupPct: markup });
    const lines = [
      tr("PONUDA – {0}", props.quoteTitle),
      new Date().toLocaleDateString("sr-Latn-RS"),
      "",
      tr("Čelični profili ({0} kg)", number(price.steelWeightKg, 1)),
      ...props.items.map((i) => `${i.name}: ${quantity(i.quantity)} ${localName(i.unit)}`),
      "",
      tr("Materijal i oprema: {0}", money(c.material, cur)),
      tr("Izrada: {0}", money(c.work, cur)),
      ...(c.delivery ? [tr("Dostava i montaža: {0}", money(c.delivery, cur))] : []),
      "",
      tr("UKUPNO: {0}", money(c.total, cur)),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">{tr("Cena")}</h2>

      <div className="mb-4 rounded-lg bg-steel-850 p-4 text-center">
        <div className="text-xs uppercase tracking-widest text-steel-400">{tr("Ukupno za kupca")}</div>
        <div className="mt-1 text-3xl font-bold text-spark-400 tabular-nums">{money(price.total, cur)}</div>
      </div>

      <div className="mb-3">
        <label className="label">{tr("Naplata rada")}</label>
        <Toggle
          value={props.laborMode}
          onChange={props.onLaborMode}
          options={[
            ["hours", tr("Po satu rada")],
            ["fixed", tr("Fiksno")],
          ]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {props.laborMode === "hours" ? (
          <>
            <div>
              <label className="label">{tr("Sati rada")}</label>
              <NumberField value={props.laborHours} min={0} max={2000} unit="h" onChange={props.onLaborHours} />
              {props.laborEstimate !== null && props.laborEstimate !== props.laborHours && (
                <button className="mt-1 text-[11px] text-spark-300 underline" onClick={() => props.onLaborHours(props.laborEstimate!)}>
                  {tr("Procena: {0} h", number(props.laborEstimate, 1))}
                </button>
              )}
            </div>
            <Override label={tr("Cena sata")} money={cur} value={rate} isDefault={props.laborRate === null} onChange={props.onLaborRate} />
          </>
        ) : (
          <div className="col-span-2">
            <label className="label">{tr("Cena rada (fiksno)")}</label>
            <NumberField value={wholeDinars(props.laborFixed ?? price.materials)} min={0} money={cur} onChange={props.onLaborFixed} />
            {props.laborFixed === null ? (
              <p className="mt-1 text-[11px] text-steel-500">{tr("Prati cenu materijala ({0}).", money(price.materials, cur))}</p>
            ) : (
              <button className="mt-1 text-[11px] text-steel-400 underline" onClick={() => props.onLaborFixed(null)}>
                {tr("vrati na cenu materijala ({0})", money(price.materials, cur))}
              </button>
            )}
          </div>
        )}
        <Override
          label={tr("Režija")}
          unit="%"
          value={overhead}
          isDefault={props.overheadPct === null}
          onChange={props.onOverheadPct}
          hint={
            <>
              <b className="text-steel-100">{tr("Opšti troškovi radionice")}</b>{" "}
              {tr("koji se ne vide ni u jednom projektu posebno: struja, gas, žica i elektrode, rezne i brusne ploče, habanje alata, kirija. Računa se od")}{" "}
              <b className="text-steel-100">{tr("materijala + rada")}</b>
              {tr(": 10 % znači još 10 {0} na svakih 100 {0}. Režija vraća ono što radionica već troši – to nije zarada.", moneyUnit(cur))}
            </>
          }
        />
        <Override
          label={tr("Marža")}
          unit="%"
          value={markup}
          isDefault={props.markupPct === null}
          onChange={props.onMarkupPct}
          hintAlign="right"
          hint={
            <>
              <b className="text-steel-100">{tr("Zarada povrh svih troškova")}</b>{" "}
              {tr("i rezerva ako posao potraje duže ili nešto mora da se prepravi. Računa se na kraju, od")}{" "}
              <b className="text-steel-100">{tr("materijala + rada + režije + dostave")}</b>
              {tr(": 20 % znači još 20 {0} na svakih 100 {0} troška. Za stalnog kupca može da se spusti samo u ovom projektu.", moneyUnit(cur))}
            </>
          }
        />
        <label className="block col-span-2">
          <span className="label">{tr("Dostava / montaža (fiksno)")}</span>
          <NumberField value={props.extraFee} min={0} money={cur} onChange={props.onExtraFee} />
        </label>
      </div>

      <div className="mt-4">
        <label className="label">{tr("Cena čelika")}</label>
        <Toggle
          value={props.steelPricing}
          onChange={props.onSteelPricing}
          options={[
            ["bars", tr("Cele šipke (kupovina)")],
            ["net", tr("Samo utrošeno")],
          ]}
        />
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        <Row label={tr("Čelik ({0} kg)", number(price.steelWeightKg, 1))} value={money(price.steel, cur)} />
        <Row label={tr("Oprema i ostalo")} value={money(price.itemsTotal, cur)} />
        <Row label={props.laborMode === "fixed" ? tr("Rad (fiksno)") : tr("Rad ({0} h)", number(props.laborHours, 1))} value={money(price.labor, cur)} />
        <Row label={tr("Režija ({0}%)", number(overhead, 1))} value={money(price.overhead, cur)} />
        {props.extraFee > 0 && <Row label={tr("Dostava / montaža")} value={money(props.extraFee, cur)} />}
        <Row label={tr("Marža ({0}%)", number(markup, 1))} value={money(price.markup, cur)} />
        <div className="flex justify-between border-t border-spark-500/60 pt-2 text-base font-semibold text-spark-300">
          <dt>{tr("Ukupno")}</dt>
          <dd className="tabular-nums">{money(price.total, cur)}</dd>
        </div>
        <p className="pt-1 text-[11px] text-steel-500">
          {tr("Trošak bez marže: {0} · vaša zarada (rad + marža): {1}", money(price.subtotal, cur), money(price.markup + price.labor, cur))}
        </p>
      </dl>

      <details className="group mt-4 rounded-md bg-steel-850 px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-steel-200 select-none">
          {tr("Obračun po stavkama")} <span className="font-normal text-steel-500">{tr("· za vas, ne za kupca")}</span>
        </summary>
        <div className="mt-2 space-y-3">
          {props.costing.sections.map((sec) => (
            <div key={sec.title}>
              <div className="flex justify-between border-b border-steel-700 pb-0.5 text-[11px] font-semibold tracking-wide text-steel-400 uppercase">
                <span>{sec.title}</span>
                {sec.rows.length > 1 && <span className="tabular-nums">{money(sec.total, cur)}</span>}
              </div>
              <ul className="divide-y divide-steel-800">
                {sec.rows.map((r, i) => (
                  <li key={i} className="py-1.5">
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="text-steel-200">{r.label}</span>
                      <span className="shrink-0 tabular-nums text-steel-100">{money(r.amount, cur)}</span>
                    </div>
                    <div className="text-[11px] text-steel-500">{r.detail}</div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="flex justify-between border-t border-spark-500/60 pt-1.5 text-sm font-semibold text-spark-300">
            <span>{tr("Ukupno")}</span>
            <span className="tabular-nums">{money(props.costing.total, cur)}</span>
          </div>
          <button className="btn btn-ghost w-full" onClick={props.onPrintCosting}>
            {tr("🖨 Obračun (PDF)")}
          </button>
        </div>
      </details>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn btn-primary" onClick={props.onPrintQuote}>
          {tr("🖨 Ponuda (PDF)")}
        </button>
        <button className="btn btn-ghost" onClick={copyQuote} title={tr("Kratka ponuda za poruku kupcu, bez režije i marže")}>
          {copied ? tr("Kopirano ✓") : tr("Kopiraj kao tekst")}
        </button>
      </div>
    </section>
  );
}

/** Two or more choices side by side, one of them on. */
function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex rounded-md border border-steel-700 p-0.5 text-xs" role="group">
      {options.map(([key, label]) => (
        <button
          key={key}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`flex-1 rounded px-2 py-1 ${value === key ? "bg-steel-700 text-steel-100" : "text-steel-400"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-steel-300">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Override({
  label,
  unit,
  money: currency,
  value,
  isDefault,
  onChange,
  hint,
  hintAlign,
}: {
  label: string;
  unit?: string;
  /** The value is an amount, in this currency. */
  money?: Currency;
  value: number;
  isDefault: boolean;
  onChange: (v: number | null) => void;
  /** Explanation behind a "?" next to the label. */
  hint?: ReactNode;
  hintAlign?: "left" | "right";
}) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5">
        <label className="label !mb-0">{label}</label>
        {hint && (
          <InfoTip align={hintAlign} label={tr("Šta je {0}?", label.toLowerCase())}>
            {hint}
          </InfoTip>
        )}
      </div>
      <NumberField value={value} min={0} unit={unit} money={currency} onChange={onChange} />
      {!isDefault && (
        <button className="mt-1 text-[11px] text-steel-400 underline" onClick={() => onChange(null)}>
          {tr("vrati podrazumevano")}
        </button>
      )}
    </div>
  );
}
