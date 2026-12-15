"use client";

import { useCallback, useState } from "react";

interface State<T> {
  past: T[];
  present: T;
  future: T[];
  /** Changes sent with the same key in a row (one drag, typing in one field) form a single undo step. */
  key: string | null;
}

const LIMIT = 200;

/** How the key of a change made while dragging begins. */
export const DRAG_KEY = "drag-";

export function useHistory<T>(initial: T) {
  const [s, setS] = useState<State<T>>({ past: [], present: initial, future: [], key: null });

  const set = useCallback(
    (next: T, mergeKey?: string) =>
      setS((cur) =>
        mergeKey && mergeKey === cur.key
          ? { ...cur, present: next }
          : { past: [...cur.past, cur.present].slice(-LIMIT), present: next, future: [], key: mergeKey ?? null },
      ),
    [],
  );

  const undo = useCallback(
    () =>
      setS((cur) =>
        cur.past.length
          ? { past: cur.past.slice(0, -1), present: cur.past[cur.past.length - 1], future: [cur.present, ...cur.future], key: null }
          : cur,
      ),
    [],
  );

  const redo = useCallback(
    () =>
      setS((cur) =>
        cur.future.length
          ? { past: [...cur.past, cur.present], present: cur.future[0], future: cur.future.slice(1), key: null }
          : cur,
      ),
    [],
  );

  const reset = useCallback((value: T) => setS({ past: [], present: value, future: [], key: null }), []);

  return { value: s.present, set, undo, redo, reset, canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
}
