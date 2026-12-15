"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { distance } from "@/lib/geometry";
import { number, plural } from "@/lib/format";
import { DEFAULT_HOLE_D, drillSides, endWord, holeSpans, rowPositions, sideFacing, SIDE_ORDER, wallsOnLine } from "@/lib/holes";
import type { Hole, MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { drill } from "@/lib/viewer3d/drill";

/** The side a hole is drilled from, as said in the window: "odozgo" for a hole drilled from above. */
const FROM: Record<string, string> = {
  gore: "odozgo",
  dole: "odozdo",
  levo: "s leva",
  desno: "s desna",
  spreda: "spreda",
  pozadi: "pozadi",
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
      `Ø${number(h.d)}`,
      `${number(h.at)} mm od A`,
      s ? FROM[s.word] : "",
      h.off ? `pomereno ${number(h.off)} mm` : "",
      h.through ? "prolazna" : "",
      missed ? "⚠ promašuje profil" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const name = single ? first?.label || "izabrani deo" : `${list.length} izabranih delova`;
  const holes = single ? (first?.holes ?? []) : [];
  const total = pieces.reduce((s, m) => s + (m.holes?.length ?? 0), 0);
  // The bar drawn: the one drilled, seen from the side the row is drilled from (or the side of the hole being changed).
  const shown = single ? first : sample?.m;
  const editing = editK !== null ? holes[editK] : undefined;
  const view = editing ? { axis: editing.axis, side: editing.side } : sample?.s && shown ? { axis: sample.s.axis, side: sample.s.side } : null;
  const viewWord = shown && view ? drillSides(shown).find((x) => x.axis === view.axis && x.side === view.side)?.word : undefined;

  return (
    <Modal label="Rupe" className="max-w-3xl" onClose={onClose} onSubmit={finish}>
      <h2 className="card-title">Rupe · {name}</h2>
      {!first ? (
        <p className="text-sm text-steel-400">Izabrani delovi više ne postoje.</p>
      ) : (
        <>
          {shown && view && (
            <BarPreview
              m={shown}
              profile={byCode.get(shown.profileCode)}
              axis={view.axis}
              side={view.side}
              row={canAdd ? rowOn(shown) : []}
              editK={single ? editK : null}
              onPick={single ? (k) => setEditK(k === editK ? null : k) : undefined}
              caption={`${viewWord ? `Gledano ${FROM[viewWord]}` : "Strana koja se buši"}${single ? "" : ` · prikazan ${shown.label || "prvi deo"}, isto ide u svih ${drilledPieces}`}`}
            />
          )}

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <div className="text-xs font-bold uppercase tracking-wide text-spark-400">Postojeće rupe</div>
            <div className="text-xs text-steel-400">
              {total
                ? `${total} ${plural(total, "rupa", "rupe", "rupa")}${single ? "" : ` u ${list.length} izabranih delova`}`
                : single
                  ? "Ovaj deo još nema rupa."
                  : "Izabrani delovi još nemaju rupa."}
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
                Obriši sve{single ? "" : " u izabranim"}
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
                      title="Izmeni ovu rupu"
                      onClick={() => setEditK(editK === k ? null : k)}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                      title="Obriši ovu rupu"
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
              Nove rupe
            </label>
            {adding && (
              <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
                <label className="block">
                  <span className="label">Buši se</span>
                  <select className="input" value={chosen ?? ""} onChange={(e) => setWord(e.target.value)}>
                    {sides.map((w) => (
                      <option key={w} value={w}>
                        {FROM[w]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block w-24">
                  <span className="label">Prečnik</span>
                  <NumberField value={d} min={1} max={100} unit="Ø" onChange={setD} />
                </label>
                <label className="block w-20">
                  <span className="label">Broj</span>
                  <NumberField value={count} min={1} max={100} onChange={(v) => setCount(Math.max(1, Math.round(v)))} />
                </label>
                <label className="block w-28">
                  <span className="label">{even ? "Od oba kraja" : "Prva od kraja A"}</span>
                  <NumberField value={from} min={0} max={30000} unit="mm" onChange={setFrom} />
                </label>
                {!even && count > 1 && (
                  <label className="block w-28">
                    <span className="label">Razmak</span>
                    <NumberField value={step} min={1} max={30000} unit="mm" onChange={setStep} />
                  </label>
                )}
                <label className="block w-28">
                  <span className="label" title="Pomeraj rupe od sredine stranice, poprečno (npr. bliže ivici ugaonika)">
                    Pomeraj od sredine
                  </span>
                  <NumberField value={off} min={-500} max={500} unit="mm" onChange={setOff} />
                </label>
                <label
                  className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                  title="Rupe raspoređene ravnomerno, sa istim razmakom od oba kraja (jedna rupa ide na sredinu)"
                >
                  <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
                  Ravnomerno, jednako od oba kraja
                </label>
                {twoWalls && !further && (
                  <label className="flex items-center gap-1.5 pb-2 text-xs text-steel-300" title="Burgija prolazi kroz oba zida cevi">
                    <input type="checkbox" checked={through} onChange={(e) => setThrough(e.target.checked)} />
                    Prolazna (kroz oba zida)
                  </label>
                )}
                {beyond && (
                  <label
                    className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
                    title="Rupa ide kroz celu šipku i dalje kroz šipke i ploče koje leže uz nju, u istoj liniji (za zavrtanj kroz dva dela)"
                  >
                    <input type="checkbox" checked={further} onChange={(e) => setFurther(e.target.checked)} />I kroz deo ispod
                  </label>
                )}
                {misses && <div className="pb-2 text-xs text-red-300">Na tom pomeraju rupa promašuje profil.</div>}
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
            title="Ove rupe ostaju, pa se može podesiti još jedan red (npr. sa druge strane)"
            onClick={keepRow}
          >
            + Zadrži ove i dodaj još
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Otkaži
        </button>
        <button type="submit" className="btn btn-primary">
          {added ? `Gotovo · ${added} ${plural(added, "nova rupa", "nove rupe", "novih rupa")}` : "Gotovo"}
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

const W = 640;
const X0 = 34;
const X1 = W - 34;

/**
 * The bar seen from the side it is drilled from, as on a drawing: its holes on that side, the new row
 * in orange, and the distances between them along the bar. Across the bar it is drawn larger than
 * along it, so the holes can be seen on a long bar; the distances are written in mm.
 */
function BarPreview({
  m,
  profile,
  axis,
  side,
  row,
  editK,
  onPick,
  caption,
}: {
  m: MemberDraft;
  profile: ProfileLite | undefined;
  axis: Hole["axis"];
  side: Hole["side"];
  row: Hole[];
  editK: number | null;
  onPick?: (k: number) => void;
  caption: string;
}) {
  const len = distance(m.a, m.b);
  if (len < 1) return null;
  const big = profile ? Math.max(profile.widthMm, profile.heightMm) : 40;
  const small = profile ? Math.min(profile.widthMm, profile.heightMm) : 40;
  // Drilled along the larger side, the face seen is the smaller one, and the other way round.
  const face = axis === "x" ? small : big;
  const sx = (X1 - X0) / len;
  const bh = Math.max(26, Math.min(64, face * sx));
  const ky = bh / face;
  const cy = 46;
  const at = (x: number) => X0 + x * sx;
  const radius = (h: Hole) => Math.max(3, Math.min(bh / 2 - 2, (h.d / 2) * ky));
  const missed = (h: Hole) => !!profile && holeSpans(profile, h).length === 0;
  const old = (m.holes ?? []).map((h, k) => ({ h, k })).filter(({ h }) => h.axis === axis && (h.side === side || h.through));
  const elsewhere = (m.holes?.length ?? 0) - old.length;
  const marks = [...new Set([0, ...old.map(({ h }) => h.at), ...row.map((h) => h.at), len].map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b);
  const dimY = cy + bh / 2 + 22;
  return (
    <div className="rounded-lg border border-steel-700 bg-steel-950/70 p-2">
      <svg viewBox={`0 0 ${W} ${dimY + 20}`} className="w-full" role="img" aria-label="Šipka sa rupama">
        <text x={X0} y={14} className="fill-steel-400 text-[11px]">
          A · {endWord(m, "a")}
        </text>
        <text x={X1} y={14} textAnchor="end" className="fill-steel-400 text-[11px]">
          {endWord(m, "b")} · B
        </text>
        <text x={W / 2} y={14} textAnchor="middle" className="fill-steel-300 font-mono text-[11px]">
          {number(Math.round(len * 10) / 10)} mm
        </text>
        <rect x={X0} y={cy - bh / 2} width={X1 - X0} height={bh} rx={2} fill="#3b4650" stroke="#75838d" />
        <line x1={X0} y1={cy} x2={X1} y2={cy} stroke="#75838d" strokeDasharray="6 4" strokeWidth={0.6} />
        {old.map(({ h, k }) => (
          <circle
            key={`o${k}`}
            cx={at(h.at)}
            cy={cy - (h.off ?? 0) * ky}
            r={radius(h)}
            fill="#0e1215"
            stroke={missed(h) ? "#f87171" : k === editK ? "#ffb26b" : "#c6d0d6"}
            strokeWidth={k === editK ? 2.5 : 1.2}
            className={onPick ? "cursor-pointer" : undefined}
            onClick={onPick && (() => onPick(k))}
          >
            <title>{`Ø${number(h.d)} · ${number(h.at)} mm od A`}</title>
          </circle>
        ))}
        {row.map((h, k) => (
          <circle
            key={`n${k}`}
            cx={at(h.at)}
            cy={cy - (h.off ?? 0) * ky}
            r={radius(h)}
            fill="rgba(255,138,61,0.3)"
            stroke={missed(h) ? "#f87171" : "#ff8a3d"}
            strokeWidth={1.6}
          />
        ))}
        <line x1={X0} y1={dimY} x2={X1} y2={dimY} stroke="#7dd3fc" strokeWidth={0.8} />
        {marks.map((x) => (
          <line key={`t${x}`} x1={at(x)} y1={dimY - 5} x2={at(x)} y2={dimY + 5} stroke="#7dd3fc" strokeWidth={0.8} />
        ))}
        {marks.slice(1).map((x, i) => {
          const a = marks[i];
          const wide = (x - a) * sx;
          // A short piece (the margin at an end) is written under the line, smaller.
          return wide >= 14 ? (
            <text
              key={`d${a}`}
              x={at((a + x) / 2)}
              y={wide >= 30 ? dimY - 4 : dimY + 14}
              textAnchor="middle"
              className={`fill-sky-200 font-mono ${wide >= 30 ? "text-[10px]" : "text-[9px]"}`}
            >
              {number(Math.round((x - a) * 10) / 10)}
            </text>
          ) : null;
        })}
      </svg>
      <div className="flex flex-wrap justify-between gap-x-3 px-1 text-[11px] text-steel-400">
        <span>{caption}</span>
        <span>
          <span className="text-spark-400">●</span> nove · <span className="text-steel-200">○</span> postojeće
          {elsewhere > 0 && ` · još ${elsewhere} na drugim stranama`}
        </span>
      </div>
    </div>
  );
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
        <span className="label">Prečnik</span>
        <NumberField value={hole.d} min={1} max={100} unit="Ø" onChange={(d) => onChange({ d })} />
      </label>
      <label className="block w-28">
        <span className="label">Od kraja A</span>
        <NumberField value={hole.at} min={0} max={len} unit="mm" onChange={(at) => onChange({ at })} />
      </label>
      <label className="block w-28">
        <span className="label">Od kraja B</span>
        <NumberField
          value={Math.round((len - hole.at) * 10) / 10}
          min={0}
          max={len}
          unit="mm"
          onChange={(v) => onChange({ at: Math.round((len - v) * 10) / 10 })}
        />
      </label>
      <label className="block">
        <span className="label">Buši se</span>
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
        <span className="label">Pomeraj od sredine</span>
        <NumberField value={hole.off ?? 0} min={-500} max={500} unit="mm" onChange={(off) => onChange({ off })} />
      </label>
      {twoWalls && (
        <label className="flex items-center gap-1.5 pb-2 text-xs text-steel-300">
          <input type="checkbox" checked={!!hole.through} onChange={(e) => onChange({ through: e.target.checked })} />
          Prolazna
        </label>
      )}
      <button type="button" className={btn} onClick={onDone}>
        ✓ U redu
      </button>
    </div>
  );
}
