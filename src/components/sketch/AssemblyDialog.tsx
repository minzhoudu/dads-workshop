"use client";

import { useId, useState } from "react";
import { platesWord } from "@/lib/parts";

/**
 * Asks for an assembly's name: joining the selection into one ("Spoji u sklop"), or renaming one.
 * A name already used by another assembly is refused, so two assemblies never merge by accident.
 */
export function AssemblyDialog({
  title,
  count,
  plates = 0,
  initial,
  taken,
  onClose,
  onSubmit,
}: {
  title: string;
  /** How many pieces go in; shown in the label. */
  count: number;
  /** How many plates go in with them. */
  plates?: number;
  initial: string;
  /** Names of the other assemblies on the drawing. */
  taken: string[];
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const id = useId();
  const trimmed = name.trim();
  const clash = trimmed !== initial.trim() && taken.includes(trimmed);

  function submit() {
    if (trimmed && !clash) onSubmit(trimmed);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Enter") submit();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="card w-full max-w-md shadow-2xl">
        <h2 className="card-title">{title}</h2>
        <label className="label" htmlFor={id}>
          Naziv sklopa ({count} {count === 1 ? "deo" : count % 10 >= 2 && count % 10 <= 4 && (count < 12 || count > 14) ? "dela" : "delova"}
          {plates > 0 && ` i ${platesWord(plates)}`})
        </label>
        <input id={id} className="input" value={name} autoFocus maxLength={120} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        <p className={`mt-2 text-xs ${clash ? "text-red-300" : "text-steel-400"}`}>
          {clash
            ? `Sklop „${trimmed}“ već postoji. Izaberi drugi naziv.`
            : "Sklop se bira jednim klikom i pomera, kopira i briše kao jedan element. Dupli klik ulazi u sklop da menjaš pojedinačne delove."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>
            Otkaži
          </button>
          <button className="btn btn-primary" disabled={!trimmed || clash} onClick={submit}>
            U redu
          </button>
        </div>
      </div>
    </div>
  );
}
