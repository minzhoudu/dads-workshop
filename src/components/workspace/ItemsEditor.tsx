"use client";

import { useState } from "react";
import { money, number } from "@/lib/format";
import type { CatalogItemLite, ItemDraft } from "@/lib/types";
import { NumberField } from "./NumberField";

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
  currency: string;
}) {
  const [pick, setPick] = useState("");
  const update = (i: number, patch: Partial<ItemDraft>) => onChange(manual.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const total = [...generated, ...manual].reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  function add(code: string) {
    if (code === "__custom") {
      onChange([...manual, { catalogCode: null, name: "Nova stavka", quantity: 1, unit: "kom", unitPrice: 0, generated: false }]);
    } else {
      const c = catalog.find((x) => x.code === code);
      if (c) onChange([...manual, { catalogCode: c.code, name: c.name, quantity: 1, unit: c.unit, unitPrice: c.unitPrice, generated: false }]);
    }
    setPick("");
  }

  const categories = [...new Set(catalog.map((c) => c.category))];

  return (
    <section className="card">
      <h2 className="card-title">
        Oprema i ostali materijal
        <span className="font-normal normal-case tracking-normal text-steel-400">· {money(total, currency)}</span>
      </h2>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Stavka</th>
              <th className="w-28 text-right">Količina</th>
              <th className="w-16">Jed.</th>
              <th className="w-32 text-right">Cena</th>
              <th className="w-28 text-right">Ukupno</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {generated.map((it, i) => (
              <tr key={`g${i}`}>
                <td>
                  {it.name}
                  <span className="ml-2 rounded bg-steel-800 px-1.5 py-0.5 text-[10px] text-steel-400" title="Automatski izračunato iz mera projekta">
                    auto
                  </span>
                </td>
                <td className="text-right tabular-nums">{number(it.quantity)}</td>
                <td className="text-steel-400">{it.unit}</td>
                <td className="text-right tabular-nums text-steel-300">{money(it.unitPrice, currency)}</td>
                <td className="text-right tabular-nums">{money(it.quantity * it.unitPrice, currency)}</td>
                <td />
              </tr>
            ))}
            {manual.map((it, i) => (
              <tr key={`m${i}`}>
                <td>
                  <input className="input" value={it.name} onChange={(e) => update(i, { name: e.target.value })} />
                </td>
                <td>
                  <NumberField value={it.quantity} min={0} onChange={(v) => update(i, { quantity: v })} className="text-right" />
                </td>
                <td>
                  <input className="input" value={it.unit} onChange={(e) => update(i, { unit: e.target.value })} />
                </td>
                <td>
                  <NumberField value={it.unitPrice} min={0} onChange={(v) => update(i, { unitPrice: v })} />
                </td>
                <td className="text-right tabular-nums">{money(it.quantity * it.unitPrice, currency)}</td>
                <td>
                  <button
                    className="text-steel-500 hover:text-red-400"
                    title="Ukloni"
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
        <select className="input max-w-md" value={pick} onChange={(e) => e.target.value && add(e.target.value)}>
          <option value="">+ Dodaj stavku…</option>
          <option value="__custom">Prazna stavka (ručni unos)</option>
          {categories.map((cat) => (
            <optgroup key={cat} label={cat}>
              {catalog
                .filter((c) => c.category === cat)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} – {money(c.unitPrice, currency)}/{c.unit}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
    </section>
  );
}
