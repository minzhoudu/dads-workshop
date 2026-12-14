import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";

// Copied pieces live at module level, so they survive moving between projects in the app.
let items: MemberDraft[] = [];
/** The plates that lay on the copied pieces. */
let plates: PanelDraft[] = [];
let pastes = 0;

export function getClipboard(): MemberDraft[] {
  return items;
}

export function getClipboardPlates(): PanelDraft[] {
  return plates;
}

export function setClipboard(next: MemberDraft[], nextPlates: PanelDraft[] = []) {
  items = next.map((m) => ({ ...m, a: [...m.a] as Vec3, b: [...m.b] as Vec3 }));
  plates = nextPlates.map((p) => ({ ...p, origin: [...p.origin] as Vec3 }));
  pastes = 0;
}

/** How many times the current copy has been pasted, counting the next paste; used to offset repeated pastes. */
export function nextPasteNumber(): number {
  return pastes + 1;
}

/** Counts a paste that went through (in 3D the user may still refuse to change the project). */
export function countPaste() {
  pastes += 1;
}
