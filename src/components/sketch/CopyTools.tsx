"use client";

import { useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";

export type ScreenDir = "right" | "left" | "up" | "down";

const BTN = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:cursor-not-allowed disabled:opacity-40";

/** Copies of what is selected in the 2D drawing: one more, mirrored, on the other side, spread evenly or in a row. */
export function CopyTools({
  depthAxis,
  canSpread,
  onCopy,
  onMirror,
  onOpposite,
  onSpread,
}: {
  /** What the view looks along: "širina", "visina" or "dubina". */
  depthAxis: string;
  /** Whether there is something to spread between the outermost two, across and up the screen. */
  canSpread: { h: boolean; v: boolean };
  /** `count` copies, each `spacing` mm further; `keep` leaves the originals selected too. */
  onCopy: (count: number, spacing: number, dir: ScreenDir, keep: boolean) => void;
  onMirror: (way: "h" | "v") => void;
  /** Null when the selection already stands in the middle. */
  onOpposite: (() => void) | null;
  onSpread: (way: "h" | "v") => void;
}) {
  const [count, setCount] = useState(4);
  const [spacing, setSpacing] = useState(120);
  const [dir, setDir] = useState<ScreenDir>("right");

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <button className={BTN} title="Kopija pomerena 100 mm udesno" onClick={() => onCopy(1, 100, "right", false)}>
          ⧉ Kopiraj
        </button>
        <button className={BTN} title="Kopija u ogledalu, desno od izabranog" onClick={() => onMirror("h")}>
          ⇋ Ogledalo levo-desno
        </button>
        <button className={BTN} title="Kopija u ogledalu, iznad izabranog" onClick={() => onMirror("v")}>
          ⇅ Ogledalo gore-dole
        </button>
        <button
          className={BTN}
          disabled={!onOpposite}
          title={`Kopija na istom mestu sa suprotne strane predmeta (po pravcu: ${depthAxis}), npr. noga sa leve na desnu stranu stola`}
          onClick={() => onOpposite?.()}
        >
          ⇄ Kopiraj na suprotnu stranu
        </button>
      </div>

      {(canSpread.h || canSpread.v) && (
        <div className="flex flex-wrap gap-1.5">
          {(["h", "v"] as const).map((way) => (
            <button key={way} className={BTN} disabled={!canSpread[way]} title="Krajnji ostaju, a srednji delovi ili sklopovi se raspoređuju na jednake razmake" onClick={() => onSpread(way)}>
              {way === "h" ? "⇹ Rasporedi ravnomerno ↔" : "⇕ Rasporedi ravnomerno ↕"}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-1.5">
        <label className="block w-20">
          <span className="label">Još kom.</span>
          <NumberField value={count} min={1} max={200} onChange={(v) => setCount(Math.round(v))} />
        </label>
        <label className="block w-28">
          <span className="label">Razmak</span>
          <NumberField value={spacing} min={1} max={20000} unit="mm" onChange={setSpacing} />
        </label>
        <label className="block">
          <span className="label">Pravac</span>
          <select className="input" value={dir} onChange={(e) => setDir(e.target.value as ScreenDir)}>
            <option value="right">→ desno</option>
            <option value="left">← levo</option>
            <option value="up">↑ gore</option>
            <option value="down">↓ dole</option>
          </select>
        </label>
        <button className={BTN} title="Npr. letvice ograde: izaberi jednu, pa napravi niz" onClick={() => onCopy(count, spacing, dir, true)}>
          Napravi niz
        </button>
      </div>
    </>
  );
}
