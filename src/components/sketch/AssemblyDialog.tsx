"use client";

import { tr } from "@/lib/i18n";
import { useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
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
  const problem = clash
    ? tr("Sklop „{0}“ već postoji. Izaberi drugi naziv.", trimmed)
    : tooLong
      ? tr("Naziv može imati najviše {0} znakova.", MAX_ASSEMBLY_NAME)
      : null;

  return (
    <Modal label={title} className="max-w-md" onClose={onClose} onSubmit={() => trimmed && !problem && onSubmit(trimmed, linkable && linked)}>
      <h2 className="card-title">{title}</h2>
      <label className="label" htmlFor={id}>
        {tr("Naziv sklopa ({0}{1})", pieces(count), plates > 0 && ` ${tr("i {0}", platesWord(plates))}`)}
      </label>
      <input
        id={id}
        className="input"
        value={name}
        autoFocus
        maxLength={MAX_ASSEMBLY_NAME}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
      />
      <p className={`mt-2 text-xs ${problem ? "text-red-300" : "text-steel-400"}`}>
        {problem ?? tr("Sklop se bira jednim klikom i pomera, kopira i briše kao jedan element. Dupli klik ulazi u sklop da menjaš pojedinačne delove.")}
      </p>
      {linkable && (
        <label className="mt-3 flex items-start gap-2 text-sm text-steel-200">
          <input type="checkbox" className="mt-0.5 accent-spark-500" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
          <span>
            {tr("Kopije su povezane")}
            <span className="block text-xs text-steel-400">
              {tr("Kad izmeniš jednu kopiju, sve ostale se menjaju isto. Svaku možeš kasnije da učiniš nezavisnom.")}
            </span>
          </span>
        </label>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!trimmed || !!problem}>
          {tr("U redu")}
        </button>
      </div>
    </Modal>
  );
}
