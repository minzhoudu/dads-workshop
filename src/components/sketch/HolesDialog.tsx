"use client";

import { tr } from "@/lib/i18n";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { distance } from "@/lib/geometry";
import { plural, toUnit } from "@/lib/format";
import { DEFAULT_HOLE_D, drillSides, holeSpans, rowPositions, sideFacing, SIDE_ORDER, wallsOnLine } from "@/lib/holes";
import type { Hole, MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { drill } from "@/lib/viewer3d/drill";
import { BarPreview, type Spot } from "./BarPreview";

/** The side a hole is drilled from, as said in the window: "odozgo" for a hole drilled from above. */
const FROM: Record<string, string> = {
  get gore() {
    return tr("odozgo");
  },
  get dole() {
    return tr("odozdo");
  },
  get levo() {
    return tr("s leva");
  },
  get desno() {
    return tr("s desna");
  },
  get spreda() {
    return tr("spreda");
  },
  get pozadi() {
    return tr("pozadi");
  },
};

const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:opacity-40";

/** Holes asked for from a menu: for these pieces, with one hole open for changing, from a side. */
export interface HolesAsk {
  indices: number[];
  hole?: number;
  side?: string;
}

interface Props {
  members: MemberDraft[];
  /** The pieces drilled: one, or several drilled alike. */
  indices: number[];
  byCode: Map<string, ProfileLite>;
  onChange: (members: MemberDraft[]) => void;
  /** The plates, and how to change them along with the pieces: lets holes go on through what lies behind a piece. */
  beyond?: { panels: PanelDraft[]; apply: (members: MemberDraft[], panels: PanelDraft[]) => void };
  /** A hole of the (single) piece to open for changing at once, by its index. */
  editHole?: number;
  /** The side offered first, "gore"…: the one picked in the 3D view. */
  side?: string;
  onClose: () => void;
}

/**
 * "Rupe…": the holes of the selected pieces in a window, with the bar drawn as it is drilled. A row of
 * new holes shows on the bar while its count and places are set; nothing reaches the drawing until
 * "Gotovo", which puts in everything at once (one Ctrl+Z takes it back). "Otkaži" leaves the drawing as it was.
 */
export function HolesDialog({ members, indices, byCode, onChange, beyond, editHole, side, onClose }: Props) {
  const [draft, setDraft] = useState(members);
  const [plates, setPlates] = useState(beyond?.panels);
  const list = indices.filter((i) => i < draft.length);
  const pieces = list.map((i) => draft[i]);
  const first = pieces[0];
  const single = list.length === 1;
  const sides = SIDE_ORDER.filter((w) => pieces.some((m) => sideFacing(m, w)));
  const [word, setWord] = useState(side ?? sides[0] ?? "gore");
  const [adding, setAdding] = useState(editHole === undefined);
  const [further, setFurther] = useState(false);
  const [d, setD] = useState(DEFAULT_HOLE_D);
  const [count, setCount] = useState(2);
  const [from, setFrom] = useState(50);
  const [step, setStep] = useState(100);
  const [even, setEven] = useState(true);
  const [through, setThrough] = useState(true);
  const [off, setOff] = useState(0);
  const [editK, setEditK] = useState<number | null>(editHole ?? null);
  /** Opens one for changing (or closes it again); changing one is not adding new ones. */
  const pickOne = (k: number) => {
    setEditK(editK === k ? null : k);
    if (editK !== k) setAdding(false);
  };

  const chosen = sides.includes(word) ? word : sides[0];
  const sample = pieces.map((m) => ({ m, s: chosen ? sideFacing(m, chosen) : null })).find((x) => x.s);
  const sampleProfile = sample ? byCode.get(sample.m.profileCode) : undefined;
  const twoWalls = !!sample?.s && !!sampleProfile && wallsOnLine(sampleProfile, { at: 0, d, axis: sample.s.axis, side: sample.s.side, off }) > 1;
  const misses = !!sample?.s && !!sampleProfile && holeSpans(sampleProfile, { at: 0, d, axis: sample.s.axis, side: sample.s.side, off }).length === 0;

  /** The holes the row being set up puts in piece `m`. */
  function rowOn(m: MemberDraft): Hole[] {
    const s = chosen ? sideFacing(m, chosen) : null;
    if (!s) return [];
    const len = distance(m.a, m.b);
    return rowPositions(len, count, from, step, even)
      .filter((x) => x >= 0 && x <= len)
      .map((x): Hole => ({ at: x, d, axis: s.axis, side: s.side, ...(off && { off }), ...((further || (through && twoWalls)) && { through: true }) }));
  }

  /** The drawing with the row put in, through what lies behind the pieces when asked. */
  function withRow(ms: MemberDraft[], ps: PanelDraft[] | undefined): { members: MemberDraft[]; panels: PanelDraft[] | undefined } {
    if (further && ps) {
      // One hole after another, each on through whatever lies against the piece there.
      let drawing = { members: ms, panels: ps };
      for (const i of list) {
        for (const h of rowOn(ms[i])) {
          const r = drill(drawing, byCode, { kind: "bar", index: i, at: h.at, axis: h.axis, side: h.side, off: h.off ?? 0 }, d, "all");
          if (!("error" in r)) drawing = { members: r.members, panels: r.panels };
        }
      }
      return drawing;
    }
    const set = new Set(list);
    return { members: ms.map((m, i) => (set.has(i) ? withHoles(m, [...(m.holes ?? []), ...rowOn(m)]) : m)), panels: ps };
  }

  const canAdd = adding && !!chosen && !misses && count >= 1;
  const perPiece = canAdd && sample ? rowOn(sample.m).length : 0;
  const drilledPieces = pieces.filter((m) => chosen && sideFacing(m, chosen)).length;
  const added = perPiece * (single ? 1 : drilledPieces);

  function keepRow() {
    if (!canAdd) return;
    const next = withRow(draft, plates);
    setDraft(next.members);
    setPlates(next.panels);
    setAdding(false);
  }

  function finish() {
    const next = canAdd ? withRow(draft, plates) : { members: draft, panels: plates };
    if (beyond && next.panels && next.panels !== beyond.panels) beyond.apply(next.members, next.panels);
    else if (next.members !== members) onChange(next.members);
    onClose();
  }

  const setPieceHoles = (fn: (m: MemberDraft) => Hole[]) => {
    const set = new Set(list);
    setDraft((ms) => ms.map((m, i) => (set.has(i) ? withHoles(m, fn(m)) : m)));
  };

  function changeHole(k: number, patch: Partial<Hole>) {
    setPieceHoles((m) =>
      (m.holes ?? []).map((h, j) => {
        if (j !== k) return h;
        const out: Hole = { ...h, ...patch };
        if (!out.off) delete out.off;
        if (!out.through) delete out.through;
        return out;
      }),
    );
  }

  const describe = (m: MemberDraft, h: Hole) => {
    const s = drillSides(m).find((x) => x.axis === h.axis && x.side === h.side);
    const p = byCode.get(m.profileCode);
    const missed = p && holeSpans(p, h).length === 0;
    return [
      `Ø${toUnit(h.d)}`,
      tr("{0} mm od A", toUnit(h.at)),
      s ? FROM[s.word] : "",
      h.off ? tr("pomereno {0} mm", toUnit(h.off)) : "",
      h.through ? tr("prolazna") : "",
      missed ? tr("⚠ promašuje profil") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const name = single ? first?.label || tr("izabrani deo") : tr("{0} izabranih delova", list.length);
  const holes = single ? (first?.holes ?? []) : [];
  const total = pieces.reduce((s, m) => s + (m.holes?.length ?? 0), 0);
  // The bar drawn: the one drilled, seen from the side the row is drilled from (or the side of the hole being changed).
  const shown = single ? first : sample?.m;
  const editing = editK !== null ? holes[editK] : undefined;
  const view = editing ? { axis: editing.axis, side: editing.side } : sample?.s && shown ? { axis: sample.s.axis, side: sample.s.side } : null;
  const shownProfile = shown && byCode.get(shown.profileCode);
  const missed = (h: Hole) => !!shownProfile && holeSpans(shownProfile, h).length === 0;
  const seen =
    shown && view ? (shown.holes ?? []).map((h, k) => ({ h, k })).filter(({ h }) => h.axis === view.axis && (h.side === view.side || h.through)) : [];
  const elsewhere = (shown?.holes?.length ?? 0) - seen.length;
  const spots: Spot[] = [
    ...seen.map(({ h, k }): Spot => ({
      key: `o${k}`,
      at: h.at,
      off: h.off,
      d: h.d,
      shape: "hole",
      picked: single && k === editK,
      bad: missed(h),
      title: tr("Ø{0} · {1} mm od A", toUnit(h.d), toUnit(h.at)),
      onPick: single ? () => pickOne(k) : undefined,
    })),
    ...(shown && canAdd ? rowOn(shown) : []).map((h, k): Spot => ({ key: `n${k}`, at: h.at, off: h.off, d: h.d, shape: "hole", fresh: true, bad: missed(h) })),
  ];
  const viewWord = shown && view ? drillSides(shown).find((x) => x.axis === view.axis && x.side === view.side)?.word : undefined;

  return (
    <Modal label={tr("Rupe")} className="max-w-3xl" onClose={onClose} onSubmit={finish}>
      <h2 className="card-title">{tr("Rupe · {0}", name)}</h2>
      {!first ? (
        <p className="text-sm text-steel-400">{tr("Izabrani delovi više ne postoje.")}</p>
      ) : (
        <>
          {shown && view && (
            <BarPreview
              m={shown}
              profile={byCode.get(shown.profileCode)}
              axis={view.axis}
              spots={spots}
              legend={
                <>
                  <span className="text-spark-400">●</span> {tr("nove ·")} <span className="text-steel-200">○</span>{" "}
                  {tr("postojeće{0}", elsewhere > 0 && ` ${tr("· još {0} na drugim stranama", elsewhere)}`)}
                </>
              }
              caption={`${viewWord ? tr("Gledano {0}", FROM[viewWord]) : tr("Strana koja se buši")}${single ? "" : ` ${tr("· prikazan {0}, isto ide u svih {1}", shown.label || tr("prvi deo"), drilledPieces)}`}`}
            />
          )}

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <div className="text-xs font-bold uppercase tracking-wide text-spark-400">{tr("Postojeće rupe")}</div>
            <div className="text-xs text-steel-400">
              {total
                ? `${total} ${plural(total, "rupa", "rupe", "rupa")}${single ? "" : ` ${tr("u {0} izabranih delova", list.length)}`}`
                : single
                  ? tr("Ovaj deo još nema rupa.")
                  : tr("Izabrani delovi još nemaju rupa.")}
            </div>
            {total > 0 && (
              <button
                type="button"
                className="text-xs text-red-300 underline-offset-2 hover:underline"
                onClick={() => {
                  setEditK(null);
                  setPieceHoles(() => []);
                }}
              >
                {tr("Obriši sve{0}", single ? "" : ` ${tr("u izabranim")}`)}
              </button>
            )}
          </div>
          {single && holes.length > 0 && (
            <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
              {holes.map((h, k) => (
                <li key={k}>
                  <div className="flex items-center gap-2">
                    <span className={`font-mono ${editK === k ? "text-spark-300" : "text-steel-200"}`}>{describe(first, h)}</span>
                    <button
                      type="button"
                      className={`rounded px-1.5 hover:bg-steel-800 ${editK === k ? "text-spark-300" : "text-steel-400 hover:text-steel-100"}`}
                      title={tr("Izmeni ovu rupu")}
                      onClick={() => pickOne(k)}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                      title={tr("Obriši ovu rupu")}
                      onClick={() => {
                        setEditK(null);
                        setPieceHoles((m) => (m.holes ?? []).filter((_, j) => j !== k));
                      }}
                    >
                      ✕
                    </button>
                  </div>
                  {editK === k && (
                    <HoleEditor
                      m={first}
                      hole={h}
                      profile={byCode.get(first.profileCode)}
                      onChange={(patch) => changeHole(k, patch)}
                      onDone={() => setEditK(null)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 border-t border-steel-700 pt-3">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-spark-400">
              <input
                type="checkbox"
                checked={adding}
                onChange={(e) => {
                  setAdding(e.target.checked);
                  if (e.target.checked) setEditK(null);
                }}
                disabled={!sides.length}
              />
              {tr("Nove rupe")}
            </label>
            {adding && (
              <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
                <label className="block">
                  <span className="label">{tr("Buši se")}</span>
                  <select className="input" value={chosen ?? ""} onChange={(e) => setWord(e.target.value)}>
                    {sides.map((w) => (
                      <option key={w} value={w}>
                        {FROM[w]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block w-24">
                  <span className="label">{tr("Prečnik")}</span>
                  <NumberField value={d} min={1} max={100} unit="Ø" onChange={setD} />
                </label>
                <label className="block w-20">
                  <span className="label">{tr("Broj")}</span>
                  <NumberField value={count} min={1} max={100} onChange={(v) => setCount(Math.max(1, Math.round(v)))} />
                </label>
                <label className="block w-28">
                  <span className="label">{even ? tr("Od oba kraja") : tr("Prva od kraja A")}</span>
                  <NumberField value={from} min={0} max={30000} unit="mm" onChange={setFrom} />
                </label>
                {!even && count > 1 && (
                  <label className="block w-28">
                    <span className="label">{tr("Razmak")}</span>
                    <NumberField value={step} min={1} max={30000} unit="mm" onChange={setStep} />
                  </label>
                )}
                <label className="block w-28">
                  <span className="label" title={tr("Pomeraj rupe od sredine stranice, poprečno (npr. bliže ivici ugaonika)")}>
                    {tr("Pomeraj od sredine")}
                  </span>
                  <NumberField value={off} min={-500} max={500} unit="mm" onChange={setOff} />
                </label>
                <label
                  className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                  title={tr("Rupe raspoređene ravnomerno, sa istim razmakom od oba kraja (jedna rupa ide na sredinu)")}
                >
                  <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
                  {tr("Ravnomerno, jednako od oba kraja")}
                </label>
                {twoWalls && !further && (
                  <label className="flex items-center gap-1.5 pb-2 text-xs text-steel-300" title={tr("Burgija prolazi kroz oba zida cevi")}>
                    <input type="checkbox" checked={through} onChange={(e) => setThrough(e.target.checked)} />
                    {tr("Prolazna (kroz oba zida)")}
                  </label>
                )}
                {beyond && (
                  <label
                    className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                    title={tr("Rupa ide kroz celu šipku i dalje kroz šipke i ploče koje leže uz nju, u istoj liniji (za zavrtanj kroz dva dela)")}
                  >
                    <input type="checkbox" checked={further} onChange={(e) => setFurther(e.target.checked)} />
                    {tr("I kroz deo ispod")}
                  </label>
                )}
                {misses && <div className="pb-2 text-xs text-red-300">{tr("Na tom pomeraju rupa promašuje profil.")}</div>}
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
            title={tr("Ove rupe ostaju, pa se može podesiti još jedan red (npr. sa druge strane)")}
            onClick={keepRow}
          >
            {tr("+ Zadrži ove i dodaj još")}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary">
          {added ? tr("Gotovo · {0} {1}", added, plural(added, "nova rupa", "nove rupe", "novih rupa")) : tr("Gotovo")}
        </button>
      </div>
    </Modal>
  );
}

/** Piece `m` with these holes (none: no holes at all). */
function withHoles(m: MemberDraft, holes: Hole[]): MemberDraft {
  const out: MemberDraft = { ...m, holes };
  if (!holes.length) delete out.holes;
  return out;
}

/** The fields of one hole, changed in place: diameter, place, side, shift across and whether it goes through. */
function HoleEditor({
  m,
  hole,
  profile,
  onChange,
  onDone,
}: {
  m: MemberDraft;
  hole: Hole;
  profile: ProfileLite | undefined;
  onChange: (patch: Partial<Hole>) => void;
  onDone: () => void;
}) {
  const len = Math.round(distance(m.a, m.b) * 10) / 10;
  const sides = drillSides(m);
  const twoWalls = !!profile && wallsOnLine(profile, hole) > 1;
  return (
    <div className="mt-1.5 mb-2 flex flex-wrap items-end gap-x-3 gap-y-2 rounded-md border border-spark-500/40 bg-steel-950/60 p-2.5">
      <label className="block w-24">
        <span className="label">{tr("Prečnik")}</span>
        <NumberField value={hole.d} min={1} max={100} unit="Ø" onChange={(d) => onChange({ d })} />
      </label>
      <label className="block w-28">
        <span className="label">{tr("Od kraja A")}</span>
        <NumberField value={hole.at} min={0} max={len} unit="mm" onChange={(at) => onChange({ at })} />
      </label>
      <label className="block w-28">
        <span className="label">{tr("Od kraja B")}</span>
        <NumberField
          value={Math.round((len - hole.at) * 10) / 10}
          min={0}
          max={len}
          unit="mm"
          onChange={(v) => onChange({ at: Math.round((len - v) * 10) / 10 })}
        />
      </label>
      <label className="block">
        <span className="label">{tr("Buši se")}</span>
        <select
          className="input"
          value={`${hole.axis}${hole.side}`}
          onChange={(e) => {
            const s = sides.find((x) => `${x.axis}${x.side}` === e.target.value);
            if (s) onChange({ axis: s.axis, side: s.side });
          }}
        >
          {sides.map((s) => (
            <option key={`${s.axis}${s.side}`} value={`${s.axis}${s.side}`}>
              {FROM[s.word]}
            </option>
          ))}
        </select>
      </label>
      <label className="block w-28">
        <span className="label">{tr("Pomeraj od sredine")}</span>
        <NumberField value={hole.off ?? 0} min={-500} max={500} unit="mm" onChange={(off) => onChange({ off })} />
      </label>
      {twoWalls && (
        <label className="flex items-center gap-1.5 pb-2 text-xs text-steel-300">
          <input type="checkbox" checked={!!hole.through} onChange={(e) => onChange({ through: e.target.checked })} />
          {tr("Prolazna")}
        </label>
      )}
      <button type="button" className={btn} onClick={onDone}>
        {tr("✓ U redu")}
      </button>
    </div>
  );
}
