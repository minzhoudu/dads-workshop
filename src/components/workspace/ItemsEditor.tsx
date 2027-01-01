"use client";

import { localName, tr } from "@/lib/i18n";
import { useState } from "react";
import { showMessage } from "@/components/ui/dialogs";
import { fittingSuffix } from "@/lib/fittings";
import type { Currency } from "@/lib/currency";
import { money, quantity } from "@/lib/format";
import { MAX_ITEM_NAME, MAX_ITEMS, MAX_UNIT } from "@/lib/limits";
import type { CatalogItemLite, ItemDraft } from "@/lib/types";
import { NumberField } from "./NumberField";
import { stacked } from "@/components/stackedTable";

export function ItemsEditor({
  generated,
  manual,
  catalog,
  onChange,
  currency,
}: {
  generated: ItemDraft[];
  manual: ItemDraft[];
  catalog: CatalogItemLite[];
  onChange: (items: ItemDraft[]) => void;
  currency: Currency;
}) {
  const [pick, setPick] = useState("");
  const update = (i: number, patch: Partial<ItemDraft>) => onChange(manual.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  // Hardware drawn on the bars is counted by itself: the same item added by hand is likely counted twice.
  const drawn = new Set(generated.filter((g) => g.name.endsWith(fittingSuffix())).map((g) => g.catalogCode));
  const total = [...generated, ...manual].reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  function add(code: string) {
    if (manual.length >= MAX_ITEMS) {
      void showMessage({ title: tr("Nema mesta za još stavki"), message: tr("Projekat može imati najviše {0} ručno dodatih stavki.", MAX_ITEMS) });
      return;
    }
    if (code === "__custom") {
      onChange([...manual, { catalogCode: null, name: tr("Nova stavka"), quantity: 1, unit: localName("kom"), unitPrice: 0, generated: false }]);
    } else {
      const c = catalog.find((x) => x.code === code);
      if (c) onChange([...manual, { catalogCode: c.code, name: c.name, quantity: 1, unit: localName(c.unit), unitPrice: c.unitPrice, generated: false }]);
    }
    setPick("");
  }

  const categories = [...new Set(catalog.map((c) => c.category))];

  return (
    <section className="card">
      <h2 className="card-title">
        {tr("Oprema i ostali materijal")}
        <span className="font-normal normal-case tracking-normal text-steel-400">· {money(total, currency)}</span>
      </h2>
      <div className="md:overflow-x-auto">
        <table className={`table-base ${stacked.table}`}>
          <thead className="max-md:hidden">
            <tr>
              <th>{tr("Stavka")}</th>
              <th className="w-28 text-right">{tr("Količina")}</th>
              <th className="w-16">{tr("Jed.")}</th>
              <th className="w-32 text-right">{tr("Cena")}</th>
              <th className="w-28 text-right">{tr("Ukupno")}</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {generated.map((it, i) => (
              <tr key={`g${i}`} className={`${stacked.row} max-md:grid-cols-3`}>
                <td className={stacked.title}>
                  {it.name}
                  <span className="ml-2 rounded bg-steel-800 px-1.5 py-0.5 text-[10px] text-steel-400" title={tr("Automatski izračunato iz mera projekta")}>
                    {tr("auto")}
                  </span>
                </td>
                <td data-label={tr("Količina")} className={`text-right tabular-nums max-md:text-left ${stacked.cell}`}>
                  {quantity(it.quantity)}
                  <span className="text-steel-400 md:hidden"> {localName(it.unit)}</span>
                </td>
                <td className="text-steel-400 max-md:hidden">{localName(it.unit)}</td>
                <td data-label={tr("Cena")} className={`text-right text-steel-300 tabular-nums max-md:text-left ${stacked.cell}`}>
                  {money(it.unitPrice, currency)}
                </td>
                <td data-label={tr("Ukupno")} className={`text-right tabular-nums max-md:text-left ${stacked.cell}`}>
                  {money(it.quantity * it.unitPrice, currency)}
                </td>
                <td className="max-md:hidden" />
              </tr>
            ))}
            {manual.map((it, i) => (
              <tr key={`m${i}`} className={`${stacked.row} max-md:grid-cols-[3.5rem_3.5rem_1fr_auto]`}>
                <td className={stacked.title}>
                  <input
                    className="input"
                    aria-label={tr("Naziv stavke")}
                    maxLength={MAX_ITEM_NAME}
                    value={it.name}
                    onChange={(e) => update(i, { name: e.target.value })}
                  />
                  {it.catalogCode && drawn.has(it.catalogCode) && (
                    <div className="mt-1 text-xs text-amber-300">
                      {tr("Isti okov je postavljen i na šipku i već se računa gore. Obriši ovu stavku ako je to isti komad.")}
                    </div>
                  )}
                </td>
                <td data-label={tr("Količina")} className={stacked.cell}>
                  <NumberField
                    value={it.quantity}
                    min={0}
                    dotDecimal
                    label={tr("Količina")}
                    onChange={(v) => update(i, { quantity: v })}
                    className="text-right"
                  />
                </td>
                <td data-label={tr("Jed.")} className={stacked.cell}>
                  <input
                    className="input"
                    aria-label={tr("Jedinica")}
                    maxLength={MAX_UNIT}
                    value={it.unit}
                    onChange={(e) => update(i, { unit: e.target.value })}
                  />
                </td>
                <td data-label={tr("Cena")} className={stacked.cell}>
                  <NumberField value={it.unitPrice} min={0} money={currency} label={tr("Cena")} onChange={(v) => update(i, { unitPrice: v })} />
                </td>
                <td data-label={tr("Ukupno")} className={`text-right tabular-nums max-md:self-end max-md:py-1.5 max-md:text-left ${stacked.cell}`}>
                  {money(it.quantity * it.unitPrice, currency)}
                </td>
                <td className={stacked.corner}>
                  <button
                    className="text-steel-500 hover:text-red-400"
                    title={tr("Ukloni")}
                    aria-label={tr("Ukloni: {0}", it.name)}
                    onClick={() => onChange(manual.filter((_, j) => j !== i))}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex gap-2">
        <select className="input max-w-md" aria-label={tr("Dodaj stavku")} value={pick} onChange={(e) => e.target.value && add(e.target.value)}>
          <option value="">{tr("+ Dodaj stavku…")}</option>
          <option value="__custom">{tr("Prazna stavka (ručni unos)")}</option>
          {categories.map((cat) => (
            <optgroup key={cat} label={localName(cat)}>
              {catalog
                .filter((c) => c.category === cat)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} – {money(c.unitPrice, currency)}/{localName(c.unit)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
    </section>
  );
}
