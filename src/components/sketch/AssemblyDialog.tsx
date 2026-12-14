"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cleanName, MAX_ASSEMBLY_NAME } from "@/lib/assembly";
import { pieces } from "@/lib/format";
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
  linkable = false,
  onClose,
  onSubmit,
}: {
  title: string;
  /** How many pieces go in; shown in the label. */
  count: number;
  /** How many plates go in with them. */
  plates?: number;
  initial: string;
  /** Names of the other assemblies standing beside it. */
  taken: string[];
  /** Asks also whether its copies will follow each other. */
  linkable?: boolean;
  onClose: () => void;
  onSubmit: (name: string, linked: boolean) => void;
}) {
  const [name, setName] = useState(initial);
  const [linked, setLinked] = useState(true);
  const id = useId();
  const trimmed = cleanName(name);
  const clash = trimmed !== initial.trim() && taken.includes(trimmed);
  const tooLong = trimmed.length > MAX_ASSEMBLY_NAME;
  const problem = clash ? `Sklop „${trimmed}“ već postoji. Izaberi drugi naziv.` : tooLong ? `Naziv može imati najviše ${MAX_ASSEMBLY_NAME} znakova.` : null;
  const card = useRef<HTMLFormElement>(null);

  /** Tab goes round inside the window, so the keys never reach the drawing behind it. */
  function keepFocus(e: KeyboardEvent) {
    const stops = [...(card.current?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const edge = e.shiftKey ? at <= 0 : at === stops.length - 1;
    if (!edge) return;
    e.preventDefault();
    stops[e.shiftKey ? stops.length - 1 : 0]?.focus();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Tab") keepFocus(e);
      }}
    >
      <form
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        // Focusable, so a click on its text does not send the focus out of the window.
        tabIndex={-1}
        className="card w-full max-w-md shadow-2xl outline-none"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (trimmed && !problem) onSubmit(trimmed, linkable && linked);
        }}
      >
        <h2 className="card-title">{title}</h2>
        <label className="label" htmlFor={id}>
          Naziv sklopa ({pieces(count)}
          {plates > 0 && ` i ${platesWord(plates)}`})
        </label>
        <input id={id} className="input" value={name} autoFocus maxLength={MAX_ASSEMBLY_NAME} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        <p className={`mt-2 text-xs ${problem ? "text-red-300" : "text-steel-400"}`}>
          {problem ??
            "Sklop se bira jednim klikom i pomera, kopira i briše kao jedan element. Dupli klik ulazi u sklop da menjaš pojedinačne delove."}
        </p>
        {linkable && (
          <label className="mt-3 flex items-start gap-2 text-sm text-steel-200">
            <input type="checkbox" className="mt-0.5 accent-spark-500" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
            <span>
              Kopije su povezane
              <span className="block text-xs text-steel-400">Kad izmeniš jednu kopiju, sve ostale se menjaju isto. Svaku možeš kasnije da učiniš nezavisnom.</span>
            </span>
          </label>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Otkaži
          </button>
          <button type="submit" className="btn btn-primary" disabled={!trimmed || !!problem}>
            U redu
          </button>
        </div>
      </form>
    </div>
  );
}
