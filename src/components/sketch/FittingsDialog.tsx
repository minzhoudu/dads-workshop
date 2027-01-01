"use client";

import { key, localName, tr } from "@/lib/i18n";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { END_KINDS, fittingAt, fittingKind, isPlaceable, KIND_WORDS, type FittingKind } from "@/lib/fittings";
import { distance } from "@/lib/geometry";
import { useCurrency } from "@/components/CurrencyContext";
import { money, plural, toUnit } from "@/lib/format";
import { drillSides, endWord, rowPositions, sideFacing, SIDE_ORDER } from "@/lib/holes";
import type { CatalogItemLite, Fitting, FittingTurn, MemberDraft, ProfileLite } from "@/lib/types";
import { BarPreview, type Spot } from "./BarPreview";

/** The face a fitting sits on, as said in the window. */
const ON: Record<string, string> = {
  get gore() {
    return tr("gornja strana");
  },
  get dole() {
    return tr("donja strana");
  },
  get levo() {
    return tr("leva strana");
  },
  get desno() {
    return tr("desna strana");
  },
  get spreda() {
    return tr("prednja strana");
  },
  get pozadi() {
    return tr("zadnja strana");
  },
};

const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:opacity-40";

/** Where a new fitting of a kind goes by default: how many, how far from the ends, and on which side. */
const DEFAULTS: Partial<Record<FittingKind, { count: number; from: number; side?: string }>> = {
  hinge: { count: 2, from: 150 },
  wheel: { count: 2, from: 100, side: "dole" },
  carriage: { count: 2, from: 300, side: "dole" },
};

type End = "a" | "b" | "both";

/** How far a piece is turned on its face (an end piece about the bar), in the window's words. */
function TurnSelect({ value, onChange, title }: { value: FittingTurn | undefined; onChange: (turn: FittingTurn | undefined) => void; title: string }) {
  return (
    <label className="block">
      <span className="label">{tr("Okrenut")}</span>
      <select className="input" title={title} value={value ?? 0} onChange={(e) => onChange((Number(e.target.value) || undefined) as FittingTurn | undefined)}>
        <option value={0}>{tr("kao obično")}</option>
        <option value={90}>{tr("za 90°")}</option>
        <option value={180}>{tr("za 180°")}</option>
        <option value={270}>{tr("za 270°")}</option>
      </select>
    </label>
  );
}

const TURN_TITLE = key("Okreće okov na strani na kojoj stoji (npr. rezu ili kvaku popreko umesto uzduž šipke)");
const END_TURN_TITLE = key("Okreće okov oko šipke, na kraju na kom stoji");

/** "kraj A · gore" */
const endLabel = (m: MemberDraft, end: "a" | "b") => tr("kraj {0} · {1}", end.toUpperCase(), endWord(m, end));

/** The items that can be placed, hardware first, the rest by category and name. */
function placeable(catalog: CatalogItemLite[]): CatalogItemLite[] {
  const rank = (c: CatalogItemLite) => (c.category === "Okov" ? 0 : 1);
  return catalog.filter(isPlaceable).sort((p, q) => rank(p) - rank(q) || p.category.localeCompare(q.category) || p.name.localeCompare(q.name));
}

function ItemSelect({ items, value, onChange }: { items: CatalogItemLite[]; value: string; onChange: (code: string) => void }) {
  const currency = useCurrency();
  const cats = [...new Set(items.map((c) => c.category))];
  return (
    <select aria-label={tr("Okov iz cenovnika")} className="input max-w-[22rem]" value={value} onChange={(e) => onChange(e.target.value)}>
      {!items.some((c) => c.code === value) && <option value={value}>{tr("{0} (nema u cenovniku)", value)}</option>}
      {cats.map((cat) => (
        <optgroup key={cat} label={localName(cat)}>
          {items
            .filter((c) => c.category === cat)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} · {money(c.unitPrice, currency)}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Hardware asked for from a menu: for these pieces, with one fitting open for changing, on a side or an end. */
export interface FittingsAsk {
  indices: number[];
  fitting?: number;
  side?: string;
  end?: "a" | "b";
}

interface Props {
  members: MemberDraft[];
  /** The pieces fitted: one, or several fitted alike. */
  indices: number[];
  catalog: CatalogItemLite[];
  /** The profiles, by code: the bar is drawn with its own section. */
  profiles: Map<string, ProfileLite>;
  onChange: (members: MemberDraft[]) => void;
  /** A fitting of the (single) piece to open for changing at once, by its index. */
  editFitting?: number;
  /** The side offered first, "gore"…, or the end: the one picked in the 3D view. */
  side?: string;
  end?: "a" | "b";
  onClose: () => void;
}

/**
 * "Okov…": the hardware of the selected pieces in a window, with the bar drawn. Hinges, a lock, wheels,
 * feet or caps show on the bar while their count and places are set; nothing reaches the drawing until
 * "Gotovo", which puts in everything at once (one Ctrl+Z takes it back). Each piece is counted into the materials.
 */
export function FittingsDialog({ members, indices, catalog, profiles, onChange, editFitting, side, end: firstEnd, onClose }: Props) {
  const [draft, setDraft] = useState(members);
  const list = indices.filter((i) => i < draft.length);
  const pieces = list.map((i) => draft[i]);
  const first = pieces[0];
  const single = list.length === 1;
  const items = placeable(catalog);
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  const sides = SIDE_ORDER.filter((w) => pieces.some((m) => sideFacing(m, w)));
  const [adding, setAdding] = useState(editFitting === undefined);
  const [code, setCode] = useState(() => {
    // An end picked in the 3D view: an item that goes on an end first.
    const ends = firstEnd ? items.find((c) => END_KINDS.includes(fittingKind(c))) : undefined;
    return (ends ?? items[0])?.code ?? "";
  });
  const [word, setWord] = useState(side ?? sides[0] ?? "gore");
  const [count, setCount] = useState(1);
  const [from, setFrom] = useState(100);
  const [step, setStep] = useState(300);
  const [even, setEven] = useState(true);
  const [off, setOff] = useState(0);
  const [turn, setTurn] = useState<FittingTurn | undefined>(undefined);
  const [end, setEnd] = useState<End>(firstEnd ?? "a");
  const [editK, setEditK] = useState<number | null>(editFitting ?? null);
  /** Opens one for changing (or closes it again); changing one is not adding new ones. */
  const pickOne = (k: number) => {
    setEditK(editK === k ? null : k);
    if (editK !== k) setAdding(false);
  };

  const item = byCode.get(code);
  const kind = fittingKind(item ?? { code, name: "" });
  const atEnd = END_KINDS.includes(kind);
  const chosen = sides.includes(word) ? word : sides[0];

  function pick(next: string) {
    setCode(next);
    const d = DEFAULTS[fittingKind(byCode.get(next) ?? { code: next, name: "" })];
    setCount(d?.count ?? 1);
    setFrom(d?.from ?? 100);
    setEven(true);
    if (d?.side && sides.includes(d.side)) setWord(d.side);
  }

  /** The pieces of hardware the row being set up puts on piece `m`. */
  function rowOn(m: MemberDraft): Fitting[] {
    const len = distance(m.a, m.b);
    if (atEnd)
      return (end === "both" ? [0, len] : [end === "a" ? 0 : len]).map((at): Fitting => ({
        code,
        at: Math.round(at * 10) / 10,
        axis: "y",
        side: 1,
        ...(turn && { turn }),
      }));
    const s = chosen ? sideFacing(m, chosen) : null;
    if (!s) return [];
    return rowPositions(len, count, from, step, even)
      .filter((x) => x >= 0 && x <= len)
      .map((x): Fitting => ({ code, at: x, axis: s.axis, side: s.side, ...(off && { off }), ...(turn && { turn }) }));
  }

  const canAdd = adding && !!code && (atEnd || !!chosen) && count >= 1;
  const withRow = (ms: MemberDraft[]) => {
    const set = new Set(list);
    return ms.map((m, i) => (set.has(i) ? withFittings(m, [...(m.fittings ?? []), ...rowOn(m)]) : m));
  };
  const added = canAdd ? pieces.reduce((s, m) => s + rowOn(m).length, 0) : 0;

  function keepRow() {
    if (!canAdd) return;
    setDraft(withRow(draft));
    setAdding(false);
  }

  function finish() {
    const next = canAdd ? withRow(draft) : draft;
    if (next !== members) onChange(next);
    onClose();
  }

  const setPieceFittings = (fn: (m: MemberDraft) => Fitting[]) => {
    const set = new Set(list);
    setDraft((ms) => ms.map((m, i) => (set.has(i) ? withFittings(m, fn(m)) : m)));
  };

  function changeFitting(k: number, patch: Partial<Fitting>) {
    setPieceFittings((m) =>
      (m.fittings ?? []).map((x, j) => {
        if (j !== k) return x;
        const out: Fitting = { ...x, ...patch };
        if (!out.off) delete out.off;
        if (!out.turn) delete out.turn;
        return out;
      }),
    );
  }

  const kindOf = (x: Fitting) => fittingKind(byCode.get(x.code) ?? { code: x.code, name: "" });
  const describe = (m: MemberDraft, x: Fitting) => {
    const c = byCode.get(x.code);
    const len = distance(m.a, m.b);
    const s = drillSides(m).find((y) => y.axis === x.axis && y.side === x.side);
    const place = END_KINDS.includes(kindOf(x))
      ? tr("na kraju {0}", x.at <= len / 2 ? `A · ${endWord(m, "a")}` : `B · ${endWord(m, "b")}`)
      : [tr("{0} mm od A", toUnit(x.at)), s ? ON[s.word] : "", x.off ? tr("pomereno {0} mm", toUnit(x.off)) : ""].filter(Boolean).join(" · ");
    const turned = x.turn ? ` ${tr("· okrenut {0}°", x.turn)}` : "";
    return { name: c?.name ?? tr("{0} (nema u cenovniku)", x.code), place: place + turned, missing: !c };
  };

  const name = single ? first?.label || tr("izabrani deo") : tr("{0} izabranih delova", list.length);
  const fittings = single ? (first?.fittings ?? []) : [];
  const total = pieces.reduce((s, m) => s + (m.fittings?.length ?? 0), 0);

  // The bar drawn: the one fitted, seen from the side the hardware goes on (or the side of the one being changed).
  const shown = single ? first : pieces.find((m) => chosen && sideFacing(m, chosen));
  const editing = editK !== null ? fittings[editK] : undefined;
  const fromSide = chosen && shown ? sideFacing(shown, chosen) : null;
  const view =
    editing && !END_KINDS.includes(kindOf(editing))
      ? { axis: editing.axis, side: editing.side }
      : fromSide
        ? { axis: fromSide.axis, side: fromSide.side }
        : shown
          ? drillSides(shown)[0]
          : undefined;
  const viewWord = shown && view ? drillSides(shown).find((x) => x.axis === view.axis && x.side === view.side)?.word : undefined;
  const profile = shown && profiles.get(shown.profileCode);
  const big = profile ? Math.max(profile.widthMm, profile.heightMm) : 40;
  const small = profile ? Math.min(profile.widthMm, profile.heightMm) : 40;
  const size = (view?.axis === "x" ? small : big) * 0.7;
  const len = shown ? distance(shown.a, shown.b) : 0;
  const onView = (x: Fitting) => END_KINDS.includes(kindOf(x)) || (!!view && x.axis === view.axis && x.side === view.side);
  const seen = shown ? (shown.fittings ?? []).map((x, k) => ({ x, k })).filter(({ x }) => onView(x)) : [];
  const elsewhere = (shown?.fittings?.length ?? 0) - seen.length;
  const spot = (x: Fitting) => ({
    at: fittingAt(x, len, kindOf(x)),
    off: END_KINDS.includes(kindOf(x)) ? 0 : x.off,
    d: size,
    shape: "box" as const,
    turn: END_KINDS.includes(kindOf(x)) ? undefined : (x.turn ?? 0),
  });
  const spots: Spot[] = [
    ...seen.map(({ x, k }): Spot => ({
      key: `o${k}`,
      ...spot(x),
      picked: single && k === editK,
      bad: !byCode.has(x.code),
      title: tr("{0} · {1} mm od A", byCode.get(x.code)?.name ?? x.code, toUnit(x.at)),
      onPick: single ? () => pickOne(k) : undefined,
    })),
    ...(shown && canAdd ? rowOn(shown) : []).map((x, k): Spot => ({ key: `n${k}`, ...spot(x), fresh: true })),
  ];

  return (
    <Modal label={tr("Okov")} className="max-w-3xl" onClose={onClose} onSubmit={finish}>
      <h2 className="card-title">{tr("Okov · {0}", name)}</h2>
      {!first ? (
        <p className="text-sm text-steel-400">{tr("Izabrani delovi više ne postoje.")}</p>
      ) : (
        <>
          {shown && view && (
            <BarPreview
              m={shown}
              profile={profile}
              axis={view.axis}
              spots={spots}
              legend={
                <>
                  <span className="text-spark-400">■</span> {tr("novi ·")} <span className="text-steel-200">□</span>{" "}
                  {tr("postojeći{0}", elsewhere > 0 && ` ${tr("· još {0} na drugim stranama", elsewhere)}`)}
                </>
              }
              caption={`${viewWord ? ON[viewWord][0].toUpperCase() + ON[viewWord].slice(1) : tr("Strana")}${single ? "" : ` ${tr("· prikazan {0}, isto ide na sve izabrane", shown.label || tr("prvi deo"))}`}`}
            />
          )}

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <div className="text-xs font-bold uppercase tracking-wide text-spark-400">{tr("Postojeći okov")}</div>
            <div className="text-xs text-steel-400">
              {total
                ? `${total} ${plural(total, "komad", "komada", "komada")}${single ? "" : ` ${tr("na {0} izabranih delova", list.length)}`}`
                : single
                  ? tr("Na ovom delu još nema okova.")
                  : tr("Na izabranim delovima još nema okova.")}
            </div>
            {total > 0 && (
              <button
                type="button"
                className="text-xs text-red-300 underline-offset-2 hover:underline"
                onClick={() => {
                  setEditK(null);
                  setPieceFittings(() => []);
                }}
              >
                {tr("Skini sav okov{0}", single ? "" : ` ${tr("sa izabranih")}`)}
              </button>
            )}
          </div>
          {single && fittings.length > 0 && (
            <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
              {fittings.map((x, k) => {
                const d = describe(first, x);
                return (
                  <li key={k}>
                    <div className="flex items-center gap-2">
                      <span className={editK === k ? "text-spark-300" : d.missing ? "text-red-300" : "text-steel-200"}>{d.name}</span>
                      <span className="font-mono text-xs text-steel-400">{d.place}</span>
                      <button
                        type="button"
                        className={`rounded px-1.5 hover:bg-steel-800 ${editK === k ? "text-spark-300" : "text-steel-400 hover:text-steel-100"}`}
                        title={tr("Izmeni")}
                        onClick={() => pickOne(k)}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                        title={tr("Skini ovaj okov")}
                        onClick={() => {
                          setEditK(null);
                          setPieceFittings((m) => (m.fittings ?? []).filter((_, j) => j !== k));
                        }}
                      >
                        ✕
                      </button>
                    </div>
                    {editK === k && (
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

          <div className="mt-4 border-t border-steel-700 pt-3">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-spark-400">
              <input
                type="checkbox"
                checked={adding}
                disabled={!items.length}
                onChange={(e) => {
                  setAdding(e.target.checked);
                  if (e.target.checked) setEditK(null);
                }}
              />
              {tr("Novi okov")}
            </label>
            {!items.length && <p className="mt-2 text-xs text-steel-400">{tr("U cenovniku nema okova (stavke na komad).")}</p>}
            {adding && items.length > 0 && (
              <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
                <div>
                  <span className="label">{tr("Okov iz cenovnika")}</span>
                  <ItemSelect items={items} value={code} onChange={pick} />
                </div>
                {atEnd ? (
                  <label className="block">
                    <span className="label">{tr("Ide na")}</span>
                    <select className="input" value={end} onChange={(e) => setEnd(e.target.value as End)} title={KIND_WORDS[kind]}>
                      <option value="a">{single ? endLabel(first, "a") : tr("kraj A")}</option>
                      <option value="b">{single ? endLabel(first, "b") : tr("kraj B")}</option>
                      <option value="both">{tr("oba kraja")}</option>
                    </select>
                  </label>
                ) : (
                  <>
                    <label className="block">
                      <span className="label">{tr("Na stranu")}</span>
                      <select className="input" value={chosen ?? ""} onChange={(e) => setWord(e.target.value)} disabled={!sides.length}>
                        {sides.map((w) => (
                          <option key={w} value={w}>
                            {ON[w]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block w-20">
                      <span className="label">{tr("Broj")}</span>
                      <NumberField value={count} min={1} max={50} onChange={(v) => setCount(Math.max(1, Math.round(v)))} />
                    </label>
                    {(count > 1 || !even) && (
                      <label className="block w-28">
                        <span className="label">{even ? tr("Od oba kraja") : tr("Prvi od kraja A")}</span>
                        <NumberField value={from} min={0} max={30000} unit="mm" onChange={setFrom} />
                      </label>
                    )}
                    {!even && count > 1 && (
                      <label className="block w-28">
                        <span className="label">{tr("Razmak")}</span>
                        <NumberField value={step} min={1} max={30000} unit="mm" onChange={setStep} />
                      </label>
                    )}
                    <label
                      className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                      title={tr("Raspoređeno ravnomerno, isto od oba kraja (jedan komad ide na sredinu)")}
                    >
                      <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
                      {count > 1 ? tr("Ravnomerno, jednako od oba kraja") : tr("Na sredinu")}
                    </label>
                    <label className="block w-28">
                      <span className="label">{tr("Pomeraj od sredine")}</span>
                      <NumberField value={off} min={-500} max={500} unit="mm" onChange={setOff} />
                    </label>
                  </>
                )}
                <TurnSelect value={turn} onChange={setTurn} title={tr(atEnd ? END_TURN_TITLE : TURN_TITLE)} />
              </div>
            )}
          </div>
        </>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {canAdd && (
          <button
            type="button"
            className="btn btn-ghost mr-auto"
            title={tr("Ovaj okov ostaje, pa se može podesiti još jedan (npr. drugi komad ili druga strana)")}
            onClick={keepRow}
          >
            {tr("+ Zadrži ovaj i dodaj još")}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary">
          {added ? tr("Gotovo · {0} {1}", added, plural(added, "novi komad", "nova komada", "novih komada")) : tr("Gotovo")}
        </button>
      </div>
    </Modal>
  );
}

/** Piece `m` with this hardware (none: no hardware at all). */
function withFittings(m: MemberDraft, fittings: Fitting[]): MemberDraft {
  const out: MemberDraft = { ...m, fittings };
  if (!fittings.length) delete out.fittings;
  return out;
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
        <span className="label">{tr("Okov")}</span>
        <ItemSelect items={items} value={fitting.code} onChange={(code) => onChange({ code })} />
      </label>
      {atEnd ? (
        <label className="block">
          <span className="label">{tr("Na kraju")}</span>
          <select className="input" value={fitting.at <= len / 2 ? "a" : "b"} onChange={(e) => onChange({ at: e.target.value === "a" ? 0 : len })}>
            <option value="a">{endLabel(m, "a")}</option>
            <option value="b">{endLabel(m, "b")}</option>
          </select>
        </label>
      ) : (
        <>
          <label className="block w-28">
            <span className="label">{tr("Od kraja A")}</span>
            <NumberField value={fitting.at} min={0} max={len} unit="mm" onChange={(at) => onChange({ at })} />
          </label>
          <label className="block w-28">
            <span className="label">{tr("Od kraja B")}</span>
            <NumberField
              value={Math.round((len - fitting.at) * 10) / 10}
              min={0}
              max={len}
              unit="mm"
              onChange={(v) => onChange({ at: Math.round((len - v) * 10) / 10 })}
            />
          </label>
          <label className="block">
            <span className="label">{tr("Na stranu")}</span>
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
            <span className="label">{tr("Pomeraj od sredine")}</span>
            <NumberField value={fitting.off ?? 0} min={-500} max={500} unit="mm" onChange={(off) => onChange({ off })} />
          </label>
        </>
      )}
      <TurnSelect value={fitting.turn} onChange={(turn) => onChange({ turn })} title={tr(atEnd ? END_TURN_TITLE : TURN_TITLE)} />
      <button type="button" className={btn} onClick={onDone}>
        {tr("✓ U redu")}
      </button>
    </div>
  );
}
