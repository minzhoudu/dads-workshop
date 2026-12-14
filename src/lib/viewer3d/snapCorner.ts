import type { ThreeEvent } from "@react-three/fiber";
import { type Mesh, Vector3 } from "three";

/** How far a measuring click looks for a corner to snap to, in screen pixels. */
const SNAP_PX = 14;

/**
 * The clicked point, moved to the nearest corner of the clicked piece when one is within a few
 * pixels on screen, so a measurement can start and end exactly at an edge.
 */
export function snapToCorner(e: ThreeEvent<MouseEvent>, el: HTMLElement | null): Vector3 {
  const hit = e.point.clone();
  const mesh = e.object as Mesh;
  const pos = mesh.geometry?.getAttribute("position");
  if (!pos || !el) return hit;
  const w = el.clientWidth;
  const h = el.clientHeight;
  const toScreen = (v: Vector3) => {
    const p = v.clone().project(e.camera);
    return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
  };
  const [hx, hy] = toScreen(hit);
  let best: Vector3 | null = null;
  let bestD = SNAP_PX;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const [x, y] = toScreen(v);
    const d = Math.hypot(x - hx, y - hy);
    if (d < bestD) {
      bestD = d;
      best = v.clone();
    }
  }
  return best ?? hit;
}

