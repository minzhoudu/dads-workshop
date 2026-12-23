import { tr } from "@/lib/i18n";
import { OrbitControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { type Ref, type RefObject, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { type Camera, MOUSE, TOUCH, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { shareTouchWithPage } from "@/lib/touch";
import type { Vec3 } from "@/lib/types";

export type Preset = "iso" | "front" | "top" | "side";

/** Camera direction (from the model towards the camera) and up vector of each preset view. */
export const PRESETS: Record<Preset, { label: string; dir: Vec3; up: Vec3 }> = {
  iso: { label: "3D", dir: [0.9, 0.75, 1.25], up: [0, 1, 0] },
  // The 2D views: front looks along -Z, top looks down with -Z up the screen, side looks along +X.
  front: {
    get label() {
      return tr("Spreda");
    },
    dir: [0, 0, 1],
    up: [0, 1, 0],
  },
  top: {
    get label() {
      return tr("Odozgo");
    },
    dir: [0, 1, 0],
    up: [0, 0, -1],
  },
  side: {
    get label() {
      return tr("Sa strane");
    },
    dir: [-1, 0, 0],
    up: [0, 1, 0],
  },
};

/** What the view can do with the camera. */
export interface Rig {
  camera: Camera;
  /** Lets the pointer turn the model, or keeps it from doing so. */
  turning: (on: boolean) => void;
}

/** Keys that move the camera: forward, right and up, each -1, 0 or 1. */
const MOVE_KEYS: Record<string, [number, number, number]> = {
  ArrowUp: [1, 0, 0],
  ArrowDown: [-1, 0, 0],
  ArrowLeft: [0, -1, 0],
  ArrowRight: [0, 1, 0],
  PageUp: [0, 0, 1],
  PageDown: [0, 0, -1],
};

/**
 * Orbit controls plus camera placement. The camera moves only when asked (`fit`): a preset looks at
 * the whole model (as drawn, pulled apart or not) from the preset's direction; a fit without a
 * preset brings the given bounds into view from the current direction. On mount a remembered
 * camera (`initial`) is put back instead. Every change is reported through `onCamera`.
 */
export function CameraRig({
  fitBounds,
  fit,
  initial,
  onCamera,
  keyScope,
  rig,
}: {
  fitBounds: [Vec3, Vec3];
  /** `dir` is a direction to look from that is not a preset (square to a side of a bar). */
  fit: { key: number; preset: Preset | null; bounds: [Vec3, Vec3] | null; dir?: Vec3 };
  initial: { position: Vec3; target: Vec3; up: Vec3 } | null;
  onCamera: (c: { position: Vec3; target: Vec3; up: Vec3 }) => void;
  /** The 3D view: the movement keys act while the pointer is over it or the focus is in it. */
  keyScope: RefObject<HTMLElement | null>;
  rig: Ref<Rig>;
}) {
  const { camera, invalidate, size } = useThree();
  // The element OrbitControls listens on, as drei picks it.
  const eventTarget = useThree((st) => (st.events.connected ?? st.gl.domElement) as HTMLElement | null);
  const controls = useRef<OrbitControlsImpl>(null);

  // Kept current for the effect below without making it re-run on every resize. Declared first,
  // so it is updated before that effect runs.
  const latest = useRef({ fitBounds, size, initial, onCamera });
  useEffect(() => {
    latest.current = { fitBounds, size, initial, onCamera };
  });
  useImperativeHandle(rig, () => ({ camera, turning: (on) => controls.current && (controls.current.enabled = on) }), [camera]);

  const report = useCallback(() => {
    const t = controls.current?.target;
    if (!t) return;
    const v = (q: Vector3): Vec3 => [q.x, q.y, q.z];
    latest.current.onCamera({ position: v(camera.position), target: v(t), up: v(camera.up) });
  }, [camera]);

  useEffect(() => {
    const { fitBounds: whole, size: sz, initial: start } = latest.current;
    if (fit.key === 0 && start) {
      camera.up.set(...start.up);
      camera.position.set(...start.position);
      controls.current?.target.set(...start.target);
      camera.lookAt(...start.target);
      controls.current?.update();
      invalidate();
      return;
    }
    const [min, max] = fit.bounds ?? whole;
    let dir: Vector3;
    if (fit.preset) {
      const p = PRESETS[fit.preset];
      camera.up.set(...p.up);
      dir = new Vector3(...p.dir);
    } else if (fit.dir) {
      dir = new Vector3(...fit.dir);
      camera.up.set(...((Math.abs(fit.dir[1]) > 0.99 ? [0, 0, -fit.dir[1]] : [0, 1, 0]) as Vec3));
    } else {
      const t = controls.current?.target ?? new Vector3();
      dir = camera.position.clone().sub(t);
    }
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2, 200);
    const fov = ((camera as { fov?: number }).fov ?? 35) * (Math.PI / 180);
    const aspect = sz.width / Math.max(sz.height, 1);
    // Distance at which a sphere around the model fits the view; a sphere is generous for flat
    // frames, so the camera comes a bit closer. Square to one side the whole length lies across the
    // view, and there it needs all of that room and a little more.
    const dist = radius / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect)) / 2);
    camera.position.copy(center).add(dir.normalize().multiplyScalar(dist * (fit.dir ? 1.12 : 0.85)));
    camera.lookAt(center);
    controls.current?.target.copy(center);
    controls.current?.update();
    invalidate();
    report();
  }, [fit, camera, invalidate, report]);

  // The arrows walk the camera (and the point it turns around) over the floor, PgUp/PgDn lift it; the
  // step grows with the distance to that point, Shift goes faster. Held keys move it every frame.
  useEffect(() => {
    const el = keyScope.current;
    if (!el) return;
    const held = new Set<string>();
    let fast = false;
    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      const c = controls.current;
      if (!c || !held.size) {
        frame = 0;
        return;
      }
      // The first frame of a press moves one frame's worth, so a short tap still nudges the view.
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
      last = now;
      let f = 0;
      let r = 0;
      let u = 0;
      for (const k of held) {
        const [a, b, d] = MOVE_KEYS[k];
        f += a;
        r += b;
        u += d;
      }
      // Forward is where the camera looks, laid flat; looking straight down, it is the screen's up.
      const look = c.target.clone().sub(camera.position);
      const fwd = new Vector3(look.x, 0, look.z);
      if (fwd.lengthSq() < 1e-6 * look.lengthSq()) fwd.set(camera.up.x, 0, camera.up.z);
      if (fwd.lengthSq() < 1e-9) fwd.set(0, 0, -1);
      fwd.normalize();
      const right = fwd
        .clone()
        .cross(new Vector3(0, 1, 0))
        .normalize();
      const speed = Math.max(look.length(), 500) * 0.4 * (fast ? 3 : 1);
      const move = fwd
        .multiplyScalar(f)
        .add(right.multiplyScalar(r))
        .add(new Vector3(0, u, 0))
        .multiplyScalar(speed * dt);
      camera.position.add(move);
      c.target.add(move);
      c.update();
      invalidate();
      frame = requestAnimationFrame(step);
    };
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable=true]");
    // Listening on the window, not the view: after a click on "3D" or a preset button the focus is on
    // that button, and the keys should still move the model the pointer is over.
    const active = () => el.matches(":hover") || el.contains(document.activeElement);
    const onDown = (e: KeyboardEvent) => {
      fast = e.shiftKey;
      if (!(e.code in MOVE_KEYS) || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (!held.has(e.code) && !active()) return;
      e.preventDefault();
      held.add(e.code);
      if (!frame) {
        // The first step is taken at once: a short tap may be over before the next frame.
        last = 0;
        step(performance.now());
      }
    };
    const stop = (code?: string) => {
      if (code) held.delete(code);
      else held.clear();
      if (!held.size && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        report();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      fast = e.shiftKey;
      if (e.code in MOVE_KEYS) stop(e.code);
    };
    const onBlur = () => stop();
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      cancelAnimationFrame(frame);
    };
  }, [keyScope, camera, invalidate, report]);

  // Like the 2D drawing on a phone: one finger scrolls the page, two fingers turn and zoom the model.
  useEffect(() => {
    // OrbitControls (a child, so its effect runs first) has just set `touch-action: none` here.
    return eventTarget ? shareTouchWithPage(eventTarget) : undefined;
  }, [eventTarget]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={false}
      // The wheel zooms to what is under the pointer.
      zoomToCursor
      onEnd={report}
      mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN }}
      // One finger is left to the page; -1 matches no touch action.
      touches={{ ONE: -1 as TOUCH, TWO: TOUCH.DOLLY_ROTATE }}
    />
  );
}
