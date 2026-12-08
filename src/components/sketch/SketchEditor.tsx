"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { DimH, DimV } from "@/components/blueprint/dims";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance, faceSize } from "@/lib/geometry";
import { number } from "@/lib/format";
import { getClipboard, nextPasteNumber, setClipboard } from "@/lib/sketch/clipboard";
import { boundsOf, translate } from "@/lib/sketch/ops";
import { grid, polar, segments, snapPoint, snapToPoints, type Seg, type Snap } from "@/lib/sketch/snap";
import {
  angleOf,
  dist2,
  getView,
  pointAt,
  project,
  roundP,
  roundVec,
  unproject,
  VIEWS,
  worldDelta,
  type P2,
  type ViewDef,
  type ViewKey,
} from "@/lib/sketch/views";
import type { MemberDraft, ProfileLite } from "@/lib/types";
import { AddPieceDialog } from "./AddPieceDialog";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { SelectionPanel } from "./SelectionPanel";

/** Grid and length rounding, in mm. */
const STEP = 10;
const SNAP_PX = 12;
const DRAG_PX = 4;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Drag =
  | { kind: "pan"; startX: number; startY: number; moved: boolean; startVb: Box; tap: "clear" | "none" }
  | { kind: "draw"; startX: number; startY: number; moved: boolean; startP: P2; depth: number }
  | { kind: "end"; startX: number; startY: number; moved: boolean; i: number; end: "a" | "b"; fixed: P2; start: MemberDraft[]; key: string }
  | { kind: "move"; startX: number; startY: number; moved: boolean; indices: number[]; startP: P2; start: MemberDraft[]; key: string; tap: number }
  | { kind: "pinch"; lastDist: number; lastMid: P2 };

export interface SketchEditorProps {
  members: MemberDraft[];
  profiles: ProfileLite[];
  memberPos: number[];
  highlight: number | null;
  onHighlight: (pos: number | null) => void;
  selected: number[];
  onSelect: (sel: number[]) => void;
  editing: boolean;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onStartEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  saveLabel: string;
  editHint?: string;
}

function fitBox(view: ViewDef, members: MemberDraft[], byCode: Map<string, ProfileLite>): Box {
  if (!members.length) return { x: -300, y: view.flipV ? -2100 : -300, w: 3200, h: 2400 };
  const b = boundsOf(view, members, byCode);
  const w = Math.max(b.maxX - b.minX, 400);
  const h = Math.max(b.maxY - b.minY, 300);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const m = Math.max(w, h) * 0.14 + 40;
  return { x: cx - w / 2 - m, y: cy - h / 2 - m, w: w + 2 * m, h: h + 2 * m };
}

function zoomBox(v: Box, c: P2, f: number): Box {
  const w = Math.min(Math.max(v.w * f, 60), 200000);
  const k = w / v.w;
  return { x: c[0] - (c[0] - v.x) * k, y: c[1] - (c[1] - v.y) * k, w, h: v.h * k };
}

const GRID_STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];

let keySeq = 0;
const nextKey = () => `sketch-${++keySeq}`;

const PASTE_OFFSET = 100;

/** Arrow key → screen direction (SVG y grows downward). */
const ARROWS: Record<string, P2> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function SketchEditor(props: SketchEditorProps) {
  const { members, profiles, memberPos, highlight, onHighlight, editing, onChange } = props;
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const sel = props.selected.filter((i) => i < members.length);
  const selSet = new Set(sel);

  const [viewKey, setViewKey] = useState<ViewKey>("front");
  const view = getView(viewKey);
  const [vb, setVb] = useState<Box>(() => fitBox(view, members, byCode));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [coarse, setCoarse] = useState(false);
  const [tool, setTool] = useState<"select" | "draw">("select");
  const [snapOn, setSnapOn] = useState(true);
  const [drawProfile, setDrawProfile] = useState(
    () => members[members.length - 1]?.profileCode ?? profiles.find((p) => p.code === "KV-40x40x1.8")?.code ?? profiles[0]?.code ?? "",
  );
  const [drawStart, setDrawStart] = useState<{ p: P2; depth: number } | null>(null);
  const [cursor, setCursor] = useState<P2 | null>(null);
  const [hint, setHint] = useState<Snap | null>(null);
  const [live, setLive] = useState<{ p: P2; text: string } | null>(null);
  const [clipCount, setClipCount] = useState(() => getClipboard().length);
  const [menu, setMenu] = useState<{ x: number; y: number; p: P2; onMember: boolean } | null>(null);
  const [addAt, setAddAt] = useState<{ p: P2; depth: number } | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, P2>());
  /** Last mouse position over the drawing (view coordinates), where Ctrl+V pastes. */
  const hoverP = useRef<P2 | null>(null);
  const uid = useId().replace(/:/g, "");

  const pxSize = size.w > 0 && size.h > 0 ? Math.max(vb.w / size.w, vb.h / size.h) : vb.w / 800;
  const tol = SNAP_PX * pxSize;
  const drawing = editing && tool === "draw";

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const mq = window.matchMedia("(pointer: coarse)");
    setCoarse(mq.matches);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const ctm = el.getScreenCTM();
      if (!ctm) return;
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const c: P2 = [pt.x, pt.y];
      const f = Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.002);
      setVb((v) => zoomBox(v, c, f));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Leaving edit mode drops the drawing tool, so view mode can never add pieces.
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (!editing) {
      setTool("select");
      setDrawStart(null);
      setCursor(null);
    }
  }

  function toSvg(clientX: number, clientY: number): P2 {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return [0, 0];
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [pt.x, pt.y];
  }

  function switchView(k: ViewKey) {
    setViewKey(k);
    setVb(fitBox(getView(k), members, byCode));
    setDrawStart(null);
  }

  const fit = () => setVb(fitBox(view, members, byCode));
  const zoomCenter = (f: number) => setVb((v) => zoomBox(v, [v.x + v.w / 2, v.y + v.h / 2], f));

  const allSegs = (exclude?: Set<number>): Seg[] => segments(view, members, exclude);

  function defaultDepth(): number {
    const m = members[sel[0]] ?? members[members.length - 1];
    return m ? m.a[view.depth] : 0;
  }

  /** Where a drawing click lands: on another piece, else on the angle/length grid. */
  function drawTarget(raw: P2, from: P2 | null, free: boolean): { p: P2; snap: Snap | null } {
    if (free) return { p: roundP(raw), snap: null };
    const s = snapPoint(raw, allSegs(), tol);
    if (s) return { p: s.p, snap: s };
    return { p: from ? polar(from, raw, STEP) : grid(raw, STEP), snap: null };
  }

  function liveText(a: P2, b: P2, len3d?: number) {
    return `${number(Math.round(len3d ?? dist2(a, b)))} mm · ${number(angleOf(a, b))}°`;
  }

  /** Adds the bar drawn by press–drag–release; a press without dragging adds nothing. */
  function finishDraw(start: P2, depth: number, end: P2) {
    if (dist2(start, end) < 1) return;
    const group = members[sel[0]]?.group ?? members[members.length - 1]?.group ?? "Delovi";
    const m: MemberDraft = {
      group,
      label: `Šipka ${members.length + 1}`,
      profileCode: drawProfile,
      a: roundVec(pointAt(view, start, depth)),
      b: roundVec(pointAt(view, end, depth)),
    };
    onChange([...members, m]);
    props.onSelect([members.length]);
  }

  // ---- clipboard ----
  function copySelection() {
    if (!sel.length) return;
    setClipboard(sel.map((i) => members[i]));
    setClipCount(sel.length);
  }

  /** Adds copies of `pieces`, moved so their center lands on `at` (or offset from the originals), and selects them. */
  function placeCopies(pieces: MemberDraft[], at: P2 | null, offsetSteps: number) {
    if (!pieces.length) return;
    let delta: P2;
    if (at) {
      const b = boundsOf(view, pieces, byCode);
      delta = grid([at[0] - (b.minX + b.maxX) / 2, at[1] - (b.minY + b.maxY) / 2], STEP);
    } else {
      delta = [PASTE_OFFSET * offsetSteps, PASTE_OFFSET * offsetSteps];
    }
    const d = worldDelta(view, delta);
    const start = members.length;
    onChange([...members, ...pieces.map((m) => translate(m, d))]);
    props.onSelect(pieces.map((_, k) => start + k));
  }

  function paste(at: P2 | null) {
    const items = getClipboard();
    if (!editing || !items.length) return;
    placeCopies(items, at, nextPasteNumber());
  }

  function cutSelection() {
    if (!editing || !sel.length) return;
    copySelection();
    deleteSelected();
  }

  function duplicateSelection() {
    if (!editing || !sel.length) return;
    placeCopies(
      sel.map((i) => members[i]),
      null,
      1,
    );
  }

  function selectGroupOf(i: number) {
    const group = members[i]?.group;
    if (group != null) props.onSelect(members.flatMap((m, j) => (m.group === group ? [j] : [])));
  }

  function openAddDialog(at: P2 | null) {
    let p: P2;
    if (at) {
      const s = snapPoint(at, allSegs(), tol);
      p = s ? s.p : grid(at, STEP);
    } else {
      const m = sel.length === 1 ? members[sel[0]] : null;
      p = m ? project(view, m.b) : grid([vb.x + vb.w / 2, vb.y + vb.h / 2], 100);
    }
    setAddAt({ p, depth: defaultDepth() });
  }

  function onContextMenu(e: ReactMouseEvent<SVGSVGElement>) {
    e.preventDefault();
    // A long press on a touch screen also lands here: drop whatever drag it started.
    if (drag.current?.kind === "draw") cancelDraw();
    drag.current = null;
    pointers.current.clear();
    const el = (e.target as Element).closest("[data-member]");
    const attr = el?.getAttribute("data-member");
    if (attr != null) {
      const i = Number(attr);
      if (!selSet.has(i)) props.onSelect([i]);
    }
    setMenu({ x: e.clientX, y: e.clientY, p: toSvg(e.clientX, e.clientY), onMember: attr != null });
  }

  function menuItems(m: { p: P2; onMember: boolean }): MenuItem[] {
    // The right-clicked piece was just selected, but `sel` may still be from before that click.
    const el = m.onMember;
    const hasSel = el || sel.length > 0;
    const groupOf = sel.length ? members[sel[0]]?.group : undefined;
    if (!editing) {
      return [
        { label: "Kopiraj", shortcut: "Ctrl+C", disabled: !hasSel, onClick: copySelection },
        ...(groupOf ? [{ label: `Izaberi celu grupu „${groupOf}“`, onClick: () => selectGroupOf(sel[0]) }] : []),
        { label: "Izaberi sve", shortcut: "Ctrl+A", onClick: () => props.onSelect(members.map((_, i) => i)) },
        { label: "Uklopi prikaz", onClick: fit },
        "separator",
        { label: "✎ Uredi crtež", onClick: props.onStartEdit },
      ];
    }
    const pasteLabel = clipCount > 1 ? `Nalepi ovde (${clipCount} dela)` : "Nalepi ovde";
    if (!el) {
      return [
        { label: pasteLabel, shortcut: "Ctrl+V", disabled: !clipCount, onClick: () => paste(m.p) },
        { label: "Dodaj deo ovde…", onClick: () => openAddDialog(m.p) },
        "separator",
        { label: "Izaberi sve", shortcut: "Ctrl+A", onClick: () => props.onSelect(members.map((_, i) => i)) },
        { label: "Uklopi prikaz", onClick: fit },
      ];
    }
    return [
      { label: "Kopiraj", shortcut: "Ctrl+C", onClick: copySelection },
      { label: "Iseci", shortcut: "Ctrl+X", onClick: cutSelection },
      { label: pasteLabel, shortcut: "Ctrl+V", disabled: !clipCount, onClick: () => paste(m.p) },
      { label: "Dupliraj", shortcut: "Ctrl+D", onClick: duplicateSelection },
      "separator",
      { label: "Dodaj deo ovde…", onClick: () => openAddDialog(m.p) },
      ...(groupOf ? [{ label: `Izaberi celu grupu „${groupOf}“`, onClick: () => selectGroupOf(sel[0]) }] : []),
      "separator",
      { label: sel.length > 1 ? `Ukloni (${sel.length})` : "Ukloni", shortcut: "Del", danger: true, onClick: deleteSelected },
    ];
  }

  function cancelDraw() {
    if (drag.current?.kind === "draw") drag.current = null;
    setDrawStart(null);
    setLive(null);
    setHint(null);
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    wrapRef.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size >= 2) {
      // A second finger means zoom/pan, so a bar that was being drawn is dropped.
      if (drag.current?.kind === "draw") cancelDraw();
      const [p1, p2] = [...pointers.current.values()];
      drag.current = { kind: "pinch", lastDist: dist2(p1, p2), lastMid: [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] };
      return;
    }
    const base = { startX: e.clientX, startY: e.clientY, moved: false };
    if (drawing) {
      const t = drawTarget(toSvg(e.clientX, e.clientY), null, !snapOn || e.shiftKey);
      const depth = defaultDepth();
      drag.current = { kind: "draw", ...base, startP: t.p, depth };
      setDrawStart({ p: t.p, depth });
      setCursor(t.p);
      setHint(t.snap);
      setLive(null);
      return;
    }
    const el = (e.target as Element).closest("[data-handle],[data-member]");
    const handle = el?.getAttribute("data-handle");
    const memberAttr = el?.getAttribute("data-member");

    if (!drawing && editing && handle) {
      const [i, end] = handle.split(":") as [string, "a" | "b"];
      const idx = Number(i);
      const m = members[idx];
      drag.current = { kind: "end", ...base, i: idx, end, fixed: project(view, m[end === "a" ? "b" : "a"]), start: members, key: nextKey() };
      return;
    }
    if (!drawing && memberAttr != null) {
      const i = Number(memberAttr);
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        props.onSelect(selSet.has(i) ? sel.filter((j) => j !== i) : [...sel, i]);
        drag.current = null;
        return;
      }
      const indices = selSet.has(i) ? sel : [i];
      if (!selSet.has(i)) props.onSelect([i]);
      drag.current = editing
        ? { kind: "move", ...base, indices, startP: toSvg(e.clientX, e.clientY), start: members, key: nextKey(), tap: i }
        : { kind: "pan", ...base, startVb: vb, tap: "none" };
      return;
    }
    drag.current = { kind: "pan", ...base, startVb: vb, tap: "clear" };
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (e.pointerType === "mouse") hoverP.current = toSvg(e.clientX, e.clientY);
    const d = drag.current;
    const free = !snapOn || e.shiftKey;

    if (d?.kind === "draw") {
      const t = drawTarget(toSvg(e.clientX, e.clientY), d.startP, free);
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) >= DRAG_PX) d.moved = true;
      setCursor(t.p);
      setHint(t.snap);
      setLive(d.moved ? { p: t.p, text: liveText(d.startP, t.p) } : null);
      return;
    }

    if (!d || (d.kind !== "pinch" && !d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_PX)) {
      if (drawing && e.pointerType === "mouse") {
        // Hovering: show where the bar would start.
        const t = drawTarget(toSvg(e.clientX, e.clientY), null, free);
        setCursor(t.p);
        setHint(t.snap);
      } else if (!d) {
        const el = (e.target as Element).closest("[data-member]");
        const attr = el?.getAttribute("data-member");
        const pos = attr != null ? (memberPos[Number(attr)] ?? null) : null;
        if (pos !== highlight) onHighlight(pos);
      }
      return;
    }

    if (d.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [p1, p2] = [...pointers.current.values()];
      const dist = dist2(p1, p2);
      const mid: P2 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
      const c = toSvg(mid[0], mid[1]);
      const f = dist > 0 ? d.lastDist / dist : 1;
      const dx = (mid[0] - d.lastMid[0]) * pxSize;
      const dy = (mid[1] - d.lastMid[1]) * pxSize;
      setVb((v) => {
        const z = zoomBox(v, c, f);
        return { ...z, x: z.x - dx, y: z.y - dy };
      });
      d.lastDist = dist;
      d.lastMid = mid;
      return;
    }

    d.moved = true;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;

    if (d.kind === "pan") {
      setVb({ ...d.startVb, x: d.startVb.x - dx * pxSize, y: d.startVb.y - dy * pxSize });
      return;
    }

    const p = toSvg(e.clientX, e.clientY);
    if (d.kind === "end") {
      const segs = segments(view, d.start, new Set([d.i]));
      let target: P2;
      let snap: Snap | null = null;
      if (free) target = roundP(p);
      else {
        snap = snapPoint(p, segs, tol);
        target = snap ? snap.p : polar(d.fixed, p, STEP);
      }
      const m = d.start[d.i];
      const updated = { ...m, [d.end]: roundVec(unproject(view, target, m[d.end])) };
      onChange(
        d.start.map((x, j) => (j === d.i ? updated : x)),
        d.key,
      );
      setHint(snap);
      const a2 = d.end === "a" ? target : d.fixed;
      const b2 = d.end === "a" ? d.fixed : target;
      setLive({ p: target, text: liveText(a2, b2, distance(updated.a, updated.b)) });
      return;
    }

    // Moving the selection: an end that comes near another piece's end or middle snaps onto it.
    const moving = new Set(d.indices);
    let delta: P2 = [p[0] - d.startP[0], p[1] - d.startP[1]];
    let snap: Snap | null = null;
    if (free) delta = roundP(delta);
    else {
      const segs = segments(view, d.start, moving);
      let best = Infinity;
      for (const i of d.indices) {
        for (const q of [project(view, d.start[i].a), project(view, d.start[i].b)]) {
          const s = snapToPoints([q[0] + delta[0], q[1] + delta[1]], segs, tol);
          if (s) {
            const dd = dist2(s.p, [q[0] + delta[0], q[1] + delta[1]]);
            if (dd < best) {
              best = dd;
              snap = s;
              delta = [s.p[0] - q[0], s.p[1] - q[1]];
            }
          }
        }
      }
      if (!snap) delta = grid(delta, STEP);
    }
    const wd = worldDelta(view, delta);
    onChange(
      d.start.map((m, j) => (moving.has(j) ? translate(m, wd) : m)),
      d.key,
    );
    setHint(snap);
    setLive({ p, text: `pomeraj → ${number(delta[0])}  ↑ ${number(-delta[1])} mm` });
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pinch") {
      if (pointers.current.size === 0) drag.current = null;
      return;
    }
    drag.current = null;
    setHint(null);
    setLive(null);
    if (d.kind === "draw") {
      setDrawStart(null);
      if (d.moved && e.type !== "pointercancel") {
        finishDraw(d.startP, d.depth, drawTarget(toSvg(e.clientX, e.clientY), d.startP, !snapOn || e.shiftKey).p);
      }
      return;
    }
    if (d.moved || e.type === "pointercancel") return;
    if (d.kind === "pan") {
      if (d.tap === "clear") props.onSelect([]);
    } else if (d.kind === "move" && sel.length > 1) {
      props.onSelect([d.tap]);
    }
  }

  function deleteSelected() {
    if (!editing || !sel.length) return;
    onChange(members.filter((_, i) => !selSet.has(i)));
    props.onSelect([]);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") {
      if (drawStart) cancelDraw();
      else if (tool === "draw") setTool("select");
      else props.onSelect([]);
      setLive(null);
      setHint(null);
      return;
    }
    const key = e.key.toLowerCase();
    if (mod && key === "a") {
      e.preventDefault();
      props.onSelect(members.map((_, i) => i));
      return;
    }
    // Copying is harmless, so it works in view mode too (e.g. to paste into another project).
    if (mod && key === "c") {
      e.preventDefault();
      copySelection();
      return;
    }
    if (!editing) return;
    if (mod && key === "x") {
      e.preventDefault();
      cutSelection();
    } else if (mod && key === "v") {
      e.preventDefault();
      paste(hoverP.current);
    } else if (mod && key === "d") {
      e.preventDefault();
      duplicateSelection();
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) props.onRedo();
      else props.onUndo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      props.onRedo();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelected();
    } else if (e.key in ARROWS && sel.length) {
      e.preventDefault();
      // 10 mm per press; Shift for fine 1 mm steps, Ctrl for 100 mm jumps.
      const step = e.shiftKey ? 1 : mod ? 100 : 10;
      const [dx, dy] = ARROWS[e.key];
      const wd = worldDelta(view, [dx * step, dy * step]);
      // One undo step per run of presses on the same selection.
      onChange(
        members.map((m, i) => (selSet.has(i) ? translate(m, wd) : m)),
        `nudge:${view.key}:${sel.join(",")}`,
      );
    }
  }

  // ---- drawing ----
  const shapes = members
    .map((m, i) => {
      const profile = byCode.get(m.profileCode);
      if (!profile) return null;
      const t = faceSize(profile);
      const a = project(view, m.a);
      const b = project(view, m.b);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2d = Math.hypot(dx, dy);
      const depth = (m.a[view.depth] + m.b[view.depth]) / 2;
      const round = profile.kind === "round_tube" || profile.kind === "round_bar";
      let points: P2[];
      if (len2d < 0.5) {
        const h = t / 2;
        points = [
          [a[0] - h, a[1] - h],
          [a[0] + h, a[1] - h],
          [a[0] + h, a[1] + h],
          [a[0] - h, a[1] + h],
        ];
      } else {
        const nx = (-dy / len2d) * (t / 2);
        const ny = (dx / len2d) * (t / 2);
        points = [
          [a[0] + nx, a[1] + ny],
          [b[0] + nx, b[1] + ny],
          [b[0] - nx, b[1] - ny],
          [a[0] - nx, a[1] - ny],
        ];
      }
      return { i, m, a, b, t, len2d, depth, round, points };
    })
    .filter((s) => s !== null)
    .sort((s1, s2) => s1.depth - s2.depth);

  const minorStep = GRID_STEPS.find((s) => s / pxSize >= 14) ?? 10000;
  const majorStep = minorStep * 5;
  const fs = 11.5 * pxSize;
  const bounds = members.length ? boundsOf(view, members, byCode) : null;
  const handleR = (coarse ? 11 : 7) * pxSize;
  const single = sel.length === 1 ? shapes.find((s) => s.i === sel[0]) : undefined;

  return (
    <div ref={wrapRef} tabIndex={-1} onKeyDown={onKeyDown} className="outline-none">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Segmented
          value={viewKey}
          onChange={switchView}
          options={VIEWS.map((v) => ({ value: v.key, label: v.short }))}
        />
        {editing && (
          <>
            <Segmented
              value={tool}
              onChange={(t) => {
                setTool(t);
                setDrawStart(null);
                setCursor(null);
                setLive(null);
                setHint(null);
              }}
              options={[
                { value: "select", label: "↖ Izbor" },
                { value: "draw", label: "✏ Crtaj" },
              ]}
            />
            <button
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${snapOn ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-400"}`}
              onClick={() => setSnapOn(!snapOn)}
              title="Lepljenje za krajeve i sredine drugih delova, prave uglove i okrugle mere. Shift privremeno isključuje."
            >
              🧲 Lepljenje {snapOn ? "uklj." : "isklj."}
            </button>
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400"
              onClick={() => openAddDialog(null)}
              title="Dodaj deo unosom mera (i desni klik na crtež → Dodaj deo ovde)"
            >
              + Dodaj deo
            </button>
            <div className="flex">
              <IconBtn label="Poništi (Ctrl+Z)" disabled={!props.canUndo} onClick={props.onUndo}>
                ↶
              </IconBtn>
              <IconBtn label="Vrati (Ctrl+Y)" disabled={!props.canRedo} onClick={props.onRedo}>
                ↷
              </IconBtn>
            </div>
          </>
        )}
        <div className="flex">
          <IconBtn label="Umanji" onClick={() => zoomCenter(1.25)}>
            −
          </IconBtn>
          <IconBtn label="Uvećaj" onClick={() => zoomCenter(0.8)}>
            +
          </IconBtn>
          <IconBtn label="Uklopi ceo crtež" onClick={fit}>
            ⤢
          </IconBtn>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <span className="rounded-full bg-spark-500/15 px-2.5 py-1 text-xs font-semibold text-spark-300">Režim uređivanja</span>
              <button className="btn btn-ghost" onClick={props.onCancel} disabled={props.saving}>
                Otkaži
              </button>
              <button className="btn btn-primary" onClick={props.onSave} disabled={props.saving}>
                {props.saving ? "Čuvam…" : props.saveLabel}
              </button>
            </>
          ) : (
            <button className="btn btn-ghost" onClick={props.onStartEdit} title={props.editHint}>
              ✎ Uredi crtež
            </button>
          )}
        </div>
      </div>

      {drawing && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-steel-850 px-3 py-2 text-xs text-steel-300">
          <span className="w-56">
            <ProfileSelect profiles={profiles} value={drawProfile} onChange={setDrawProfile} className="input py-1 text-xs" />
          </span>
          <span>
            {drawStart
              ? "Vuci do kraja šipke i pusti. Esc odustaje."
              : "Pritisni na početak šipke, drži i vuci do kraja, pa pusti. Najbolje kreni od kraja ili sredine postojećeg dela."}
          </span>
        </div>
      )}

      <div
        className={`relative overflow-hidden rounded-lg bg-[#0c3a66] ${editing ? "ring-2 ring-spark-500/70" : "ring-1 ring-sky-200/10"}`}
        style={{ height: "min(68vh, 560px)" }}
      >
        <svg
          ref={svgRef}
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
          className="block h-full w-full touch-none select-none"
          style={{ cursor: drawing ? "crosshair" : "grab", fontFamily: "var(--font-geist-mono), monospace" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={onContextMenu}
          onPointerLeave={() => {
            hoverP.current = null;
            if (!drag.current) {
              setCursor(null);
              if (drawing) setHint(null);
              if (highlight !== null) onHighlight(null);
            }
          }}
        >
          <defs>
            <pattern id={`${uid}-minor`} width={minorStep} height={minorStep} patternUnits="userSpaceOnUse">
              <path d={`M ${minorStep} 0 L 0 0 0 ${minorStep}`} fill="none" stroke="rgba(186,230,253,0.07)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            </pattern>
            <pattern id={`${uid}-major`} width={majorStep} height={majorStep} patternUnits="userSpaceOnUse">
              <rect width={majorStep} height={majorStep} fill={`url(#${uid}-minor)`} />
              <path d={`M ${majorStep} 0 L 0 0 0 ${majorStep}`} fill="none" stroke="rgba(186,230,253,0.16)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            </pattern>
          </defs>
          <rect x={vb.x - vb.w} y={vb.y - vb.h} width={vb.w * 3} height={vb.h * 3} fill={`url(#${uid}-major)`} />

          {/* axes through the origin, so the coordinates in the table have a visible reference */}
          <g pointerEvents="none" stroke="rgba(255,178,125,0.35)" strokeWidth={1} vectorEffect="non-scaling-stroke">
            <line x1={vb.x - vb.w} y1={0} x2={vb.x + vb.w * 2} y2={0} vectorEffect="non-scaling-stroke" />
            <line x1={0} y1={vb.y - vb.h} x2={0} y2={vb.y + vb.h * 2} vectorEffect="non-scaling-stroke" />
          </g>
          <text x={6 * pxSize} y={-6 * pxSize} fontSize={fs * 0.85} fill="rgba(255,178,125,0.6)" pointerEvents="none">
            0
          </text>

          {shapes.map((s) => {
            const isSel = selSet.has(s.i);
            const isHi = !isSel && highlight !== null && memberPos[s.i] === highlight;
            const fill = isSel ? "rgba(255,138,61,0.5)" : isHi ? "rgba(255,178,125,0.28)" : "rgba(186,230,253,0.12)";
            const stroke = isSel ? "#ff8a3d" : isHi ? "#ffb27d" : "#e0f2fe";
            const cur = drawing ? "crosshair" : editing ? "move" : "pointer";
            return (
              <g key={s.i} data-member={s.i} style={{ cursor: cur }}>
                {s.round && s.len2d < 0.5 ? (
                  <circle cx={s.a[0]} cy={s.a[1]} r={s.t / 2} fill={fill} stroke={stroke} strokeWidth={isSel ? 2 : 1} vectorEffect="non-scaling-stroke" />
                ) : (
                  <polygon
                    points={s.points.map((p) => p.join(",")).join(" ")}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSel ? 2 : 1}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {s.len2d >= 0.5 && (
                  <line
                    x1={s.a[0]}
                    y1={s.a[1]}
                    x2={s.b[0]}
                    y2={s.b[1]}
                    stroke="transparent"
                    strokeWidth={coarse ? 22 : 14}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            );
          })}

          {/* cut length of selected pieces, along the piece */}
          {shapes
            .filter((s) => selSet.has(s.i) && s.len2d >= fs * 3)
            .slice(0, 30)
            .map((s) => {
              let ang = (Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180) / Math.PI;
              if (ang > 90) ang -= 180;
              if (ang <= -90) ang += 180;
              const r = (ang * Math.PI) / 180;
              const off = s.t / 2 + fs * 0.9;
              const cx = (s.a[0] + s.b[0]) / 2 + Math.sin(r) * off;
              const cy = (s.a[1] + s.b[1]) / 2 - Math.cos(r) * off;
              return (
                <text
                  key={`len${s.i}`}
                  x={cx}
                  y={cy}
                  fontSize={fs}
                  fill="#ffd2b0"
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform={`rotate(${ang} ${cx} ${cy})`}
                  pointerEvents="none"
                  stroke="#0c3a66"
                  strokeWidth={fs * 0.3}
                  paintOrder="stroke"
                >
                  {number(Math.round(distance(s.m.a, s.m.b)))}
                </text>
              );
            })}

          {bounds && (
            <>
              <DimH x1={bounds.minX} x2={bounds.maxX} y={bounds.maxY + fs * 2.4} fs={fs} label={number(bounds.maxX - bounds.minX)} />
              <DimV y1={bounds.minY} y2={bounds.maxY} x={bounds.minX - fs * 2.4} fs={fs} label={number(bounds.maxY - bounds.minY)} />
            </>
          )}

          {editing && !drawing && single && single.len2d >= 0.5 && (
            <g>
              {(["a", "b"] as const).map((end) => {
                const p = end === "a" ? single.a : single.b;
                return (
                  <g key={end} data-handle={`${single.i}:${end}`} style={{ cursor: "crosshair" }}>
                    <circle cx={p[0]} cy={p[1]} r={handleR * 1.8} fill="transparent" />
                    <circle cx={p[0]} cy={p[1]} r={handleR} fill="#ff8a3d" stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    <text x={p[0]} y={p[1]} fontSize={handleR * 1.25} fill="#0e1215" fontWeight={700} textAnchor="middle" dominantBaseline="central" pointerEvents="none">
                      {end.toUpperCase()}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {drawing && drawStart && (
            <g pointerEvents="none">
              {cursor && (
                <line
                  x1={drawStart.p[0]}
                  y1={drawStart.p[1]}
                  x2={cursor[0]}
                  y2={cursor[1]}
                  stroke="#ff8a3d"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <circle cx={drawStart.p[0]} cy={drawStart.p[1]} r={handleR * 0.8} fill="#ff8a3d" />
            </g>
          )}
          {drawing && cursor && !hint && (
            <circle cx={cursor[0]} cy={cursor[1]} r={handleR * 0.5} fill="none" stroke="#ffb27d" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}

          {hint && <SnapMarker snap={hint} r={handleR} fs={fs} />}

          {live && (
            <text
              x={live.p[0] + 14 * pxSize}
              y={live.p[1] - 14 * pxSize}
              fontSize={fs * 1.1}
              fill="#fff"
              fontWeight={600}
              stroke="#0c3a66"
              strokeWidth={fs * 0.35}
              paintOrder="stroke"
              pointerEvents="none"
            >
              {live.text}
            </text>
          )}
        </svg>
        {!members.length && !drawing && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-sky-100/70">
            {editing ? "Nema delova. Izaberi ✏ Crtaj, pa pritisni, vuci i pusti da nacrtaš šipku." : "Projekat još nema delova. Klikni ✎ Uredi crtež da ih dodaš."}
          </div>
        )}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu)} onClose={() => setMenu(null)} />}

      {addAt && (
        <AddPieceDialog
          view={view}
          start={addAt.p}
          depth={addAt.depth}
          profiles={profiles}
          defaultProfile={members[sel[0]]?.profileCode ?? drawProfile}
          defaultGroup={members[sel[0]]?.group ?? members[members.length - 1]?.group ?? "Delovi"}
          nextNumber={members.length + 1}
          onClose={() => {
            setAddAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onAdd={(m) => {
            onChange([...members, m]);
            props.onSelect([members.length]);
            setAddAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      <SelectionPanel
        members={members}
        selected={sel}
        view={view}
        profiles={profiles}
        byCode={byCode}
        editing={editing}
        onChange={onChange}
        onSelect={props.onSelect}
        onDelete={deleteSelected}
      />
    </div>
  );
}

function SnapMarker({ snap, r, fs }: { snap: Snap; r: number; fs: number }) {
  const [x, y] = snap.p;
  return (
    <g pointerEvents="none">
      {snap.kind === "kraj" && <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      {snap.kind === "sredina" && (
        <polygon points={`${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}`} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {snap.kind === "na šipki" && <circle cx={x} cy={y} r={r} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      <text x={x + r * 1.5} y={y + r * 2.6} fontSize={fs * 0.85} fill="#86efac" stroke="#0c3a66" strokeWidth={fs * 0.3} paintOrder="stroke">
        {snap.kind}
      </text>
    </g>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
      {options.map((o) => (
        <button
          key={o.value}
          className={`px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${value === o.value ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="-ml-px h-8 w-8 border border-steel-600 bg-steel-800 text-base text-steel-200 first:ml-0 first:rounded-l-md last:rounded-r-md hover:text-spark-300 disabled:opacity-35"
    >
      {children}
    </button>
  );
}
