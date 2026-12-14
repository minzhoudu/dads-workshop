import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { type Object3D, Quaternion, Vector3 } from "three";
import type { Change } from "@/lib/viewer3d/change";

/** Pieces and plates of the drawing, by index. Compared by identity, so keep it with the step it belongs to. */
export interface Parts {
  members: number[];
  plates: number[];
}

/** The groups the view draws the given pieces and plates in. */
function groupsOf(root: Object3D, parts: Parts): Object3D[] {
  const pieces = new Set(parts.members);
  const sheets = new Set(parts.plates);
  const out: Object3D[] = [];
  root.traverse((o) => {
    const { pieceGroup, plateGroup } = o.userData as { pieceGroup?: number; plateGroup?: number };
    if ((pieceGroup !== undefined && pieces.has(pieceGroup)) || (plateGroup !== undefined && sheets.has(plateGroup))) out.push(o);
  });
  return out;
}

const HOME = { p: new Vector3(), q: new Quaternion() };

function place(list: Object3D[], ch: Change | null) {
  let { p, q } = HOME;
  if (ch?.kind === "shift") p = new Vector3(...ch.d);
  else if (ch) {
    const c = new Vector3(...ch.c);
    q = new Quaternion().setFromAxisAngle(new Vector3(...ch.axis), (ch.deg * Math.PI) / 180);
    p = c.clone().sub(c.clone().applyQuaternion(q));
  }
  for (const o of list) {
    o.position.copy(p);
    o.quaternion.copy(q);
  }
}

/**
 * Shows `parts` moved or turned by `ch` without changing the drawing: the pieces on screen are
 * shifted themselves, or with `copy` stay and stand-ins are shifted. Everything is back in its place
 * once the step ends.
 */
export function usePreview(parts: Parts | null, copy: boolean, ch: Change | null) {
  const { scene, invalidate } = useThree();
  const live = useRef<Object3D[]>([]);
  useLayoutEffect(() => {
    if (!parts) return;
    const own = groupsOf(scene, parts);
    const stand = copy
      ? own.map((o) => {
          const c = o.clone();
          // Not to be taken for the piece itself.
          c.traverse((x) => (x.userData = {}));
          scene.add(c);
          return c;
        })
      : [];
    live.current = copy ? stand : own;
    return () => {
      // The stand-ins share the pieces' geometry, so there is nothing to dispose of.
      stand.forEach((c) => c.removeFromParent());
      place(own, null);
      live.current = [];
      invalidate();
    };
  }, [parts, copy, scene, invalidate]);
  useLayoutEffect(() => {
    place(live.current, ch);
    invalidate();
  }, [parts, copy, ch, invalidate]);
}

/** Hides `parts` while something is drawn in their place. */
export function useHidden(parts: Parts | null) {
  const { scene, invalidate } = useThree();
  useLayoutEffect(() => {
    if (!parts) return;
    const own = groupsOf(scene, parts);
    for (const o of own) o.visible = false;
    invalidate();
    return () => {
      for (const o of own) o.visible = true;
      invalidate();
    };
  }, [parts, scene, invalidate]);
}
