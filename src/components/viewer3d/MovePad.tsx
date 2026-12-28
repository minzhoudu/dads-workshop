import { tr } from "@/lib/i18n";
import { useState } from "react";
import type { Vec3 } from "@/lib/types";

/** Buttons that move the selection along the model's axes, for the mouse (the arrow keys do the same). */
export function MovePad({ onMove }: { onMove: (d: Vec3) => void }) {
  const [step, setStep] = useState(10);
  const btn = "rounded bg-steel-800 px-2 py-1 font-semibold text-steel-100 hover:bg-steel-700";
  const go = (axis: 0 | 1 | 2, sign: number) => {
    const d: Vec3 = [0, 0, 0];
    d[axis] = sign * step;
    onMove(d);
  };
  return (
    <div className="absolute right-2 bottom-2 rounded-md bg-steel-950/90 p-2 text-[11px] text-steel-300 ring-1 ring-steel-700">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-semibold text-steel-200">{tr("Pomeri izabrano")}</span>
        <select
          className="rounded bg-steel-800 px-1 py-0.5 text-steel-100"
          value={step}
          onChange={(e) => setStep(Number(e.target.value))}
          aria-label={tr("Korak")}
        >
          {[1, 10, 50, 100].map((s) => (
            <option key={s} value={s}>
              {tr("{0} mm", s)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-[auto_auto_auto] items-center gap-1">
        <span>{tr("levo/desno")}</span>
        <button className={btn} onClick={() => go(0, -1)} title={tr("Levo (−X)")}>
          ←
        </button>
        <button className={btn} onClick={() => go(0, 1)} title={tr("Desno (+X)")}>
          →
        </button>
        <span>{tr("dole/gore")}</span>
        <button className={btn} onClick={() => go(1, -1)} title={tr("Dole (−Y)")}>
          ↓
        </button>
        <button className={btn} onClick={() => go(1, 1)} title={tr("Gore (+Y)")}>
          ↑
        </button>
        <span>{tr("nazad/napred")}</span>
        <button className={btn} onClick={() => go(2, -1)} title={tr("Nazad (−Z)")}>
          ⤓
        </button>
        <button className={btn} onClick={() => go(2, 1)} title={tr("Napred (+Z)")}>
          ⤒
        </button>
      </div>
      <div className="mt-1.5 text-steel-500">{tr("Strelice: po ekranu · PgUp/PgDn gore/dole")}</div>
    </div>
  );
}
