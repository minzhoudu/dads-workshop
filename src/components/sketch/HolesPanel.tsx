"use client";

import { useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { distance } from "@/lib/geometry";
import { number, plural } from "@/lib/format";
import { DEFAULT_HOLE_D, drillSides, holeSpans, rowPositions as positions, sideFacing, SIDE_ORDER, wallsOnLine } from "@/lib/holes";
import type { Hole, MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { drill } from "@/lib/viewer3d/drill";

/** The side a hole is drilled from, as said in the panel: "odozgo" for a hole drilled from above. */
const FROM: Record<string, string> = {
  gore: "odozgo",
  dole: "odozdo",
  levo: "s leva",
  desno: "s desna",
  spreda: "spreda",
  pozadi: "pozadi",
};

const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:opacity-40";

interface Props {
  members: MemberDraft[];
  /** The pieces the panel is for: one, or several to drill alike. */
  indices: number[];
  byCode: Map<string, ProfileLite>;
  editing: boolean;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  /** A hole of the (single) piece to open for changing at once, by its index. */
  initialEdit?: number;
  /** The side offered first, "gore"…; the one picked in the 3D view. */
  initialSide?: string;
  /** The plates, and how to change them along with the pieces: lets holes go on through what lies behind a piece. */
  beyond?: { panels: PanelDraft[]; apply: (members: MemberDraft[], panels: PanelDraft[]) => void };
}

/**
 * Holes in the selected piece: the list of them, and while editing a form that drills a row of holes
 * in every selected piece at once, from the side facing the chosen direction.
 */
export function HolesPanel({ members, indices, byCode, editing, onChange, initialEdit, initialSide, beyond }: Props) {
  const list = indices.map((i) => members[i]);
  const first = list[0];
  const single = indices.length === 1;
  const sides = SIDE_ORDER.filter((w) => list.some((m) => sideFacing(m, w)));
  const [word, setWord] = useState(initialSide ?? sides[0] ?? "gore");
  const [further, setFurther] = useState(false);
  const [d, setD] = useState(DEFAULT_HOLE_D);
  const [count, setCount] = useState(2);
  const [from, setFrom] = useState(50);
  const [step, setStep] = useState(100);
  const [even, setEven] = useState(true);
  const [through, setThrough] = useState(true);
  const [off, setOff] = useState(0);
  const [editK, setEditK] = useState<number | null>(initialEdit ?? null);

  if (!first) return null;
  const holes = single ? (first.holes ?? []) : [];
  const total = list.reduce((s, m) => s + (m.holes?.length ?? 0), 0);
  const chosen = sides.includes(word) ? word : sides[0];
  const sample = list.map((m) => ({ m, s: chosen ? sideFacing(m, chosen) : null })).find((x) => x.s);
  const sampleProfile = sample ? byCode.get(sample.m.profileCode) : undefined;
  const twoWalls = !!sample?.s && !!sampleProfile && wallsOnLine(sampleProfile, { at: 0, d, axis: sample.s.axis, side: sample.s.side, off }) > 1;
  const misses = !!sample?.s && !!sampleProfile && holeSpans(sampleProfile, { at: 0, d, axis: sample.s.axis, side: sample.s.side, off }).length === 0;

  function setHoles(next: (m: MemberDraft) => Hole[] | null) {
    const set = new Set(indices);
    onChange(
      members.map((m, i) => {
        if (!set.has(i)) return m;
        const h = next(m);
        if (h === null) return m;
        const out: MemberDraft = { ...m, holes: h };
        if (!h.length) delete out.holes;
        return out;
      }),
    );
  }

  function add() {
    if (!chosen) return;
    if (further && beyond) {
      // One hole after another, each on through whatever lies against the piece there.
      let drawing = { members, panels: beyond.panels };
      for (const i of indices) {
        const m = members[i];
        const s = sideFacing(m, chosen);
        if (!s) continue;
        const len = distance(m.a, m.b);
        for (const at of positions(len, count, from, step, even).filter((x) => x >= 0 && x <= len)) {
          const r = drill(drawing, byCode, { kind: "bar", index: i, at, axis: s.axis, side: s.side, off }, d, "all");
          if (!("error" in r)) drawing = { members: r.members, panels: r.panels };
        }
      }
      beyond.apply(drawing.members, drawing.panels);
      return;
    }
    setHoles((m) => {
      const s = sideFacing(m, chosen);
      if (!s) return null;
      const len = distance(m.a, m.b);
      const at = positions(len, count, from, step, even).filter((x) => x >= 0 && x <= len);
      const made = at.map((x): Hole => ({ at: x, d, axis: s.axis, side: s.side, ...(off && { off }), ...(through && twoWalls && { through: true }) }));
      return [...(m.holes ?? []), ...made];
    });
  }

  /** Changes hole `k` of the single piece; edits of one hole merge into one undo step. */
  function changeHole(k: number, patch: Partial<Hole>) {
    const i = indices[0];
    const next = (first.holes ?? []).map((h, j) => {
      if (j !== k) return h;
      const out: Hole = { ...h, ...patch };
      if (!out.off) delete out.off;
      if (!out.through) delete out.through;
      return out;
    });
    onChange(
      members.map((m, j) => (j === i ? { ...m, holes: next } : m)),
      `hole${i}-${k}`,
    );
  }

  const describe = (m: MemberDraft, h: Hole) => {
    const side = drillSides(m).find((s) => s.axis === h.axis && s.side === h.side);
    const p = byCode.get(m.profileCode);
    const missed = p && holeSpans(p, h).length === 0;
    return [
      `Ø${number(h.d)}`,
      `${number(h.at)} mm od A`,
      side ? FROM[side.word] : "",
      h.off ? `pomereno ${number(h.off)} mm` : "",
      h.through ? "prolazna" : "",
      missed ? "⚠ promašuje profil" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  if (!editing && !total) return null;

  return (
    <div className="mt-4 border-t border-steel-700 pt-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className="text-xs font-bold uppercase tracking-wide text-spark-400">Rupe</div>
        <div className="text-xs text-steel-400">
          {total
            ? `${total} ${plural(total, "rupa", "rupe", "rupa")}${single ? "" : ` u ${indices.length} izabranih delova`}`
            : single
              ? "Ovaj deo nema rupa."
              : "Izabrani delovi nemaju rupa."}
        </div>
        {editing && total > 0 && (
          <button className="text-xs text-red-300 underline-offset-2 hover:underline" onClick={() => setHoles(() => [])}>
            Obriši sve rupe{single ? "" : " u izabranim"}
          </button>
        )}
      </div>

      {single && holes.length > 0 && (
        <ul className="mb-3 space-y-1 text-sm">
          {holes.map((h, k) => (
            <li key={k}>
              <div className="flex items-center gap-2">
                <span className={`font-mono ${editK === k ? "text-spark-300" : "text-steel-200"}`}>{describe(first, h)}</span>
                {editing && (
                  <>
                    <button
                      className={`rounded px-1.5 hover:bg-steel-800 ${editK === k ? "text-spark-300" : "text-steel-400 hover:text-steel-100"}`}
                      title="Izmeni ovu rupu"
                      onClick={() => setEditK(editK === k ? null : k)}
                    >
                      ✎
                    </button>
                    <button
                      className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                      title="Obriši ovu rupu"
                      onClick={() => {
                        setEditK(null);
                        setHoles((m) => (m.holes ?? []).filter((_, j) => j !== k));
                      }}
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
              {editing && editK === k && (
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

      {editing && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <label className="block">
            <span className="label">Buši se</span>
            <select className="input" value={chosen ?? ""} onChange={(e) => setWord(e.target.value)} disabled={!sides.length}>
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
            <NumberField value={count} min={1} max={100} onChange={(v) => setCount(Math.round(v))} />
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
          <label
            className="flex items-center gap-1.5 pb-2 text-xs text-steel-300"
            title="Rupe raspoređene ravnomerno, sa istim razmakom od oba kraja (jedna rupa ide na sredinu)"
          >
            <input type="checkbox" checked={even} onChange={(e) => setEven(e.target.checked)} />
            Ravnomerno, jednako od oba kraja
          </label>
          <label className="block w-28">
            <span className="label" title="Pomeraj rupe od sredine stranice, poprečno (npr. bliže ivici ugaonika)">
              Pomeraj od sredine
            </span>
            <NumberField value={off} min={-500} max={500} unit="mm" onChange={setOff} />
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
          <button className={btn} disabled={!chosen || misses} onClick={add}>
            + Dodaj {count > 1 ? `${count} ${plural(count, "rupu", "rupe", "rupa")}` : "rupu"}
            {single ? "" : ` u svaki (${list.filter((m) => chosen && sideFacing(m, chosen)).length})`}
          </button>
          {misses && <div className="pb-2 text-xs text-red-300">Na tom pomeraju rupa promašuje profil.</div>}
        </div>
      )}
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
      <button className={btn} onClick={onDone}>
        ✓ Gotovo
      </button>
    </div>
  );
}
