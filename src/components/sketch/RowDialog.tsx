"use client";

import { tr } from "@/lib/i18n";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { plural } from "@/lib/format";
import type { Vec3 } from "@/lib/types";

/** A way a row of copies can go: a unit step in the model, named as the view shows it. */
export interface RowDir {
  key: string;
  label: string;
  d: Vec3;
}

export interface RowSettings {
  count: number;
  spacing: number;
  dir: string;
}

/** Asks how many more copies of the selection to make in a row, how far apart, and which way. */
export function RowDialog({
  pieces,
  dirs,
  initial,
  onClose,
  onSubmit,
}: {
  /** How many pieces are selected, for the title. */
  pieces: number;
  dirs: RowDir[];
  initial: RowSettings;
  onClose: () => void;
  onSubmit: (s: RowSettings) => void;
}) {
  const [count, setCount] = useState(initial.count);
  const [spacing, setSpacing] = useState(initial.spacing);
  const [dir, setDir] = useState(dirs.some((d) => d.key === initial.dir) ? initial.dir : (dirs[0]?.key ?? ""));

  return (
    <Modal label={tr("Niz kopija")} className="max-w-md" onClose={onClose} onSubmit={() => onSubmit({ count, spacing, dir })}>
      <h2 className="card-title">{tr("Niz kopija")}</h2>
      <p className="mb-3 text-sm text-steel-400">
        {tr(
          "Još {0} {1} {2}, svaka {3} mm dalje od prethodne. Npr. letvice ograde: izaberi jednu, pa napravi niz.",
          count,
          plural(count, "kopija", "kopije", "kopija"),
          pieces === 1 ? tr("izabranog dela") : tr("{0} izabranih delova", pieces),
          spacing,
        )}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-24">
          <span className="label">{tr("Još kom.")}</span>
          <NumberField value={count} min={1} max={200} onChange={(v) => setCount(Math.max(1, Math.round(v)))} />
        </label>
        <label className="block w-32">
          <span className="label">{tr("Razmak")}</span>
          <NumberField value={spacing} min={1} max={20000} unit="mm" onChange={setSpacing} />
        </label>
        <label className="block">
          <span className="label">{tr("Pravac")}</span>
          <select className="input" value={dir} onChange={(e) => setDir(e.target.value)}>
            {dirs.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary">
          {tr("Napravi niz")}
        </button>
      </div>
    </Modal>
  );
}
