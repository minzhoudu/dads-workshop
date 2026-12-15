/** What the 3D tool at work shows outside the canvas: the measure box and the line of help. */
export interface ToolStatus {
  hint: string;
  /** Name of the measure ("Dužina", "Pomeraj", "Ugao"), its value now as it is shown, and its unit. */
  measure: string;
  value: string | null;
  unit: string;
  /** Colour of the axis it runs along, when it runs along one. */
  color: string | null;
  locked: boolean;
  /** What has been typed so far, replacing the value once Enter is pressed. */
  typed: string;
  /** Something typed now would count: a piece is being drawn or moved, or just was. */
  ready: boolean;
}

const IDLE: ToolStatus = { hint: "", measure: "", value: null, unit: "mm", color: null, locked: false, typed: "", ready: false };

export interface ToolStatusStore {
  get: () => ToolStatus;
  set: (next: Partial<ToolStatus>) => void;
  reset: () => void;
  subscribe: (fn: () => void) => () => void;
}

/**
 * A small store between the tools inside the 3D canvas, which change with every move of the pointer,
 * and the boxes over it, so the whole view does not render again each time.
 */
export function createToolStatus(): ToolStatusStore {
  let state = IDLE;
  const subs = new Set<() => void>();
  const put = (next: ToolStatus) => {
    if ((Object.keys(next) as (keyof ToolStatus)[]).every((k) => next[k] === state[k])) return;
    state = next;
    subs.forEach((fn) => fn());
  };
  return {
    get: () => state,
    set: (next) => put({ ...state, ...next }),
    reset: () => put(IDLE),
    subscribe: (fn) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
  };
}
