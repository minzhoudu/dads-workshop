"use client";

import { useEffect, useRef } from "react";
import type { CatalogItemLite, MemberDraft } from "@/lib/types";
import { FittingsPanel } from "./FittingsPanel";

/**
 * "Okov…" from the right-click menu: the hardware panel in a window over the 3D view.
 * Every change goes into the drawing at once, so "Gotovo" only closes it (Ctrl+Z undoes as usual).
 */
export function FittingsDialog({
  members,
  indices,
  catalog,
  onChange,
  onClose,
  editFitting,
  side,
  end,
}: {
  members: MemberDraft[];
  indices: number[];
  catalog: CatalogItemLite[];
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  onClose: () => void;
  /** One fitting of a single piece to open for changing (right click on it in 3D). */
  editFitting?: number;
  /** The side or the end picked in the 3D view, offered first. */
  side?: string;
  end?: "a" | "b";
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus({ preventScroll: true }), []);
  const list = indices.filter((i) => i < members.length);
  const name = list.length === 1 ? members[list[0]].label || "izabrani deo" : `${list.length} izabranih delova`;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Okov" className="card w-full max-w-3xl shadow-2xl outline-none">
        <h2 className="card-title">Okov · {name}</h2>
        {list.length ? (
          <FittingsPanel members={members} indices={list} catalog={catalog} editing onChange={onChange} bare initialEdit={editFitting} initialSide={side} initialEnd={end} />
        ) : (
          <p className="text-sm text-steel-400">Izabrani delovi više ne postoje.</p>
        )}
        <p className="mt-3 text-xs text-steel-400">Svaki postavljeni komad se sam računa u Opremu i materijal, po ceni iz cenovnika.</p>
        <div className="mt-4 flex justify-end">
          <button className="btn btn-primary" onClick={onClose}>
            Gotovo
          </button>
        </div>
      </div>
    </div>
  );
}
