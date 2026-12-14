"use client";

import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type KeyboardEvent, type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Mesh, type Object3D, type PerspectiveCamera, Vector3 } from "three";
import { measure } from "@/lib/format";
import { isSlanted, resolveCuts, type MemberCut } from "@/lib/joints";
import { followPanels } from "@/lib/panels";
import { drawnBar } from "@/lib/sketch/draw";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { AXES, drawEnd, drawStart, grabAt, moveTo, parseMeasure, roundPoint, snapScene, unitVector, type Anchor, type DrawResult, type Eye, type Grab, type MoveResult } from "@/lib/viewer3d/infer";
import { cutGeometry, memberMatrix, profileGeometry } from "@/lib/viewer3d/profile3d";
import type { ToolStatusStore } from "@/lib/viewer3d/toolStatus";

export interface ModelToolsHandle {
  /** Offers a key press to the tool; true when it was meant for it. */
  key: (e: KeyboardEvent) => boolean;
  /** Takes the measure typed. */
  enter: () => void;
  /** Gives up the piece being drawn or the move begun; false when there was none. */
  cancel: () => boolean;
  /** A piece is being drawn or moved right now. */
  busy: () => boolean;
}

/** What is moved: pieces, or one plate of its own shape. */
interface Target {
  members: number[];
  plate: number | null;
}

/** The step begun with the first click. It belongs to the drawing it was begun on, and ends when that changes (an undo). */
type Op = { members: MemberDraft[]; panels: PanelDraft[] } & (
  | { kind: "draw"; from: Anchor }
  | { kind: "move"; from: Vec3; target: Target; plates: number[] }
);

/** The last finished step, whose measure can still be typed while the drawing stays as it left it (plates may have followed moved pieces: `panels` null). */
type Done = { members: MemberDraft[]; panels: PanelDraft[] | null; key: string } & (
  | { kind: "draw"; before: MemberDraft[]; bar: MemberDraft; dir: Vec3; chained: boolean }
  | { kind: "move"; before: MemberDraft[]; beforePanels: PanelDraft[]; target: Target; dir: Vec3 }
);

const stands = (d: Done, members: MemberDraft[], panels: PanelDraft[]) => d.members === members && (!d.panels || d.panels === panels);

type Under = { start: Anchor | null } | { end: DrawResult | null } | { grab: Grab | null } | { to: MoveResult | null } | null;

/** Direction keys, as in SketchUp: up holds the height, left the depth, right the width. */
const LOCK_KEYS: Record<string, number> = { ArrowUp: 1, ArrowLeft: 2, ArrowRight: 0 };

const FREE = "#ffd166";
const SNAPPED = "#7ddc7d";

/** Moves the pieces (or the plate) of `target` by `d`. */
function moved(members: MemberDraft[], panels: PanelDraft[], target: Target, d: Vec3): { members: MemberDraft[]; panels: PanelDraft[] } {
  const at = (p: Vec3): Vec3 => roundPoint([p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
  const set = new Set(target.members);
  return {
    members: set.size ? members.map((m, i) => (set.has(i) ? { ...m, a: at(m.a), b: at(m.b) } : m)) : members,
    panels: target.plate === null ? panels : panels.map((p, k) => (k === target.plate ? { ...p, origin: at(p.origin) } : p)),
  };
}

/**
 * The drawing tools of the 3D view, inside its canvas: a bar from click to click, and pieces moved
 * from point to point. They listen to the pointer themselves (a drag still turns the model) and
 * only this component renders again as it moves; pieces being moved are shifted in place.
 */
export function ModelTools({
  ref,
  tool,
  members,
  panels,
  byCode,
  cuts,
  bars,
  plates,
  profileCode,
  turned,
  open,
  targetOf,
  onSelect,
  onDraw,
  onMove,
  status,
}: {
  ref: Ref<ModelToolsHandle>;
  tool: "draw" | "move";
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  cuts: MemberCut[];
  /** The pieces and plates that show. */
  bars: number[];
  plates: number[];
  /** What bars are drawn with. */
  profileCode: string;
  turned: boolean;
  open: string | null;
  /** What a grabbed piece or plate takes along: the selection it is in, or its whole assembly. An `error` says why it can't be moved. */
  targetOf: (g: Grab) => Target | { error: string };
  onSelect: (t: Target) => void;
  onDraw: (next: MemberDraft[], key: string) => void;
  onMove: (next: MemberDraft[], panels: PanelDraft[], target: Target, key: string) => void;
  status: ToolStatusStore;
}) {
  const { camera, size, scene: root, invalidate } = useThree();
  const el = useThree((st) => (st.events.connected ?? st.gl.domElement) as HTMLElement);

  const [begun, setBegun] = useState<Op | null>(null);
  const op = begun && begun.members === members && begun.panels === panels && begun.kind === tool ? begun : null;
  const [under, setUnder] = useState<Under>(null);
  const [lock, setLock] = useState<{ dir: Vec3; held: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const last = useRef<Done | null>(null);
  /** Where the pointer is over the view, and where it was at the last click, in pixels. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const clicked = useRef<{ x: number; y: number } | null>(null);
  /** The pointer used last is a finger. */
  const touch = useRef(false);
  const run = useRef(0);

  const moving = op?.kind === "move" ? op : null;
  const snaps = useMemo(() => {
    const gone = new Set(moving?.target.members ?? []);
    const goneP = new Set([...(moving?.plates ?? []), ...(moving && moving.target.plate !== null ? [moving.target.plate] : [])]);
    return snapScene(
      members,
      panels,
      byCode,
      cuts,
      bars.filter((i) => !gone.has(i)),
      plates.filter((k) => !goneP.has(k)),
    );
  }, [members, panels, byCode, cuts, bars, plates, moving]);

  function eyeNow(): Eye {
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
  }

  /** What is under the pointer for the step at hand. */
  function look(at: { x: number; y: number }, step: Op | null, held: Vec3 | null): Under {
    const eye = eyeNow();
    if (tool === "draw") return step?.kind === "draw" ? { end: drawEnd(eye, snaps, at.x, at.y, step.from, held) } : { start: drawStart(eye, snaps, at.x, at.y) };
    return step?.kind === "move" ? { to: moveTo(eye, snaps, at.x, at.y, step.from, held) } : { grab: grabAt(eye, snaps, at.x, at.y) };
  }

  /** Shifts the moved pieces and plates on screen, without changing the drawing. */
  const shift = useCallback(
    (target: Target, withPlates: number[], d: Vec3) => {
      const pieces = new Set(target.members);
      const sheets = new Set(target.plate === null ? withPlates : [...withPlates, target.plate]);
      root.traverse((o: Object3D) => {
        const { pieceGroup, plateGroup } = o.userData as { pieceGroup?: number; plateGroup?: number };
        if ((pieceGroup !== undefined && pieces.has(pieceGroup)) || (plateGroup !== undefined && sheets.has(plateGroup))) o.position.set(...d);
      });
      invalidate();
    },
    [root, invalidate],
  );

  // The pieces follow the pointer, and are back in their places once the move is given up or is in the drawing.
  const to = moving && under && "to" in under ? under.to : null;
  useLayoutEffect(() => {
    if (moving) shift(moving.target, moving.plates, to?.d ?? [0, 0, 0]);
  }, [moving, to, shift]);
  useLayoutEffect(() => {
    if (!moving) return;
    return () => shift(moving.target, moving.plates, [0, 0, 0]);
  }, [moving, shift]);

  const refresh = (step: Op | null = op, held: Vec3 | null = lock?.dir ?? null) => setUnder(pointer.current ? look(pointer.current, step, held) : null);

  function begin(next: Op | null) {
    setBegun(next);
    setLock(null);
    status.set({ typed: "" });
    setUnder(null);
  }

  function cancel(): boolean {
    if (!op) return false;
    begin(null);
    return true;
  }

  function commitDraw(from: Anchor, r: DrawResult) {
    const bar: MemberDraft = {
      ...drawnBar(members, byCode, profileCode, r.a, r.b, open),
      ...(turned && { turned: true }),
      ...(r.fitA && { fitA: true }),
      ...(r.fitB && { fitB: true }),
    };
    const next = [...members, bar];
    const key = `draw3d:${++run.current}`;
    onDraw(next, key);
    // Like SketchUp's line: a bar ending in the air is drawn on from there, one ending on the model is done.
    last.current = { kind: "draw", members: next, panels, key, before: members, bar, dir: r.dir, chained: !r.snapped };
    begin(r.snapped ? null : { kind: "draw", members: next, panels, from: { p: r.b, at: r.b, label: "kraj šipke", snapped: true } });
    onSelect({ members: [members.length], plate: null });
  }

  function commitMove(step: Op & { kind: "move" }, d: Vec3) {
    const l = Math.hypot(...d);
    if (l >= 0.05) {
      const next = moved(members, panels, step.target, d);
      const key = `move3d-tool:${++run.current}`;
      onMove(next.members, next.panels, step.target, key);
      last.current = { kind: "move", members: next.members, panels: step.target.plate === null ? null : next.panels, key, before: members, beforePanels: panels, target: step.target, dir: unitVector(d) };
    }
    begin(null);
  }

  function click(at: { x: number; y: number }) {
    pointer.current = at;
    clicked.current = at;
    setNote(null);
    const now = look(at, op, lock?.dir ?? null);
    if (!now) return;
    if ("start" in now) {
      if (now.start) begin({ kind: "draw", members, panels, from: now.start });
    } else if ("end" in now) {
      if (now.end && op?.kind === "draw") commitDraw(op.from, now.end);
    } else if ("to" in now) {
      if (now.to && moving) commitMove(moving, now.to.d);
    } else if (!now.grab) {
      onSelect({ members: [], plate: null });
    } else {
      const target = targetOf(now.grab);
      if ("error" in target) {
        setNote(target.error);
        return;
      }
      onSelect(target);
      // Plates lying on the pieces go along: those that a trial move carries whole are shown moving.
      const trial: Vec3 = [137, 0, 0];
      const carried = target.members.length ? followPanels(members, moved(members, panels, target, trial).members, panels) : panels;
      const same = (p: PanelDraft, q: PanelDraft) => Math.abs(q.origin[0] - p.origin[0] - trial[0]) < 0.2 && q.u.every((c, i) => Math.abs(c - p.u[i]) < 0.2) && q.v.every((c, i) => Math.abs(c - p.v[i]) < 0.2);
      begin({ kind: "move", members, panels, from: now.grab.p, target, plates: carried.flatMap((q, k) => (q !== panels[k] && same(panels[k], q) ? [k] : [])) });
    }
  }

  /** Whether the pointer has left the spot of the last click: then a measure is for what is drawn now, not for the last piece. */
  function pointed() {
    const [p, c] = [pointer.current, clicked.current];
    return !!p && (!c || Math.hypot(p.x - c.x, p.y - c.y) > 6);
  }

  function enter() {
    const text = status.get().typed;
    const v = parseMeasure(text);
    if (v === null || Math.abs(v) < 1 || Math.abs(v) > 100_000) {
      setNote("Upiši meru u milimetrima, na primer 1200 (može i 120 cm ili 1,2 m)");
      return;
    }
    setNote(null);
    if (op?.kind === "draw" && pointed() && pointer.current) {
      const r = drawEnd(eyeNow(), snaps, pointer.current.x, pointer.current.y, op.from, lock?.dir ?? null, Math.abs(v));
      if (r) {
        clicked.current = pointer.current;
        commitDraw(op.from, r);
        return;
      }
    }
    if (moving && to && to.length >= 0.05) {
      const dir = unitVector(to.d);
      commitMove(moving, [dir[0] * v, dir[1] * v, dir[2] * v]);
      return;
    }
    const prev = last.current;
    if (!prev || !stands(prev, members, panels) || moving) {
      setNote("Prvo pomeri kursor u pravcu u kom ide, pa ukucaj meru");
      return;
    }
    // Typed right after the click: the measure of the piece just drawn, or of the move just made.
    if (prev.kind === "draw") {
      const l = Math.abs(v);
      const bar: MemberDraft = { ...prev.bar, b: roundPoint([prev.bar.a[0] + prev.dir[0] * l, prev.bar.a[1] + prev.dir[1] * l, prev.bar.a[2] + prev.dir[2] * l]) };
      delete bar.fitB;
      const next = [...prev.before, bar];
      onDraw(next, prev.key);
      last.current = { ...prev, members: next, bar };
      begin(prev.chained ? { kind: "draw", members: next, panels, from: { p: bar.b, at: bar.b, label: "kraj šipke", snapped: true } } : null);
    } else {
      const next = moved(prev.before, prev.beforePanels, prev.target, [prev.dir[0] * v, prev.dir[1] * v, prev.dir[2] * v]);
      onMove(next.members, next.panels, prev.target, prev.key);
      last.current = { ...prev, members: next.members, panels: prev.panels && next.panels };
      status.set({ typed: "" });
    }
  }

  /** Holds direction `axis`, or lets it go when it is held already. */
  function toggleLock(axis: number) {
    const dir = AXES[axis].dir;
    const next = lock && !lock.held && lock.dir.every((c, i) => c === dir[i]) ? null : { dir, held: false };
    setLock(next);
    refresh(op, next?.dir ?? null);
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
    if (op && e.key in LOCK_KEYS) {
      toggleLock(LOCK_KEYS[e.key]);
      return true;
    }
    if (op && e.key === "ArrowDown") {
      setLock(null);
      refresh(op, null);
      return true;
    }
    if (e.key === "Backspace" && (typed || op)) {
      status.set({ typed: typed.slice(0, -1) });
      return true;
    }
    if (status.get().ready && (/^[0-9.,-]$/.test(e.key) || (typed && /^[mc ]$/i.test(e.key)))) {
      status.set({ typed: typed + e.key });
      return true;
    }
    return false;
  }

  useImperativeHandle(ref, () => ({ key, enter, cancel, busy: () => !!op }));

  /** Shift holds the direction of the moment for as long as it is down. */
  function holdShift(down: boolean) {
    if (!down) {
      if (lock?.held) {
        setLock(null);
        refresh(op, null);
      }
      return;
    }
    const dir = under && "end" in under && under.end ? under.end.dir : to && to.length >= 0.05 ? unitVector(to.d) : null;
    if (op && dir && !lock) {
      setLock({ dir, held: true });
      refresh(op, dir);
    }
  }

  const act = useRef({ refresh, click, holdShift });
  useEffect(() => {
    act.current = { refresh, click, holdShift };
  });

  useEffect(() => {
    let frame = 0;
    let down: { x: number; y: number; id: number } | null = null;
    let dragging = false;
    const at = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const soon = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          act.current.refresh();
        });
    };
    const onMoveEvent = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) dragging = true;
      // While the model is being turned or pushed along, nothing is aimed at.
      if (e.buttons && dragging) return;
      touch.current = e.pointerType === "touch";
      pointer.current = at(e);
      soon();
    };
    const onDown = (e: PointerEvent) => {
      dragging = false;
      touch.current = e.pointerType === "touch";
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : e.isPrimary ? { x: e.clientX, y: e.clientY, id: -1 } : null;
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (d && d.id === e.pointerId && !dragging && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4) {
        act.current.click(at(e));
      } else if (dragging) {
        pointer.current = at(e);
        soon();
      }
      dragging = false;
    };
    const onCancel = () => {
      down = null;
      dragging = false;
    };
    const onLeave = () => {
      pointer.current = null;
      soon();
    };
    // Zooming changes what is under the pointer.
    const onWheel = (e: WheelEvent) => {
      pointer.current = at(e);
      soon();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Shift" && !e.repeat) act.current.holdShift(e.type === "keydown");
    };
    el.addEventListener("pointermove", onMoveEvent);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", onMoveEvent);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [el]);

  const start = !op && under && "start" in under ? under.start : null;
  const grab = !op && under && "grab" in under ? under.grab : null;
  const end = op?.kind === "draw" && under && "end" in under ? under.end : null;

  const value = end ? end.length : to ? to.length : null;
  const axis = end ? end.axis : to ? to.axis : null;
  useEffect(() => {
    const finger = window.matchMedia("(pointer: coarse)").matches;
    const hint =
      note ??
      (finger
        ? op
          ? "Dodirni gde ide, ili posle toga upiši meru u polje dole"
          : tool === "draw"
            ? "Dodirni gde šipka počinje · dva prsta okreću model"
            : "Dodirni deo koji pomeraš · dva prsta okreću model"
        : tool === "draw"
        ? op
          ? "Klikni gde se šipka završava, ili ukucaj dužinu pa Enter · strelice drže pravac (↑ visina, → širina, ← dubina), Shift drži trenutni · Esc prekida"
          : "Klikni gde šipka počinje: na drugoj šipki, njenom kraju ili na podu · povlačenje okreće model · Esc za kraj"
        : op
          ? "Klikni gde ta tačka ide, ili ukucaj za koliko pa Enter · strelice drže pravac (↑ visina, → širina, ← dubina), Shift drži trenutni · Esc prekida"
          : "Klikni deo koji pomeraš, baš za onu tačku kojom treba da legne na mesto · povlačenje okreće model · Esc za kraj");
    status.set({
      hint,
      measure: tool === "draw" ? "Dužina" : "Pomeraj",
      value,
      color: axis !== null ? AXES[axis].color : null,
      locked: !!lock,
      ready: !!op || (!!last.current && stands(last.current, members, panels)),
    });
  }, [status, tool, op, note, value, axis, lock, members, panels]);
  useEffect(() => () => status.reset(), [status]);

  const color = axis !== null ? AXES[axis].color : FREE;
  const line: [Vec3, Vec3] | null = end ? [end.a, end.b] : moving && to && to.length >= 0.05 ? [moving.from, to.to] : null;
  const mark = start ? { p: start.at, label: start.label, snapped: start.snapped } : grab ? { p: grab.p, label: grab.label, snapped: true } : end ? { p: end.b, label: end.label, snapped: end.snapped } : to ? { p: to.to, label: to.label, snapped: !!to.label } : null;
  // Near the right or the bottom edge the label goes to the other side of the point, to stay in view.
  const seen = mark && new Vector3(...mark.p).project(camera);
  const aside = `${seen && seen.x > 0.45 ? "-translate-x-full -ml-3" : "ml-3"} ${seen && seen.y < -0.6 ? "-translate-y-full -mt-3" : "mt-3"}`;
  const from = op?.kind === "draw" ? (end?.a ?? op.from.at) : moving ? moving.from : null;

  return (
    <>
      {end && <DrawnBar result={end} profileCode={profileCode} turned={turned} members={members} byCode={byCode} />}
      {line && <Line points={line} color={color} lineWidth={lock ? 4 : 2} depthTest={false} renderOrder={11} raycast={() => null} />}
      {from && <Dot p={from} color={FREE} />}
      {mark && (
        <>
          <Dot p={mark.p} color={mark.snapped ? SNAPPED : color} />
          <Html position={mark.p} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className={`pointer-events-none w-max rounded bg-steel-950/90 px-2 py-1 font-mono text-xs whitespace-nowrap text-steel-100 ring-1 ring-steel-600 ${aside}`}>
              {value !== null && <span className="font-semibold">{measure(value)} mm</span>}
              {value !== null && mark.label && " · "}
              <span className="text-steel-300">{mark.label}</span>
            </div>
          </Html>
        </>
      )}
    </>
  );
}

/** A dot of the same size on screen however far it is. */
function Dot({ p, color }: { p: Vec3; color: string }) {
  const dot = useRef<Mesh>(null);
  useFrame(({ camera, size }) => {
    const m = dot.current;
    if (!m) return;
    const depth = m.position.clone().sub(camera.position).dot(camera.getWorldDirection(new Vector3()));
    const perPx = (2 * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)) / size.height;
    m.scale.setScalar(Math.max(depth, 1) * perPx * 5);
  });
  return (
    <mesh ref={dot} position={p} renderOrder={12} raycast={() => null}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial color={color} depthTest={false} transparent />
    </mesh>
  );
}

/** The bar being drawn, with its real section and the cuts it will have. */
function DrawnBar({ result, profileCode, turned, members, byCode }: { result: DrawResult; profileCode: string; turned: boolean; members: MemberDraft[]; byCode: Map<string, ProfileLite> }) {
  const profile = byCode.get(profileCode);
  const base = useMemo(() => (profile ? profileGeometry(profile) : null), [profile]);
  useEffect(() => () => base?.dispose(), [base]);
  const bar = useMemo<MemberDraft>(() => ({ group: "", label: "", profileCode, a: result.a, b: result.b, fitA: result.fitA, fitB: result.fitB, turned }), [result, profileCode, turned]);
  const slanted = useMemo(() => {
    if (!base || (!result.fitA && !result.fitB)) return null;
    const cut = resolveCuts([bar, ...result.hosts.map((i) => members[i]).filter(Boolean)], byCode)[0];
    return isSlanted(cut) ? cutGeometry(base, bar.a, bar.b, cut, bar) : null;
  }, [base, bar, result, members, byCode]);
  useEffect(() => () => slanted?.dispose(), [slanted]);
  const matrix = memberMatrix(bar.a, bar.b, bar);
  if (!base || !matrix) return null;
  return (
    <mesh geometry={slanted ?? base} matrix={matrix} matrixAutoUpdate={false} raycast={() => null}>
      <meshStandardMaterial color="#ff8a3d" metalness={0.3} roughness={0.5} emissive="#ff8a3d" emissiveIntensity={0.2} transparent opacity={0.75} />
    </mesh>
  );
}
