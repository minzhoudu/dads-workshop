import { tr } from "@/lib/i18n";
import { useRef } from "react";
import type { MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { changed, copied, type Change, type Drawing, type Target } from "@/lib/viewer3d/change";
import { parseCopies, type Copies } from "@/lib/viewer3d/typed";

/** One move or turn finished, kept so that a measure or a number of copies typed next can redo it from the start. */
interface Finished {
  before: Drawing;
  after: Drawing;
  target: Target;
  change: Change;
  copies: Copies | null;
  key: string;
}

let runs = 0;
/** A key that keeps a step and its corrections together as one undo step. */
export const newRun = (tool: string) => `${tool}:${++runs}`;

/** Finishing moves and turns, of the pieces themselves or of copies of them. */
export function useChange({
  members,
  panels,
  byCode,
  open,
  onEdit,
  onSelect,
}: {
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  open: string | null;
  onEdit: (members: MemberDraft[], panels: PanelDraft[], key: string) => void;
  onSelect: (t: Target) => void;
}) {
  const last = useRef<Finished | null>(null);

  function run(f: Omit<Finished, "after">): string | null {
    const r = f.copies ? copied(f.before, byCode, f.target, f.change, f.copies, open) : { ...changed(f.before, byCode, f.target, f.change), target: f.target };
    if ("error" in r) return r.error;
    onEdit(r.members, r.panels, f.key);
    onSelect(r.target);
    last.current = { ...f, after: { members: r.members, panels: r.panels } };
    return null;
  }

  /** The last step, while the drawing is as it left it. */
  const standing = () => {
    const f = last.current;
    return f && f.after.members === members && f.after.panels === panels ? f : null;
  };

  return {
    standing,
    commit: (target: Target, change: Change, copy: boolean, tool: string) =>
      run({ before: { members, panels }, target, change, copies: copy ? { n: 1, divide: false } : null, key: newRun(tool) }),
    /** Does the last step again with another change. */
    redo: (change: Change) => {
      const f = standing();
      return f ? run({ ...f, change }) : tr("Prvo pokaži kursorom, pa ukucaj meru");
    },
    /** Takes "x5" or "/5" after a copy; undefined when the text is not that. */
    copies: (text: string): string | null | undefined => {
      const copies = parseCopies(text);
      if (!copies) return undefined;
      const f = standing();
      if (!f?.copies) return tr("Broj kopija se kuca odmah posle kopiranja (Ctrl uključuje kopiju)");
      return run({ ...f, copies });
    },
  };
}
