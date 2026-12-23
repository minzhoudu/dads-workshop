import { useThree } from "@react-three/fiber";
import { type KeyboardEvent, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { type PerspectiveCamera, Vector3 } from "three";
import type { MemberCut } from "@/lib/joints";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import type { Target } from "@/lib/viewer3d/change";
import { AXES, type Eye, type Guide } from "@/lib/viewer3d/infer";
import type { ToolStatusStore } from "@/lib/viewer3d/toolStatus";

export interface ModelToolsHandle {
  /** Offers a key press to the tool; true when it was meant for it. */
  key: (e: KeyboardEvent) => boolean;
  /** Takes the measure typed. */
  enter: () => void;
  /** Gives up the step begun (a bar being drawn, a move); false when there was none. */
  cancel: () => boolean;
  /** A step is begun and not finished. */
  busy: () => boolean;
}

/** What every tool gets from the view. */
export interface ToolProps {
  ref: Ref<ModelToolsHandle>;
  status: ToolStatusStore;
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  cuts: MemberCut[];
  /** The pieces and plates that show. */
  bars: number[];
  plates: number[];
  guides: Guide[];
  /** The open assembly: what is drawn in it belongs to it. */
  open: string | null;
  selection: Target;
  onSelect: (t: Target) => void;
  /** Puts a changed drawing in place; steps with the same key are one undo step. */
  onEdit: (members: MemberDraft[], panels: PanelDraft[], key: string) => void;
}

/** A point over the view, in pixels from its top left. */
export interface At {
  x: number;
  y: number;
}

/** Arrow keys and the axis each stands for: up the height, left the depth, right the width. */
const AXIS_KEYS: Record<string, number> = { ArrowUp: 1, ArrowLeft: 2, ArrowRight: 0 };

/** How far the pointer may slip during a click, px. */
const SLIP = 4;

interface Spec<U> {
  ref: Ref<ModelToolsHandle>;
  status: ToolStatusStore;
  /** The step begun; null before the first click. A new one is looked at afresh. */
  step: unknown;
  /** Anything else that changes what the pointer means (the points to snap to, an option), compared by identity. */
  watch?: unknown;
  /** What is under the pointer; `held` is the direction held. */
  look: (eye: Eye, at: At, held: Vec3 | null) => U | null;
  click: (eye: Eye, at: At, held: Vec3 | null) => void;
  /** Takes what was typed; returns what is wrong with it, if anything. `pointed` tells that the pointer has left the last click. Without it nothing can be typed. */
  enter?: (text: string, eye: Eye, pointed: At | null, held: Vec3 | null) => string | null;
  cancel: () => void;
  /** The direction of the moment, for Shift to hold. Without it the tool holds no directions. */
  direction?: (under: U | null) => Vec3 | null;
  /** An arrow key picked an axis (null lets it go), for tools that choose a plane instead of a direction. */
  onAxis?: (axis: number | null) => void;
  /** Ctrl was tapped. */
  onCtrl?: () => void;
  /** Whether a finished step can still be changed by typing. */
  canRetype?: () => boolean;
  /** The line of help: what to do next. */
  hint: () => string;
  /** The name of the measure and its unit, mm unless given; `live` is the measure of what is under the pointer. */
  measure: string;
  unit?: string;
  live?: (under: U | null) => { value: string; color: string | null } | null;
}

/**
 * The common part of the 3D tools: where the pointer is and what is under it, clicks (a drag still
 * turns the model), held directions and typed measures. Only the tool renders again as the pointer moves.
 */
export function useTool<U>(spec: Spec<U>) {
  const { status, step } = spec;
  const { camera, size } = useThree();
  const el = useThree((st) => (st.events.connected ?? st.gl.domElement) as HTMLElement);
  const [under, setUnder] = useState<U | null>(null);
  const [lock, setLock] = useState<{ dir: Vec3; held: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Where the pointer is over the view, and where it was at the last click. */
  const pointer = useRef<At | null>(null);
  const clicked = useRef<At | null>(null);
  /** The pointer used last is a finger. */
  const touch = useRef(false);

  const eyeNow = (): Eye => {
    const cam = camera as PerspectiveCamera;
    cam.updateMatrixWorld();
    const look = cam.getWorldDirection(new Vector3());
    const o = cam.position;
    const perPx = (2 * Math.tan((cam.fov * Math.PI) / 360)) / size.height;
    const depth = (p: Vec3) => (p[0] - o.x) * look.x + (p[1] - o.y) * look.y + (p[2] - o.z) * look.z;
    return {
      toScreen: (p) => {
        if (depth(p) <= cam.near) return null;
        const v = new Vector3(...p).project(cam);
        return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height];
      },
      ray: (x, y) => {
        const v = new Vector3((x / size.width) * 2 - 1, 1 - (y / size.height) * 2, 0.5).unproject(cam).sub(o).normalize();
        return { o: [o.x, o.y, o.z], d: [v.x, v.y, v.z] };
      },
      mmPerPx: (p) => Math.max(depth(p), cam.near) * perPx,
      look: [look.x, look.y, look.z],
      reach: touch.current ? 2 : 1,
    };
  };

  const held = lock?.dir ?? null;

  /** Starts the next step (or none) with nothing held or typed. */
  const clear = useCallback(() => {
    setLock(null);
    setUnder(null);
    status.set({ typed: "" });
  }, [status]);

  function cancel(): boolean {
    if (!step) return false;
    clear();
    spec.cancel();
    return true;
  }

  function enter() {
    // Typed right after a click, with the pointer still there, it is about what that click finished.
    const [p, c] = [pointer.current, clicked.current];
    const pointed = p && (!c || Math.hypot(p.x - c.x, p.y - c.y) > 6) ? p : null;
    const wrong = spec.enter?.(status.get().typed, eyeNow(), pointed, held);
    setNote(wrong ?? null);
    if (wrong) return;
    clicked.current = p;
    status.set({ typed: "" });
  }

  function key(e: KeyboardEvent): boolean {
    const typed = status.get().typed;
    if (e.key === "Enter") {
      if (!typed) return false;
      enter();
      return true;
    }
    if (e.key === "Escape") {
      setNote(null);
      if (typed) status.set({ typed: "" });
      else return cancel();
      return true;
    }
    // In the measure box itself the keys do their usual work.
    if ((e.target as HTMLElement).tagName === "INPUT") return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return e.key.toLowerCase() === "z" && cancel();
    if (e.key in AXIS_KEYS || e.key === "ArrowDown") {
      const axis = AXIS_KEYS[e.key] ?? null;
      if (spec.onAxis) {
        spec.onAxis(axis);
        return true;
      }
      if (spec.direction && step) {
        const dir = axis === null ? null : AXES[axis].dir;
        setLock(dir && !(lock && !lock.held && lock.dir === dir) ? { dir, held: false } : null);
        return true;
      }
    }
    if (e.key === "Backspace" && (typed || step)) {
      status.set({ typed: typed.slice(0, -1) });
      return true;
    }
    if (status.get().ready && (/^[0-9.,+\-x*/]$/i.test(e.key) || (typed && /^[mcinft ;×°"']$/i.test(e.key)))) {
      status.set({ typed: typed + e.key });
      return true;
    }
    return false;
  }

  useImperativeHandle(spec.ref, () => ({ key, enter, cancel, busy: () => !!step }));

  const act = useRef({
    refresh: () => {},
    click: (_at: At) => void _at,
    shift: (_down: boolean) => void _down,
    ctrl: () => {},
  });
  useEffect(() => {
    act.current = {
      refresh: () => setUnder(pointer.current ? spec.look(eyeNow(), pointer.current, held) : null),
      click: (at) => {
        pointer.current = at;
        clicked.current = at;
        setNote(null);
        spec.click(eyeNow(), at, held);
      },
      // Shift holds the direction of the moment for as long as it is down.
      shift: (down) => {
        if (!down) {
          if (lock?.held) setLock(null);
          return;
        }
        const dir = !lock && step ? spec.direction?.(under) : null;
        if (dir) setLock({ dir, held: true });
      },
      ctrl: () => spec.onCtrl?.(),
    };
    const now = spec.live?.(under);
    status.set({
      measure: spec.measure,
      unit: spec.unit ?? "mm",
      value: now?.value ?? null,
      color: now?.color ?? null,
      hint: note ?? spec.hint(),
      locked: !!lock,
      ready: !!spec.enter && (!!step || !!spec.canRetype?.()),
    });
  });
  useEffect(() => () => status.reset(), [status]);

  const soon = useRef(() => {});
  useEffect(() => {
    let frame = 0;
    let down: { x: number; y: number; id: number } | null = null;
    let dragging = false;
    const at = (e: PointerEvent | WheelEvent): At => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    soon.current = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        act.current.refresh();
      });
    };
    const onMove = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > SLIP) dragging = true;
      // While the model is being turned or pushed along, nothing is aimed at.
      if (e.buttons && dragging) return;
      touch.current = e.pointerType === "touch";
      pointer.current = at(e);
      soon.current();
    };
    const onDown = (e: PointerEvent) => {
      dragging = false;
      touch.current = e.pointerType === "touch";
      down = e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.button === 0 ? e.pointerId : -1 } : null;
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (d && d.id === e.pointerId && !dragging && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= SLIP) {
        act.current.click(at(e));
      } else if (dragging) {
        pointer.current = at(e);
        soon.current();
      }
      dragging = false;
    };
    const onCancel = () => {
      down = null;
      dragging = false;
    };
    const onLeave = () => {
      pointer.current = null;
      soon.current();
    };
    // Zooming changes what is under the pointer.
    const onWheel = (e: WheelEvent) => {
      pointer.current = at(e);
      soon.current();
    };
    /** Ctrl counts as a tap until another key comes with it: then it was a shortcut, and the tap is taken back. */
    let tapped = false;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.repeat) return;
      const isDown = e.type === "keydown";
      if (e.key === "Shift") act.current.shift(isDown);
      if (e.key === "Control") {
        const focus = document.activeElement;
        if (isDown && focus && focus !== document.body && focus.contains(el)) {
          tapped = true;
          act.current.ctrl();
        } else tapped = false;
      } else if (isDown && tapped && e.key !== "Shift") {
        tapped = false;
        act.current.ctrl();
      }
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      soon.current = () => {};
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [el]);

  // A new step, a held direction or another option: the same pointer means something else.
  useEffect(() => soon.current(), [step, lock, spec.watch]);

  return { under, held, setNote, clear };
}

/** On a touch screen there are no keys, so the help speaks of taps. */
export const onTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
