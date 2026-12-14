import { useState } from "react";
import type { PanelDraft } from "@/lib/types";

interface Extra {
  /** The pieces that were selected when the plates were added. */
  base: number[];
  /** The plates themselves, not their places in the list: an undo may put another plate there. */
  plates: PanelDraft[];
}

const NONE: Extra = { base: [], plates: [] };

/**
 * Plates added to the selected pieces with Ctrl+click, to join with them (Ctrl+J). They are dropped
 * for good once one of those pieces leaves the selection or one of the plates is changed or gone;
 * adding more pieces keeps them. Shared by the drawing and the 3D view.
 */
export function useExtraPlates(selected: ReadonlySet<number>, panels: PanelDraft[]) {
  const [extra, setExtra] = useState(NONE);
  const stale = extra !== NONE && !(extra.base.every((i) => selected.has(i)) && extra.plates.every((p) => panels.includes(p)));
  if (stale) setExtra(NONE);
  const extraPlates = stale ? [] : extra.plates.map((p) => panels.indexOf(p));

  return {
    /** Where the added plates are in `panels`. */
    extraPlates,
    toggleExtra(k: number) {
      const next = extraPlates.includes(k) ? extraPlates.filter((j) => j !== k) : [...extraPlates, k];
      setExtra(next.length ? { base: [...selected], plates: next.map((j) => panels[j]) } : NONE);
    },
    clearExtra() {
      setExtra(NONE);
    },
  };
}
