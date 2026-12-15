"use client";

import type { ComponentProps } from "react";
import { Modal } from "@/components/ui/Modal";
import { HolesPanel } from "./HolesPanel";
import type { MemberDraft, ProfileLite } from "@/lib/types";

/**
 * "Rupe…" from the right-click menu: the holes panel in a window over the 3D view or the 2D drawing.
 * Every change goes into the drawing at once, so "Gotovo" only closes it (Ctrl+Z undoes as usual).
 */
export function HolesDialog({
  members,
  indices,
  byCode,
  onChange,
  onClose,
  editHole,
  side,
  beyond,
}: {
  members: MemberDraft[];
  indices: number[];
  byCode: Map<string, ProfileLite>;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  onClose: () => void;
  /** One hole of a single piece to open for changing (right click on a hole in 3D). */
  editHole?: number;
  /** The side of the piece picked in the 3D view, offered first. */
  side?: string;
  /** See HolesPanel: lets the holes go on through what lies behind the piece. */
  beyond?: ComponentProps<typeof HolesPanel>["beyond"];
}) {
  const list = indices.filter((i) => i < members.length);
  const name = list.length === 1 ? members[list[0]].label || "izabrani deo" : `${list.length} izabranih delova`;
  return (
    <Modal label="Rupe" className="max-w-2xl" onClose={onClose}>
      <h2 className="card-title">Rupe · {name}</h2>
      {list.length ? (
        <HolesPanel members={members} indices={list} byCode={byCode} editing onChange={onChange} bare initialEdit={editHole} initialSide={side} beyond={beyond} />
      ) : (
        <p className="text-sm text-steel-400">Izabrani delovi više ne postoje.</p>
      )}
      <div className="mt-4 flex justify-end">
        <button className="btn btn-primary" autoFocus onClick={onClose}>
          Gotovo
        </button>
      </div>
    </Modal>
  );
}
