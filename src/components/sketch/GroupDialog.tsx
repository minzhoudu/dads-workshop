"use client";

import { useId, useState } from "react";

/** Asks for a group name for the selected pieces: a new name makes a new group, an existing one moves them into it. */
export function GroupDialog({
  count,
  groups,
  initial,
  onClose,
  onSubmit,
}: {
  count: number;
  groups: string[];
  initial: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const listId = useId();
  const trimmed = name.trim();
  const exists = groups.includes(trimmed);

  function submit() {
    if (trimmed) onSubmit(trimmed);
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
      <div role="dialog" aria-modal="true" aria-label="Nova grupa" className="card w-full max-w-md shadow-2xl">
        <h2 className="card-title">Nova grupa</h2>
        <label className="label" htmlFor={`${listId}-name`}>
          Naziv grupe za {count} {count === 1 ? "izabrani deo" : "izabranih delova"}
        </label>
        <input
          id={`${listId}-name`}
          className="input"
          value={name}
          list={listId}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
        />
        <datalist id={listId}>
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <p className="mt-2 text-xs text-steel-400">
          {exists
            ? `Grupa „${trimmed}“ već postoji – delovi će biti premešteni u nju.`
            : "Upiši novi naziv, ili izaberi postojeću grupu iz liste da premestiš delove u nju."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>
            Otkaži
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={!trimmed}>
            {exists ? "Premesti u grupu" : "Napravi grupu"}
          </button>
        </div>
      </div>
    </div>
  );
}
