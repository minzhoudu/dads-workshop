"use client";

import { useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { END_KINDS, fittingKind, isPlaceable, KIND_WORDS, type FittingKind } from "@/lib/fittings";
import { distance } from "@/lib/geometry";
import { number, plural } from "@/lib/format";
import { drillSides, endWord, rowPositions, sideFacing, SIDE_ORDER } from "@/lib/holes";
import type { CatalogItemLite, Fitting, MemberDraft } from "@/lib/types";

/** The face a fitting sits on, as said in the panel. */
const ON: Record<string, string> = {
  gore: "gornja strana",
  dole: "donja strana",
  levo: "leva strana",
  desno: "desna strana",
  spreda: "prednja strana",
  pozadi: "zadnja strana",
};

const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:opacity-40";

/** Where a new fitting of a kind goes by default: how many, how far from the ends, and on which side. */
const DEFAULTS: Partial<Record<FittingKind, { count: number; from: number; side?: string }>> = {
  hinge: { count: 2, from: 150 },
  wheel: { count: 2, from: 100, side: "dole" },
  carriage: { count: 2, from: 300, side: "dole" },
};

type End = "a" | "b" | "both";

/** "kraj A · gore" */
const endLabel = (m: MemberDraft, end: "a" | "b") => `kraj ${end.toUpperCase()} · ${endWord(m, end)}`;

/** The items that can be placed, hardware first, the rest by category and name. */
function placeable(catalog: CatalogItemLite[]): CatalogItemLite[] {
  const rank = (c: CatalogItemLite) => (c.category === "Okov" ? 0 : 1);
  return catalog.filter(isPlaceable).sort((p, q) => rank(p) - rank(q) || p.category.localeCompare(q.category) || p.name.localeCompare(q.name));
}

function ItemSelect({ items, value, onChange }: { items: CatalogItemLite[]; value: string; onChange: (code: string) => void }) {
  const cats = [...new Set(items.map((c) => c.category))];
  return (
    <select aria-label="Okov iz cenovnika" className="input max-w-[22rem]" value={value} onChange={(e) => onChange(e.target.value)}>
      {!items.some((c) => c.code === value) && <option value={value}>{value} (nema u cenovniku)</option>}
      {cats.map((cat) => (
        <optgroup key={cat} label={cat}>
          {items
            .filter((c) => c.category === cat)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} · {number(c.unitPrice)} din
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

interface Props {
  members: MemberDraft[];
  /** The pieces the panel is for: one, or several to fit alike. */
  indices: number[];
  catalog: CatalogItemLite[];
  editing: boolean;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  /** A fitting of the (single) piece to open for changing at once, by its index. */
  initialEdit?: number;
  /** The side offered first, "gore"…, or the end; the one picked in the 3D view. */
  initialSide?: string;
  initialEnd?: "a" | "b";
}

/**
 * Hardware on the selected piece: the list of it, and while editing a form that puts hinges, a lock,
 * wheels, feet or caps on every selected piece at once. Each one is counted into the materials.
 */
export function FittingsPanel({ members, indices, catalog, editing, onChange, initialEdit, initialSide, initialEnd }: Props) {
  const list = indices.map((i) => members[i]);
  const first = list[0];
  const single = indices.length === 1;
  const items = placeable(catalog);
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  const sides = SIDE_ORDER.filter((w) => list.some((m) => sideFacing(m, w)));
  const [code, setCode] = useState(items[0]?.code ?? "");
  const [word, setWord] = useState(initialSide ?? sides[0] ?? "gore");
  const [count, setCount] = useState(1);
  const [from, setFrom] = useState(100);
  const [step, setStep] = useState(300);
  const [even, setEven] = useState(true);
  const [off, setOff] = useState(0);
  const [end, setEnd] = useState<End>(initialEnd ?? "a");
  const [editK, setEditK] = useState<number | null>(initialEdit ?? null);

  if (!first) return null;
  const fittings = single ? (first.fittings ?? []) : [];
  const total = list.reduce((s, m) => s + (m.fittings?.length ?? 0), 0);
  const item = byCode.get(code);
  const kind = fittingKind(item ?? { code, name: "" });
  const atEnd = END_KINDS.includes(kind);
  const chosen = sides.includes(word) ? word : sides[0];

  function pick(next: string) {
    setCode(next);
    const c = byCode.get(next);
    const d = DEFAULTS[fittingKind(c ?? { code: next, name: "" })];
    setCount(d?.count ?? 1);
    setFrom(d?.from ?? 100);
    setEven(true);
    if (d?.side && sides.includes(d.side)) setWord(d.side);
  }

  function setFittings(next: (m: MemberDraft) => Fitting[] | null) {
    const set = new Set(indices);
    onChange(
      members.map((m, i) => {
        if (!set.has(i)) return m;
        const f = next(m);
        if (f === null) return m;
        const out: MemberDraft = { ...m, fittings: f };
        if (!f.length) delete out.fittings;
        return out;
      }),
    );
  }

  function add() {
    if (!code) return;
    setFittings((m) => {
      const len = distance(m.a, m.b);
      if (atEnd) {
        const ats = end === "both" ? [0, len] : [end === "a" ? 0 : len];
        return [...(m.fittings ?? []), ...ats.map((at): Fitting => ({ code, at: Math.round(at * 10) / 10, axis: "y", side: 1 }))];
      }
      const s = chosen ? sideFacing(m, chosen) : null;
      if (!s) return null;
      const at = rowPositions(len, count, from, step, even).filter((x) => x >= 0 && x <= len);
      return [...(m.fittings ?? []), ...at.map((x): Fitting => ({ code, at: x, axis: s.axis, side: s.side, ...(off && { off }) }))];
    });
  }

  /** Changes fitting `k` of the single piece; edits of one fitting merge into one undo step. */
  function changeFitting(k: number, patch: Partial<Fitting>) {
    const i = indices[0];
    const next = (first.fittings ?? []).map((x, j) => {
      if (j !== k) return x;
      const out: Fitting = { ...x, ...patch };
      if (!out.off) delete out.off;
      return out;
    });
    onChange(
      members.map((m, j) => (j === i ? { ...m, fittings: next } : m)),
      `fitting${i}-${k}`,
    );
  }

  const describe = (m: MemberDraft, x: Fitting) => {
    const c = byCode.get(x.code);
    const k = fittingKind(c ?? { code: x.code, name: "" });
    const len = distance(m.a, m.b);
    const side = drillSides(m).find((s) => s.axis === x.axis && s.side === x.side);
    const place = END_KINDS.includes(k)
      ? `na kraju ${x.at <= len / 2 ? `A · ${endWord(m, "a")}` : `B · ${endWord(m, "b")}`}`
      : [`${number(x.at)} mm od A`, side ? ON[side.word] : "", x.off ? `pomereno ${number(x.off)} mm` : ""].filter(Boolean).join(" · ");
    return { name: c?.name ?? `${x.code} (nema u cenovniku)`, place, missing: !c };
  };

  if (!editing && !total) return null;

  return (
    <div className="mt-4 border-t border-steel-700 pt-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className="text-xs font-bold uppercase tracking-wide text-spark-400">Okov</div>
        <div className="text-xs text-steel-400">
          {total
            ? `${total} ${plural(total, "komad", "komada", "komada")}${single ? "" : ` na ${indices.length} izabranih delova`}`
            : single
              ? "Na ovom delu nema okova."
              : "Na izabranim delovima nema okova."}
        </div>
        {editing && total > 0 && (
          <button className="text-xs text-red-300 underline-offset-2 hover:underline" onClick={() => setFittings(() => [])}>
            Skini sav okov{single ? "" : " sa izabranih"}
          </button>
        )}
      </div>

      {single && fittings.length > 0 && (
        <ul className="mb-3 space-y-1 text-sm">
          {fittings.map((x, k) => {
            const d = describe(first, x);
            return (
              <li key={k}>
                <div className="flex items-center gap-2">
                  <span className={editK === k ? "text-spark-300" : d.missing ? "text-red-300" : "text-steel-200"}>{d.name}</span>
                  <span className="font-mono text-xs text-steel-400">{d.place}</span>
                  {editing && (
                    <>
                      <button
                        className={`rounded px-1.5 hover:bg-steel-800 ${editK === k ? "text-spark-300" : "text-steel-400 hover:text-steel-100"}`}
                        title="Izmeni"
                        onClick={() => setEditK(editK === k ? null : k)}
                      >
                        ✎
                      </button>
                      <button
                        className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                        title="Skini ovaj okov"
                        onClick={() => {
                          setEditK(null);
                          setFittings((m) => (m.fittings ?? []).filter((_, j) => j !== k));
                        }}
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
                {editing && editK === k && (
                  <FittingEditor
                    m={first}
                    fitting={x}
                    items={items}
                    byCode={byCode}
                    onChange={(patch) => changeFitting(k, patch)}
                    onDone={() => setEditK(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div>
            <span className="label">Okov iz cenovnika</span>
            {items.length ? (
              <ItemSelect items={items} value={code} onChange={pick} />
            ) : (
              <p className="text-xs text-steel-400">U cenovniku nema okova (stavke na komad).</p>
            )}
          </div>
          {atEnd ? (
            <label className="block">
              <span className="label">Ide na</span>
              <select className="input" value={end} onChange={(e) => setEnd(e.target.value as End)} title={KIND_WORDS[kind]}>
                <option value="a">{single ? endLabel(first, "a") : "kraj A"}</option>
                <option value="b">{single ? endLabel(first, "b") : "kraj B"}</option>
                <option value="both">oba kraja</option>
              </select>
            </label>
          ) : (
            <>
              <label className="block">
                <span className="label">Na stranu</span>
                <select className="input" value={chosen ?? ""} onChange={(e) => setWord(e.target.value)} disabled={!sides.length}>
                  {sides.map((w) => (
                    <option key={w} value={w}>
                      {ON[w]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block w-20">
                <span className="label">Broj</span>
                <NumberField value={count} min={1} max={50} onChange={(v) => setCount(Math.round(v))} />
              </label>
              {(count > 1 || !even) && (
                <label className="block w-28">
                  <span className="label">{even ? "Od oba kraja" : "Prvi od kraja A"}</span>
                  <NumberField value={from} min={0} max={30000} unit="mm" onChange={setFrom} />
                </label>
              )}
              {!even && count > 1 && (
                <label className="block w-28">
                  <span className="label">Razmak</span>
                  <NumberField value={step} min={1} max={30000} unit="mm" onChange={setStep} />
                </label>
              )}
              <label
                className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                title="Raspoređeno ravnomerno, isto od oba kraja (jedan komad ide na sredinu)"
              >
                <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
                {count > 1 ? "Ravnomerno, jednako od oba kraja" : "Na sredinu"}
              </label>
              <label className="block w-28">
                <span className="label">Pomeraj od sredine</span>
                <NumberField value={off} min={-500} max={500} unit="mm" onChange={setOff} />
              </label>
            </>
          )}
          <button className={btn} disabled={!code || (!atEnd && !chosen)} onClick={add}>
            + Dodaj{atEnd ? (end === "both" ? " 2" : "") : count > 1 ? ` ${count}` : ""}
            {single ? "" : ` na svaki (${indices.length})`}
          </button>
        </div>
      )}
    </div>
  );
}

/** The fields of one fitting, changed in place: which item, where along the bar, on which side, shifted how far. */
function FittingEditor({
  m,
  fitting,
  items,
  byCode,
  onChange,
  onDone,
}: {
  m: MemberDraft;
  fitting: Fitting;
  items: CatalogItemLite[];
  byCode: Map<string, CatalogItemLite>;
  onChange: (patch: Partial<Fitting>) => void;
  onDone: () => void;
}) {
  const len = Math.round(distance(m.a, m.b) * 10) / 10;
  const sides = drillSides(m);
  const kind = fittingKind(byCode.get(fitting.code) ?? { code: fitting.code, name: "" });
  const atEnd = END_KINDS.includes(kind);
  return (
    <div className="mt-1.5 mb-2 flex flex-wrap items-end gap-x-3 gap-y-2 rounded-md border border-spark-500/40 bg-steel-950/60 p-2.5">
      <label className="block">
        <span className="label">Okov</span>
        <ItemSelect items={items} value={fitting.code} onChange={(code) => onChange({ code })} />
      </label>
      {atEnd ? (
        <label className="block">
          <span className="label">Na kraju</span>
          <select className="input" value={fitting.at <= len / 2 ? "a" : "b"} onChange={(e) => onChange({ at: e.target.value === "a" ? 0 : len })}>
            <option value="a">{endLabel(m, "a")}</option>
            <option value="b">{endLabel(m, "b")}</option>
          </select>
        </label>
      ) : (
        <>
          <label className="block w-28">
            <span className="label">Od kraja A</span>
            <NumberField value={fitting.at} min={0} max={len} unit="mm" onChange={(at) => onChange({ at })} />
          </label>
          <label className="block w-28">
            <span className="label">Od kraja B</span>
            <NumberField
              value={Math.round((len - fitting.at) * 10) / 10}
              min={0}
              max={len}
              unit="mm"
              onChange={(v) => onChange({ at: Math.round((len - v) * 10) / 10 })}
            />
          </label>
          <label className="block">
            <span className="label">Na stranu</span>
            <select
              className="input"
              value={`${fitting.axis}${fitting.side}`}
              onChange={(e) => {
                const s = sides.find((x) => `${x.axis}${x.side}` === e.target.value);
                if (s) onChange({ axis: s.axis, side: s.side });
              }}
            >
              {sides.map((s) => (
                <option key={`${s.axis}${s.side}`} value={`${s.axis}${s.side}`}>
                  {ON[s.word]}
                </option>
              ))}
            </select>
          </label>
          <label className="block w-28">
            <span className="label">Pomeraj od sredine</span>
            <NumberField value={fitting.off ?? 0} min={-500} max={500} unit="mm" onChange={(off) => onChange({ off })} />
          </label>
        </>
      )}
      <button className={btn} onClick={onDone}>
        ✓ Gotovo
      </button>
    </div>
  );
}
