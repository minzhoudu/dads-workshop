import type { MemberDraft, Vec3 } from "@/lib/types";

// Copied pieces live at module level, so they survive moving between projects in the app.
let items: MemberDraft[] = [];
let pastes = 0;

export function getClipboard(): MemberDraft[] {
  return items;
}

export function setClipboard(next: MemberDraft[]) {
  items = next.map((m) => ({ ...m, a: [...m.a] as Vec3, b: [...m.b] as Vec3 }));
  pastes = 0;
}

/** How many times the current copy has been pasted, counting this paste; used to offset repeated pastes. */
export function nextPasteNumber(): number {
  pastes += 1;
  return pastes;
}
