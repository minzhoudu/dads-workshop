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
  if (state3d?.scene === from) state3d.scene = to;
  if (tabState?.scene === from) tabState.scene = to;
}

/** Which of the drawing tabs (3D, 2D, dimensioned) was open, so a save does not switch it. */
let tabState: { scene: string; tab: string } | null = null;

export function recallTab(scene: string): string | null {
  return tabState?.scene === scene ? tabState.tab : null;
}

export function rememberTab(scene: string, tab: string) {
  tabState = { scene, tab };
}

type V3 = [number, number, number];

/** How the 3D view was left: camera, preset, colours, hidden groups and pieces, exploded view. */
export interface View3D {
  camera: { position: V3; target: V3; up: V3 } | null;
  preset: string;
  colorMode: string;
  hidden: string[];
  /** Hidden single pieces, by index; only valid while the model has `pieceCount` pieces. */
  hiddenPieces: number[];
  pieceCount: number;
  /** Hidden plates, by index; only valid while the model has `plateCount` plates. */
  hiddenPlates?: number[];
  plateCount?: number;
  explode: number;
  groupsOpen: boolean;
  /** Construction lines laid in the view; they guide the drawing and are not saved with it. */
  guides: { p: V3; dir: V3 }[];
}

/**
 * The 3D view unmounts when another tab is opened (and on save), so what the user set up there is
 * kept here and restored when they come back to the same project.
 */
let state3d: { scene: string; view: View3D } | null = null;

export function recall3D(scene: string): View3D | null {
  return state3d?.scene === scene ? state3d.view : null;
}

export function remember3D(scene: string, view: Partial<View3D>) {
  const base: View3D =
    state3d?.scene === scene
      ? state3d.view
      : { camera: null, preset: "iso", colorMode: "steel", hidden: [], hiddenPieces: [], pieceCount: 0, explode: 0, groupsOpen: false, guides: [] };
  state3d = { scene, view: { ...base, ...view } };
}
