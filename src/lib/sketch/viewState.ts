import type { ViewKey } from "./views";

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Remembered {
  scene: string;
  view: ViewKey;
  boxes: Partial<Record<ViewKey, ViewBox>>;
}

/**
 * The editor's view and zoom, kept outside React: saving a project re-mounts the workspace,
 * and the editor should reopen where the user was.
 */
let state: Remembered | null = null;

/** Last view and zoom for `scene` (a project id), if the editor showed it last. */
export function recallView(scene: string): { view: ViewKey; box: ViewBox | null } | null {
  if (!state || state.scene !== scene) return null;
  return { view: state.view, box: state.boxes[state.view] ?? null };
}

export function recallBox(scene: string, view: ViewKey): ViewBox | null {
  return state?.scene === scene ? (state.boxes[view] ?? null) : null;
}

export function rememberView(scene: string, view: ViewKey, box: ViewBox) {
  if (!state || state.scene !== scene) state = { scene, view, boxes: {} };
  state.view = view;
  state.boxes[view] = box;
}

/** A template saved as a new project keeps the view it was edited in. */
export function moveViewState(from: string, to: string) {
  if (state?.scene === from) state.scene = to;
}
