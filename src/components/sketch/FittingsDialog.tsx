"use client";

import { Modal } from "@/components/ui/Modal";
import type { CatalogItemLite, MemberDraft } from "@/lib/types";
import { FittingsPanel } from "./FittingsPanel";

/**
 * "Okov…" from the right-click menu: the hardware panel in a window over the 3D view or the 2D drawing.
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
  const list = indices.filter((i) => i < members.length);
  const name = list.length === 1 ? members[list[0]].label || "izabrani deo" : `${list.length} izabranih delova`;
  return (
    <Modal label="Okov" className="max-w-3xl" onClose={onClose}>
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
    </Modal>
  );
}
