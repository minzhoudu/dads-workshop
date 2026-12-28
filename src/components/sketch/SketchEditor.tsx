"use client";

import { key, tr, tx } from "@/lib/i18n";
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
import { flushSync } from "react-dom";
import { DimH, DimV } from "@/components/blueprint/dims";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance } from "@/lib/geometry";
import { resolveCuts } from "@/lib/joints";
import { measure as measured, number, parseLength, pieces as countPieces, toUnit } from "@/lib/format";
import { marqueeMode, polygonInside, polygonTouches, rectFrom } from "@/lib/sketch/marquee";
import { placeBalloons } from "@/lib/sketch/balloons";
import { countPaste, getClipboard, getClipboardPlates, nextPasteNumber, setClipboard } from "@/lib/sketch/clipboard";
import { sectionMarks } from "@/lib/sketch/section2d";
import { drawnBar } from "@/lib/sketch/draw";
import { boundsOf, depthHalf, depthRange, outline, translate, viewHalf, type End } from "@/lib/sketch/ops";
import { dragEnd, turnInView } from "@/lib/sketch/turn2d";
import { fittingMarks } from "@/lib/sketch/fittings2d";
import { holeMarks } from "@/lib/sketch/holes2d";
import { aimBar, aimPlate, type DrillAim2D } from "@/lib/sketch/drill2d";
import { drill, type DrillDepth } from "@/lib/viewer3d/drill";
import { Choice } from "@/components/viewer3d/ToolOverlay";
import { NumberField } from "@/components/workspace/NumberField";
import { canSlide, SLIDE_PX, slideAt, slideStart, slideText, slidTo, typedSlide, type SlideThing } from "@/lib/slide";
import { faces, grid, measureFree, polar, segments, snapMeasure, snapPoint, type Face, type Seg, type Snap } from "@/lib/sketch/snap";
import {
  nearest,
  neighborGaps,
  opposite,
  rectOf,
  shiftRect,
  snapAlign,
  snapEqualGaps,
  unionRect,
  type Gap,
  type GapDir,
  type Placed,
  type Rect,
} from "@/lib/sketch/spacing";
import { recallBox, recallView, rememberView } from "@/lib/sketch/viewState";
import {
  angleOf,
  AXIS_DIMS,
  dist2,
  getView,
  pointAt,
  project,
  round1,
  roundP,
  roundVec,
  VIEWS,
  worldDelta,
  type P2,
  type ViewDef,
  type ViewKey,
} from "@/lib/sketch/views";
import { panelCorners, PANEL_COLORS, PANEL_MATERIALS, panelDepth, panelHoles, panelMaterial, panelPath } from "@/lib/panels";
import { fillPlace, openingAt } from "@/lib/openings";
import { rectCut } from "@/lib/plates";
import { withPlate } from "@/lib/viewer3d/rects";
import { addCopies, platesWith } from "@/lib/parts";
import { assemblyIndices, expandPick, outOf, plateLocked, plateOwner, putIn, titleOf, wholeAssemblies, within, withoutPieces } from "@/lib/assembly";
import { isTextField } from "@/lib/textField";
import { DRAG_KEY } from "@/lib/useHistory";
import { distributeShifts, inMiddle, mirrorAcross, mirrorBeside, shifted, type Axis, type Sign } from "@/lib/viewer3d/arrange";
import { changed, pulled, pulledWith } from "@/lib/viewer3d/change";
import { AssemblyStrip } from "@/components/viewer3d/AssemblyStrip";
import { useEditActions } from "@/components/viewer3d/useEditActions";
import { adoptLinks, partAsAssembly } from "@/lib/linked";
import { OpenAssemblyBar, useAssemblies } from "./useAssemblies";
import { useExtraPlates } from "./useExtraPlates";
import type { CatalogItemLite, MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { showMessage } from "@/components/ui/dialogs";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { PartsDialog } from "./PartsDialog";
import { SavePartDialog } from "./SavePartDialog";
import { LEAN_NONE, LEAN_TITLE, canLean, jointError, jointMenuItems, leanSelection } from "./jointMenu";
import { CopyTools } from "./CopyTools";
import { ResizePopup, type ResizePlan } from "./ResizePopup";
import { MIN_GAP, pullCut, stretch, stretchGap } from "@/lib/sketch/stretch";
import { SelectionPanel } from "./SelectionPanel";
import { FittingsDialog } from "./FittingsDialog";
import { HolesDialog } from "./HolesDialog";
import { PanelPanel } from "./PanelPanel";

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
  /** `tap` is what a touch without movement does: clear the selection, nothing, or select that piece. */
  | { kind: "pan"; startX: number; startY: number; moved: boolean; startVb: Box; tap: "clear" | "none" | number; panel?: number }
  | { kind: "draw"; startX: number; startY: number; moved: boolean; startP: P2; depth: number }
  /** The plate tool pressed: a drag draws a plate corner to corner, a click fills the opening (`fill`) under it. */
  | { kind: "plateDraw"; startX: number; startY: number; moved: boolean; startP: P2; fill: PanelDraft | null; onPlate: boolean }
  | { kind: "end"; startX: number; startY: number; moved: boolean; i: number; end: "a" | "b"; fixed: P2; start: MemberDraft[]; key: string }
  | {
      kind: "move";
      startX: number;
      startY: number;
      moved: boolean;
      indices: number[];
      startP: P2;
      start: MemberDraft[];
      key: string;
      tap: number;
      /** Box of the moving pieces and the boxes of the others, for equal-gap snapping. */
      rect: Rect;
      others: Placed[];
    }
  /** Pulling one piece with everything beyond it, the pieces across getting longer (tool "Povuci" with "Ceo model"). */
  | { kind: "stretch"; startX: number; startY: number; moved: boolean; i: number; startP: P2; start: MemberDraft[]; key: string }
  /** One end of a piece (and the same ends of the other selected parallel ones) pulled longer or shorter. */
  | {
      kind: "pullEnd";
      startX: number;
      startY: number;
      moved: boolean;
      i: number;
      end: "a" | "b";
      startP: P2;
      start: MemberDraft[];
      startPanels: PanelDraft[];
      sel: number[];
      key: string;
    }
  /** Selection rectangle; `base` is kept when Ctrl/Shift was held, `tap` decides what a plain click does. */
  | { kind: "box"; startX: number; startY: number; moved: boolean; a: P2; base: number[]; tap: "clear" | "none"; panel?: number }
  | { kind: "pinch"; lastDist: number; lastMid: P2 }
  /** Moving a cut plate (one not stretched with a frame) across the view. */
  | { kind: "plate"; startX: number; startY: number; moved: boolean; k: number; startP: P2; origin: Vec3; key: string }
  /** A hole or fitting dragged along its bar; `typed` is a measure typed meanwhile. */
  | {
      kind: "slide";
      startX: number;
      startY: number;
      moved: boolean;
      i: number;
      thing: SlideThing;
      start: MemberDraft[];
      key: string;
      at: number;
      typed: string;
    };

type Tool = "select" | "draw" | "plate" | "hole" | "measure" | "angle" | "stretch";

/** A depth plane pieces lie in, e.g. the left or right side of a table in the side view. */
interface Plane {
  depth: number;
  label: string;
}

/** Plane names along each view's depth axis, from the lowest to the highest coordinate. */
const PLANE_NAMES: Record<ViewKey, [string, string] | null> = {
  side: [key("Leva strana"), key("Desna strana")],
  top: [key("Donji nivo"), key("Gornji nivo")],
  front: null,
};

export interface SketchEditorProps {
  /** Identifies the drawing (the project), so the view and zoom survive a save. */
  scene: string;
  members: MemberDraft[];
  profiles: ProfileLite[];
  /** The price list, for the hardware that can be put on the bars. */
  catalog: CatalogItemLite[];
  memberPos: number[];
  highlight: number | null;
  onHighlight: (pos: number | null) => void;
  selected: number[];
  onSelect: (sel: number[]) => void;
  editing: boolean;
  /** Changed bars; the plates on them follow. False when the change was refused, so nothing may point at what it would have added. */
  onChange: (members: MemberDraft[], mergeKey?: string) => boolean;
  /** Plates on the frame (see lib/panels), drawn under the bars. */
  panels: PanelDraft[];
  /** Bars and plates changed together, as one step (inserting a part with its plates). */
  onDrawingChange: (members: MemberDraft[], panels: PanelDraft[], mergeKey?: string) => boolean;
  /** The button came up after a change made by dragging. */
  onDragEnd: () => void;
  /** Opens the dimensioned drawing of these pieces. */
  onOpenDrawing: (indices: number[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onStartEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  saveLabel: string;
  /** Autosave state shown in the edit toolbar. */
  saveStatus?: ReactNode;
  editHint?: string;
  /** The assembly opened to work on its single pieces ("Uđi u sklop"), shared with the 3D view. */
  openAssembly: string | null;
  onOpenAssembly: (name: string | null) => void;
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
const nextKey = () => `${DRAG_KEY}${++keySeq}`;

const PASTE_OFFSET = 100;
/** Whether position numbers are shown; kept across re-mounts, like the view. */
let showPositions = false;

/** Arrow key → screen direction (SVG y grows downward). */
const ARROWS: Record<string, P2> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const SAVE_PART_TITLE = key("Izabrani delovi postaju tvoj deo (npr. nosač sa rupama), koji ubacuješ u bilo koji projekat, i u ogledalu");

export function SketchEditor(props: SketchEditorProps) {
  const { members, panels, profiles, memberPos, highlight, onHighlight, editing, onChange } = props;
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const itemByCode = new Map(props.catalog.map((c) => [c.code, c]));
  /** How each piece's ends are cut: mitered ends are drawn slanted and lengths are taken at the long edge. */
  const cuts = resolveCuts(members, byCode);
  const sel = props.selected.filter((i) => i < members.length);
  const selSet = new Set(sel);
  /** The open assembly: its pieces are picked one by one, the rest of the drawing is dimmed and still. */
  const open = props.openAssembly && members.some((m) => within(m.assembly, props.openAssembly!)) ? props.openAssembly : null;
  const locked = new Set(open ? members.flatMap((m, i) => (!within(m.assembly, open) ? [i] : [])) : []);
  /** What a click on pieces `indices` selects: each with its whole assembly, outside the open one. */
  const pick = (indices: number[]) => expandPick(members, indices, open);
  /** Everything, or inside an open assembly everything in it. */
  const everything = () => (open ? assemblyIndices(members, open) : members.map((_, i) => i));

  const [viewKey, setViewKey] = useState<ViewKey>(() => recallView(props.scene)?.view ?? "front");
  const view = getView(viewKey);
  const [vb, setVb] = useState<Box>(() => recallBox(props.scene, viewKey) ?? fitBox(view, members, byCode));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [coarse, setCoarse] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  /**
   * The tape ("📏 Meri"): a click sets `a`, the next one `b`. Until then `b` follows the pointer, and
   * the view can still be zoomed and panned (wheel, middle button) to reach a far point.
   */
  const [measure, setMeasure] = useState<{ a: P2; b: P2; done: boolean } | null>(null);
  /** The protractor ("📐 Ugao"): the vertex first, then a point on each arm; `cursor` previews the next point. */
  const [protractor, setProtractor] = useState<{ pts: P2[]; cursor: P2 | null } | null>(null);
  /** Depth of the working plane; null works across all planes. */
  const [plane, setPlane] = useState<number | null>(null);
  /** Holes or hardware asked for from the menu: opened in a window. */
  const [holesFor, setHolesFor] = useState<number[] | null>(null);
  const [fitFor, setFitFor] = useState<number[] | null>(null);
  /** "Moji delovi" open, to put a part at this point. */
  const [partsAt, setPartsAt] = useState<P2 | null>(null);
  const [savePartFor, setSavePartFor] = useState<number[] | null>(null);
  const [snapOn, setSnapOn] = useState(true);
  /** The pull tool takes everything past the pulled end along (the whole model stretches), as in 3D. */
  const [pullWhole, setPullWhole] = useState(false);
  const [posOn, setPosOnState] = useState(showPositions);
  const setPosOn = (on: boolean) => {
    showPositions = on;
    setPosOnState(on);
  };
  const [drawProfile, setDrawProfile] = useState(
    () => members[members.length - 1]?.profileCode ?? profiles.find((p) => p.code === "KV-40x40x1.8")?.code ?? profiles[0]?.code ?? "",
  );
  const [drawStart, setDrawStart] = useState<{ p: P2; depth: number } | null>(null);
  const [cursor, setCursor] = useState<P2 | null>(null);
  const [plateMaterial, setPlateMaterial] = useState(PANEL_MATERIALS[0].code);
  /** The plate the plate tool would make: the opening under the pointer filled, or the one being drawn. */
  const [ghostPlate, setGhostPlate] = useState<PanelDraft | null>(null);
  const [hint, setHint] = useState<Snap | null>(null);
  const [live, setLive] = useState<{ p: P2; text: string } | null>(null);
  /** The "Rupa" tool: how wide and how deep it drills, and where a click would drill now. */
  const [holeD, setHoleD] = useState(10);
  const [drillDepth, setDrillDepth] = useState<DrillDepth>("bar");
  const [drillAim, setDrillAim] = useState<DrillAim2D | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; p: P2; onMember: boolean; panel: number | null } | null>(null);
  const [marquee, setMarquee] = useState<{ a: P2; b: P2; inside: boolean } | null>(null);
  /** A dimension being changed by typing a new size (see ResizePopup). */
  const [resize, setResize] = useState<{
    x: number;
    y: number;
    title: string;
    current: number;
    sides: [string, string] | null;
    initial: 0 | 1;
    plan: ResizePlan;
    allowZero?: boolean;
  } | null>(null);
  /** The plate clicked last; it counts as selected while no bars are. */
  const [selPanel, setSelPanel] = useState<number | null>(null);
  const { extraPlates, toggleExtra, clearExtra } = useExtraPlates(selSet, panels);
  const extraSet = new Set(extraPlates);
  /** Assemblies selected whole: their plates show as selected too. */
  const wholeSel = wholeAssemblies(members, sel);
  /** Space held: dragging with the mouse pans instead of selecting. */
  const [spaceHeld, setSpaceHeld] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  /** Gives the keyboard back to the drawing. */
  const refocus = () => wrapRef.current?.focus({ preventScroll: true });
  const changePanels = (next: PanelDraft[], key?: string) => props.onDrawingChange(members, next, key);
  const assemblies = useAssemblies({
    members,
    panels,
    byCode,
    selected: sel,
    open,
    onOpen: props.onOpenAssembly,
    onSelect: props.onSelect,
    onSelectPlate: setSelPanel,
    editing,
    extraPlates,
    clearExtra,
    onChange: props.onDrawingChange,
    onDone: refocus,
  });
  const actions = useEditActions({
    members,
    panels,
    byCode,
    profiles,
    open,
    selected: sel,
    onSelect: props.onSelect,
    onSelectPlate: setSelPanel,
    apply: (next) => void onChange(next),
    applyDrawing: (next, nextPanels, key, onDone) => {
      if (props.onDrawingChange(next, nextPanels, key)) onDone?.();
    },
    onDone: refocus,
  });
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, P2>());
  /** Last mouse position over the drawing (view coordinates), where Ctrl+V pastes. */
  const hoverP = useRef<P2 | null>(null);
  const uid = useId().replace(/:/g, "");

  const pxSize = size.w > 0 && size.h > 0 ? Math.max(vb.w / size.w, vb.h / size.h) : vb.w / 800;
  const tol = SNAP_PX * pxSize;
  const drawing = editing && tool === "draw";
  const platting = editing && tool === "plate";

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
    // Two fingers always belong to the drawing (pinch and pan), even where one finger scrolls the page.
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length >= 2) e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouch, { passive: false });
    el.addEventListener("touchmove", onTouch, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouch);
      el.removeEventListener("touchmove", onTouch);
    };
  }, []);

  // Saving re-mounts the editor; it reopens in the same view and zoom.
  const { scene } = props;
  useEffect(() => {
    rememberView(scene, viewKey, vb);
  }, [scene, viewKey, vb]);

  // Leaving edit mode drops the drawing tool, so view mode can never add pieces.
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (!editing) {
      if (tool === "draw" || tool === "plate" || tool === "hole" || tool === "stretch") setTool("select");
      setDrillAim(null);
      setDrawStart(null);
      setCursor(null);
    }
  }

  // ---- working plane ----
  const planes = planesOf(view, members, byCode);
  const planeTol = (m: MemberDraft) => {
    const prof = byCode.get(m.profileCode);
    return (prof ? depthHalf(view, m, prof) : 0) + 0.5;
  };
  /** Pieces outside the working plane: dimmed, not clickable, not snapped to. */
  const offPlane = new Set<number>();
  if (plane !== null) {
    members.forEach((m, i) => {
      const [lo, hi] = depthRange(view, m);
      if (plane < lo - planeTol(m) || plane > hi + planeTol(m)) offPlane.add(i);
    });
  }
  const planeLabel = (depth: number) =>
    planes.find((p) => Math.abs(p.depth - depth) < 0.5)?.label ?? tr("{0} {1} mm", tr(AXIS_DIMS[view.depth]), toUnit(depth));

  /** Boxes of the visible pieces, except `exclude`, for spacing guides. */
  function placed(list: MemberDraft[], exclude: Set<number>): Placed[] {
    return list.flatMap((m, i) => (exclude.has(i) || offPlane.has(i) || !byCode.has(m.profileCode) ? [] : [{ i, r: rectOf(view, m, byCode) }]));
  }
  const selRect = (list: MemberDraft[], indices: number[]): Rect | null => {
    const rs = indices.filter((i) => list[i] && byCode.has(list[i].profileCode)).map((i) => rectOf(view, list[i], byCode));
    return rs.length ? unionRect(rs) : null;
  };

  function toSvg(clientX: number, clientY: number): P2 {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return [0, 0];
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [pt.x, pt.y];
  }

  function switchView(k: ViewKey) {
    setViewKey(k);
    setVb(recallBox(scene, k) ?? fitBox(getView(k), members, byCode));
    setDrawStart(null);
    setMeasure(null);
    setProtractor(null);
    setPlane(null);
  }

  const fit = () => setVb(fitBox(view, members, byCode));
  const zoomCenter = (f: number) => setVb((v) => zoomBox(v, [v.x + v.w / 2, v.y + v.h / 2], f));

  /** Centrelines to snap to: every visible piece except `exclude`. */
  const allSegs = (exclude?: Set<number>): Seg[] => segments(view, members, new Set([...(exclude ?? []), ...offPlane]));
  /** Sides of every visible piece except `exclude`, for an end to stop against. */
  const allFaces = (exclude?: Set<number>): Face[] =>
    faces(
      members.flatMap((m, i) => {
        const prof = byCode.get(m.profileCode);
        return prof && !offPlane.has(i) && !exclude?.has(i) ? [outline(view, m, prof, cuts[i])] : [];
      }),
    );

  function defaultDepth(): number {
    if (plane !== null) return plane;
    const m = members[sel[0]] ?? members[members.length - 1];
    return m ? m.a[view.depth] : 0;
  }

  /** Where a measuring press or drag lands: on a piece's end, corner or edge, else free. */
  function measureTarget(raw: P2, from: P2 | null, free: boolean): { p: P2; snap: Snap | null } {
    if (free) return { p: measureFree(from, raw), snap: null };
    const outlines = members.flatMap((m, i) => {
      const prof = byCode.get(m.profileCode);
      return prof && !offPlane.has(i) ? [outline(view, m, prof, cuts[i])] : [];
    });
    const s = snapMeasure(raw, allSegs(), outlines, tol, from);
    return s ? { p: s.p, snap: s } : { p: measureFree(from, raw), snap: null };
  }

  /** Where a drawing click lands: on another piece, else on the angle/length grid. */
  function drawTarget(raw: P2, from: P2 | null, free: boolean): { p: P2; snap: Snap | null } {
    if (free) return { p: roundP(raw), snap: null };
    const s = snapPoint(raw, allSegs(), tol, allFaces(), from);
    if (s) return { p: s.p, snap: s };
    return { p: from ? polar(from, raw, STEP) : grid(raw, STEP), snap: null };
  }

  function liveText(a: P2, b: P2, len3d?: number) {
    return tr("{0} mm · {1}°", toUnit(len3d ?? dist2(a, b)), number(angleOf(a, b)));
  }

  /** Adds the bar drawn by press–drag–release; a press without dragging adds nothing. */
  function finishDraw(start: P2, depth: number, end: P2) {
    if (dist2(start, end) < 1) return;
    const a = roundVec(pointAt(view, start, depth));
    const b = roundVec(pointAt(view, end, depth));
    if (onChange([...members, drawnBar(members, drawProfile, a, b, open)])) props.onSelect([members.length]);
  }

  // ---- plates drawn ----

  /** The unit vector out of the drawing, toward the one looking at it. */
  function towardViewer(): Vec3 {
    const u: Vec3 = [0, 0, 0];
    const up: Vec3 = [0, 0, 0];
    u[view.u] = 1;
    up[view.v] = view.flipV ? 1 : -1;
    return [u[1] * up[2] - u[2] * up[1], u[2] * up[0] - u[0] * up[2], u[0] * up[1] - u[1] * up[0]];
  }

  /** The plate filling the frame opening at point `p`, the frame nearest the viewer; null where there is none. */
  function fillPlateAt(p: P2): PanelDraft | null {
    const t = towardViewer();
    const o = pointAt(view, p, 1e6 * t[view.depth]);
    const opening = openingAt(members, byCode, { o, d: [-t[0], -t[1], -t[2]] }, Infinity, offPlane);
    if (!opening) return null;
    const plate = opening.plan.build(fillPlace(opening.plan.n), plateMaterial, 0);
    return "error" in plate ? null : plate;
  }

  /** Where a plate drawn from `a` to `b` lies in depth: on the near face of the pieces at its corners, else where bars are drawn. */
  function plateDepth(a: P2, b: P2): number {
    if (plane !== null) return plane;
    const sign = towardViewer()[view.depth];
    let best: number | null = null;
    members.forEach((m, i) => {
      const prof = byCode.get(m.profileCode);
      if (!prof || offPlane.has(i)) return;
      const poly = outline(view, m, prof, cuts[i]);
      if (![a, b].some((q) => polygonTouches(poly, { minX: q[0] - tol, maxX: q[0] + tol, minY: q[1] - tol, maxY: q[1] + tol }))) return;
      const [lo, hi] = depthRange(view, m);
      const h = depthHalf(view, m, prof);
      const face = sign > 0 ? hi + h : lo - h;
      if (best === null || face * sign > best * sign) best = face;
    });
    return best ?? defaultDepth();
  }

  /** A plate from corner `a` to corner `b` in the view's plane, its thickness toward the viewer. */
  function drawnPlate(a: P2, b: P2): PanelDraft | null {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    if (x1 - x0 < 5 || y1 - y0 < 5) return null;
    const depth = plateDepth(a, b);
    const origin = roundVec(pointAt(view, [x0, y1], depth));
    const corner = (q: P2): Vec3 => {
      const c = roundVec(pointAt(view, q, depth));
      return [c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]];
    };
    return {
      group: "",
      label: "",
      material: plateMaterial,
      origin,
      u: corner([x1, y1]),
      v: corner([x0, y0]),
      side: 1,
      cut: rectCut(round1(x1 - x0), round1(y1 - y0)),
    };
  }

  function putNewPlate(plate: PanelDraft) {
    if (changePanels(withPlate(members, panels, plate, open))) {
      props.onSelect([]);
      setSelPanel(panels.length);
    }
  }

  // ---- clipboard ----
  function copySelection() {
    if (!sel.length && activePanel !== null) {
      // A plate picked on its own (a sheet-metal part) is copied by itself.
      setClipboard([], [panels[activePanel]]);
      return;
    }
    if (!sel.length) return;
    setClipboard(
      outOf(
        sel.map((i) => members[i]),
        open,
      ),
      outOf(platesFor(sel), open),
    );
  }

  /** The plates lying on pieces `indices` (a sheet on its frame), which go with them when copied. */
  const platesFor = (indices: number[]): PanelDraft[] => platesWith(members, panels, indices).map((k) => panels[k]);

  /** How far pieces move along the depth axis so the first of them (or the first plate, of plates alone) sits at `depth`. */
  function depthShift(pieces: MemberDraft[], depth: number, plates: PanelDraft[] = []): Vec3 {
    const d: Vec3 = [0, 0, 0];
    if (!pieces.length && !plates.length) return d;
    // A plate is measured on its reference face, where `origin` is, so one already in the plane stays put.
    const k = view.depth;
    const at = pieces.length
      ? depthRange(view, pieces[0])
      : plates.slice(0, 1).flatMap(({ origin: o, u, v }) => [o[k], o[k] + u[k], o[k] + v[k], o[k] + u[k] + v[k]]);
    const [lo, hi] = [Math.min(...at), Math.max(...at)];
    d[view.depth] = depth - (lo + hi) / 2;
    return d;
  }

  /**
   * Adds copies of `pieces` (and their plates) `into` mm deeper, with their middle on `at`, or `offset`
   * away from the originals, and selects them.
   */
  function placeCopies(pieces: MemberDraft[], plates: PanelDraft[], at: P2 | null, offset: number, into: Vec3 = [0, 0, 0]): boolean {
    if (!pieces.length && !plates.length) return false;
    let delta: P2 = [offset, offset];
    if (at) {
      const b = pieces.length ? boundsOf(view, pieces, byCode) : platesBox(plates);
      delta = grid([at[0] - (b.minX + b.maxX) / 2, at[1] - (b.minY + b.maxY) / 2], STEP);
    }
    const d = worldDelta(view, delta);
    d[view.depth] = into[view.depth];
    // Plates alone leave any assembly (except the one open).
    const r = addCopies(members, panels, pieces, pieces.length ? plates : plates.map((p) => putIn(p, open ?? undefined)), d, open);
    if (!props.onDrawingChange(r.members, r.panels)) return false;
    props.onSelect(r.added);
    setSelPanel(pieces.length ? null : r.panels.length - 1);
    return true;
  }

  /** The same plate again right beside it, with a 50 mm gap. */
  function duplicatePlate(k: number) {
    const b = platesBox([panels[k]]);
    placeCopies([], [panels[k]], [(b.minX + b.maxX) / 2 + (b.maxX - b.minX) + 50, (b.minY + b.maxY) / 2], 0);
  }

  /** The box the plates cover in this view. */
  function platesBox(plates: PanelDraft[]) {
    const pts = plates.flatMap((p) => panelCorners(p).map((c) => project(view, c)));
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }

  function paste(at: P2 | null) {
    // Copied in another project, or before a change, a linked assembly may not be the one of that number here.
    const { members: items, panels: plates } = adoptLinks({ members, panels }, { members: getClipboard(), panels: getClipboardPlates() }, byCode);
    if (!editing) return;
    // With a working plane chosen, what is pasted lands in it (e.g. copied from the left side to the right).
    if (placeCopies(items, plates, at, nextPasteNumber() * PASTE_OFFSET, plane !== null ? depthShift(items, plane, plates) : undefined)) countPaste();
  }

  function duplicate(indices: number[]) {
    if (editing)
      placeCopies(
        indices.map((i) => members[i]),
        platesFor(indices),
        null,
        PASTE_OFFSET,
      );
  }

  // ---- copies of the selection ----
  function addMirrored(r: { pieces: MemberDraft[]; plates: PanelDraft[] } | null) {
    if (!r) return;
    const next = addCopies(members, panels, r.pieces, r.plates, [0, 0, 0], open);
    if (props.onDrawingChange(next.members, next.panels)) props.onSelect(next.added);
  }

  /** A mirrored copy of the selection and the plates on it, to the right of it ("h") or above it ("v"). */
  function mirrorSelection(way: "h" | "v") {
    const up: Sign = view.flipV ? 1 : -1;
    addMirrored(mirrorBeside({ members, panels }, sel, byCode, way === "h" ? view.u : view.v, way === "h" ? 1 : up, open));
  }

  function cutSelection() {
    if (!editing) return;
    if (!sel.length) {
      if (activePanel !== null) cutPlate(activePanel);
      return;
    }
    // The plates that go to the clipboard with the pieces leave with them.
    const gone = new Set(platesWith(members, panels, sel));
    copySelection();
    const done = props.onDrawingChange(
      members.filter((_, i) => !selSet.has(i)),
      panels.filter((_, k) => !gone.has(k)),
    );
    if (!done) return;
    setSelPanel(null);
    props.onSelect([]);
  }

  function cutPlate(k: number) {
    setClipboard([], [panels[k]]);
    removePanel(k);
  }

  function duplicateSelection() {
    if (sel.length) duplicate(sel);
    else if (editing && activePanel !== null) duplicatePlate(activePanel);
  }

  /** Opens "Moji delovi" to put a part at `at`, or in the middle of what the drawing shows. */
  function openParts(at: P2 | null) {
    setPartsAt(at ?? grid([vb.x + vb.w / 2, vb.y + vb.h / 2], 100));
  }

  function insertPart(saved: MemberDraft[], at: P2, savedPlates: PanelDraft[], name: string) {
    if (!editing) return;
    const { members: pieces, panels: plates } = partAsAssembly({ members, panels }, { members: saved, panels: savedPlates }, name, byCode);
    // The pieces land centred on the point, at the working depth; the plates move the same way.
    placeCopies(pieces, plates, at, 0, depthShift(pieces, defaultDepth(), plates));
  }

  function openAddDialog(at: P2 | null) {
    let p: P2;
    if (at) {
      const s = snapPoint(at, allSegs(), tol, allFaces());
      p = s ? s.p : grid(at, STEP);
    } else {
      const m = sel.length === 1 ? members[sel[0]] : null;
      p = m ? project(view, m.b) : grid([vb.x + vb.w / 2, vb.y + vb.h / 2], 100);
    }
    actions.addAt(roundVec(pointAt(view, p, defaultDepth())), view);
  }

  function onContextMenu(e: ReactMouseEvent<SVGSVGElement>) {
    e.preventDefault();
    // A long press on a touch screen also lands here: drop whatever drag it started.
    if (drag.current?.kind === "draw") cancelDraw();
    drag.current = null;
    pointers.current.clear();
    if (tool === "angle" || tool === "measure") {
      // Measuring, a right click gives up the measurement begun or clears the one shown.
      setProtractor(null);
      setMeasure(null);
      setHint(null);
      return;
    }
    const el = (e.target as Element).closest("[data-member]");
    const attr = el?.getAttribute("data-member");
    if (attr != null) {
      const i = Number(attr);
      if (!selSet.has(i)) props.onSelect(pick([i]));
    }
    const panelAttr = attr == null ? (e.target as Element).closest("[data-panel]")?.getAttribute("data-panel") : null;
    if (panelAttr != null) {
      props.onSelect([]);
      setSelPanel(Number(panelAttr));
    }
    setMenu({ x: e.clientX, y: e.clientY, p: toSvg(e.clientX, e.clientY), onMember: attr != null, panel: panelAttr != null ? Number(panelAttr) : null });
  }

  function menuItems(m: { p: P2; onMember: boolean; panel: number | null }): MenuItem[] {
    if (m.panel !== null && panels[m.panel]) return panelMenu(m.panel);
    // Rendered after the right-click selected the piece, so `sel` already includes it.
    const el = m.onMember;
    const hasSel = el || sel.length > 0;
    const drawing: MenuItem = {
      label: tr("Crtež sa merama"),
      title: tr("Kotirani crtež sklopa ili dela iz krojne liste"),
      disabled: !hasSel,
      onClick: () => props.onOpenDrawing(sel),
    };
    if (!editing) {
      return [
        { label: tr("Kopiraj"), shortcut: "Ctrl+C", disabled: !hasSel, onClick: copySelection },
        { label: tr("Sačuvaj kao moj deo…"), disabled: !hasSel, title: tr(SAVE_PART_TITLE), onClick: () => setSavePartFor(sel) },
        ...assemblies.menu(sel),
        drawing,
        { label: tr("Izaberi sve"), shortcut: "Ctrl+A", onClick: () => props.onSelect(everything()) },
        { label: tr("Uklopi prikaz"), onClick: fit },
        "separator",
        { label: tr("✎ Uredi"), title: props.editHint, onClick: props.onStartEdit },
      ];
    }
    const clipCount = getClipboard().length || getClipboardPlates().length;
    const pasteLabel = clipCount > 1 ? tr("Nalepi ovde ({0} dela)", clipCount) : tr("Nalepi ovde");
    if (!el) {
      return [
        { label: pasteLabel, shortcut: "Ctrl+V", disabled: !clipCount, onClick: () => paste(m.p) },
        { label: tr("Dodaj šipku po merama…"), title: tr("Početak, dužina i ugao ukucani umesto crtanja"), onClick: () => openAddDialog(m.p) },
        { label: tr("Ubaci moj deo…"), title: tr("Deo koji si sačuvao u Moje delove, po želji u ogledalu"), onClick: () => openParts(m.p) },
        ...(open ? (["separator", ...assemblies.menu(sel)] satisfies MenuItem[]) : []),
        "separator",
        { label: tr("Izaberi sve"), shortcut: "Ctrl+A", onClick: () => props.onSelect(everything()) },
        { label: tr("Uklopi prikaz"), onClick: fit },
      ];
    }
    const n = sel.length;
    return [
      { label: n > 1 ? tr("Kopiraj ({0})", n) : tr("Kopiraj"), shortcut: "Ctrl+C", onClick: copySelection },
      { label: tr("Iseci"), shortcut: "Ctrl+X", onClick: cutSelection },
      { label: pasteLabel, shortcut: "Ctrl+V", disabled: !clipCount, onClick: () => paste(m.p) },
      { label: tr("Dupliraj"), shortcut: "Ctrl+D", onClick: duplicateSelection },
      "separator",
      ...jointItems(),
      ...actions.barMenu(sel),
      {
        label: n > 1 ? tr("Nasloni na šipku ispod ({0})", n) : tr("Nasloni na šipku ispod"),
        disabled: !canLean(members, sel, byCode),
        title: canLean(members, sel, byCode) ? tr(LEAN_TITLE) : tr(LEAN_NONE),
        onClick: () => leanSelection(members, sel, byCode, onChange),
      },
      {
        label: n > 1 ? tr("Rupe… ({0})", n) : tr("Rupe…"),
        title: tr("Bušenje rupa: prečnik, broj, strana sa koje se buši"),
        onClick: () => setHolesFor(sel),
      },
      {
        label: n > 1 ? tr("Okov… ({0})", n) : tr("Okov…"),
        title: tr("Šarke, reze, brave, točkovi, nožice, kape: postavljeni na šipku i uračunati u cenu"),
        onClick: () => setFitFor(sel),
      },
      ...assemblies.menu(sel),
      ...actions.arrangeMenu(sel, view),
      drawing,
      { label: n > 1 ? tr("Sačuvaj kao moj deo ({0})…", n) : tr("Sačuvaj kao moj deo…"), title: tr(SAVE_PART_TITLE), onClick: () => setSavePartFor(sel) },
      "separator",
      { label: tr("Dodaj šipku po merama…"), title: tr("Početak, dužina i ugao ukucani umesto crtanja"), onClick: () => openAddDialog(m.p) },
      { label: tr("Ubaci moj deo…"), onClick: () => openParts(m.p) },
      { label: n > 1 ? tr("Ukloni ({0})", n) : tr("Ukloni"), shortcut: tr("Del"), danger: true, onClick: deleteSelected },
    ];
  }

  // ---- panels ----
  const activePanel = selPanel !== null && sel.length === 0 && selPanel < panels.length ? selPanel : null;

  function removePanel(k: number) {
    if (editing && changePanels(panels.filter((_, j) => j !== k))) setSelPanel(null);
  }

  function panelMenu(k: number): MenuItem[] {
    if (!editing) return [{ label: tr("✎ Uredi"), title: props.editHint, onClick: props.onStartEdit }];
    return [
      ...actions.plateMenu(k),
      ...assemblies.plateMenu(k),
      "separator",
      { label: tr("Kopiraj"), shortcut: "Ctrl+C", onClick: () => setClipboard([], [panels[k]]) },
      { label: tr("Dupliraj"), shortcut: "Ctrl+D", title: tr("Ista ploča pored ove"), onClick: () => duplicatePlate(k) },
      { label: tr("Iseci"), shortcut: "Ctrl+X", onClick: () => cutPlate(k) },
      "separator",
      { label: tr("Ukloni ploču"), shortcut: tr("Del"), danger: true, onClick: () => removePanel(k) },
    ];
  }

  /** Corner joints between the selected pieces, as a submenu; nothing when no two of them meet. */
  function jointItems(): MenuItem[] {
    return jointMenuItems(members, sel, byCode, (r) => {
      if (!("error" in r)) onChange(r);
      else void showMessage({ title: tr("Spoj nije moguć"), message: jointError(members, r) });
    });
  }

  /**
   * Opens the new-size box for a clicked dimension: "w"/"h" the overall size, "p<i>" a piece's
   * length (both stretch the model), "g<dir>" the clear distance from the selection to its
   * neighbour on that side (moves the selection).
   */
  function openResize(which: string, clientX: number, clientY: number) {
    if (!members.length) return;
    const at = { x: clientX, y: clientY };
    const side = (screen: P2, label: string, through: Vec3): StretchSide => {
      const dir = unit(worldDelta(view, screen));
      return { label, dir, at: dot3(through, dir) };
    };
    const stretching = (title: string, current: number, sides: [StretchSide, StretchSide], initial: 0 | 1) =>
      setResize({ ...at, title, current, sides: [sides[0].label, sides[1].label], initial, plan: stretchPlan(current, sides) });
    if (which === "w" || which === "h") {
      const b = boundsOf(view, members, byCode);
      const centre = worldDelta(view, [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]);
      if (which === "w") {
        stretching(tr("Ukupna {0}", tr(AXIS_DIMS[view.u])), b.maxX - b.minX, [side([-1, 0], tr("← levo"), centre), side([1, 0], tr("desno →"), centre)], 1);
      } else {
        stretching(tr("Ukupna {0}", tr(AXIS_DIMS[view.v])), b.maxY - b.minY, [side([0, -1], tr("↑ gore"), centre), side([0, 1], tr("↓ dole"), centre)], 0);
      }
      return;
    }
    if (which.startsWith("g")) {
      const dir = which.slice(1) as GapDir;
      const box = selRect(members, sel);
      const gap = box && nearest(box, placed(members, selSet), dir);
      if (!gap) return;
      const neighbor = members[gap.neighbor]?.label || tr("susednog dela");
      setResize({ ...at, title: tr("Razmak do: {0}", neighbor), current: gap.gap, sides: null, initial: 0, plan: gapPlan(dir, gap.gap), allowZero: true });
      return;
    }
    const i = Number(which.slice(1));
    const m = members[i];
    if (!m) return;
    const along = unit([m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]]);
    const mid: Vec3 = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2];
    const sa = project(view, m.a);
    const sb = project(view, m.b);
    const toB: P2 = [sb[0] - sa[0], sb[1] - sa[1]];
    const back: Vec3 = [-along[0], -along[1], -along[2]];
    const sideOf = (dir: Vec3, screen: P2): StretchSide => ({ label: screenWay(screen), dir, at: dot3(mid, dir) });
    const toward = sideOf(along, toB);
    const away = sideOf(back, [-toB[0], -toB[1]]);
    // Grows to the right, or up for a piece standing more upright than lying.
    const bFirst = Math.abs(toB[0]) >= Math.abs(toB[1]) ? toB[0] > 0 : toB[1] < 0;
    stretching(tr("Dužina: {0}", m.label || tr("deo")), cuts[i].longMm, bFirst ? [away, toward] : [toward, away], 1);
  }

  /**
   * Typing a clear distance to the neighbour on side `dir`: the selection moves straight toward or
   * away from it, and nothing else moves. Refused when that would run into the piece on the other side.
   */
  function gapPlan(dir: GapDir, current: number): ResizePlan {
    const picked = new Set(sel);
    return (list, value) => {
      const box = selRect(list, sel);
      if (!box) return { error: tr("Ništa nije izabrano.") };
      const others = placed(list, picked);
      // Moving by `shift` away from the neighbour grows this gap and shrinks the one behind.
      const shift = value - current;
      const behind = nearest(box, others, opposite(dir));
      if (behind && shift > behind.gap + 0.05) {
        const who = list[behind.neighbor]?.label || tr("drugi deo");
        return { error: tr("Udario bi u {0}: na drugoj strani ima mesta za najviše {1} mm.", who, toUnit(current + behind.gap)) };
      }
      const toward = GAP_WAY[dir];
      const screen: P2 = [-toward[0] * shift, -toward[1] * shift];
      const d = worldDelta(view, screen);
      const mm = measured(Math.abs(shift));
      return {
        members: list.map((m, i) => (picked.has(i) ? translate(m, d) : m)),
        note: tr(
          "Pomera se {0} {1} mm, {2}. Ostali delovi ostaju na mestu.",
          picked.size === 1 ? tr("izabrani deo") : tr("izabrano ({0})", countPieces(picked.size)),
          mm,
          screenWay(screen),
        ),
      };
    };
  }

  function cancelDraw() {
    if (drag.current?.kind === "draw") drag.current = null;
    setDrawStart(null);
    setLive(null);
    setHint(null);
  }

  /** Pieces picked by a selection rectangle from `a` to `b`: everything it touches, or with Alt only what lies inside. */
  function boxHits(a: P2, b: P2, insideOnly: boolean): number[] {
    const r = rectFrom(a, b);
    const touch = marqueeMode(insideOnly) === "touch";
    const hits: number[] = [];
    members.forEach((m, i) => {
      const profile = byCode.get(m.profileCode);
      if (!profile || offPlane.has(i) || locked.has(i)) return;
      const poly = outline(view, m, profile, cuts[i]);
      if (touch ? polygonTouches(poly, r) : polygonInside(poly, r)) hits.push(i);
    });
    return hits;
  }

  /** Where a click on `target` at `p` would drill with the "Rupa" tool, or why not there; null off every piece. */
  function aimAt(target: Element, p: P2): DrillAim2D | { error: string } | null {
    const memberAttr = target.closest("[data-member]")?.getAttribute("data-member");
    if (memberAttr != null) {
      const i = Number(memberAttr);
      const profile = byCode.get(members[i]?.profileCode);
      if (!profile) return null;
      if (locked.has(i)) return { error: tr("Ovaj deo nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!)) };
      return aimBar(view, members[i], i, profile, p, holeD, pxSize);
    }
    const panelAttr = target.closest("[data-panel]")?.getAttribute("data-panel");
    if (panelAttr != null && panels[Number(panelAttr)]) return aimPlate(view, panels[Number(panelAttr)], Number(panelAttr), p, holeD, pxSize);
    return null;
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    const mouse = e.pointerType === "mouse";
    if (resize) setResize(null);
    // Middle button, or Space + left button, pans the drawing with the mouse.
    const panButton = mouse && (e.button === 1 || (e.button === 0 && spaceHeld));
    if (mouse && e.button !== 0 && !panButton) return;
    if (panButton) e.preventDefault();
    refocus();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size >= 2) {
      // A second finger means zoom/pan, so a bar that was being drawn is dropped.
      if (drag.current?.kind === "draw") cancelDraw();
      if (drag.current?.kind === "box") setMarquee(null);
      const [p1, p2] = [...pointers.current.values()];
      drag.current = { kind: "pinch", lastDist: dist2(p1, p2), lastMid: [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] };
      return;
    }
    const base = { startX: e.clientX, startY: e.clientY, moved: false };
    if (panButton) {
      drag.current = { kind: "pan", ...base, startVb: vb, tap: "none" };
      return;
    }
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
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
    if (platting) {
      const raw = toSvg(e.clientX, e.clientY);
      const onPlate = !!(e.target as Element).closest("[data-panel]");
      const t = drawTarget(raw, null, !snapOn || e.shiftKey);
      drag.current = { kind: "plateDraw", ...base, startP: t.p, fill: onPlate ? null : fillPlateAt(raw), onPlate };
      setCursor(t.p);
      setHint(t.snap);
      setLive(null);
      return;
    }
    if (tool === "measure") {
      // First click sets the start, the second the end; a click after that starts anew.
      const from = measure && !measure.done ? measure.a : null;
      const t = measureTarget(toSvg(e.clientX, e.clientY), from, !snapOn || e.shiftKey);
      setMeasure(from ? { a: from, b: t.p, done: true } : { a: t.p, b: t.p, done: false });
      setHint(t.snap);
      drag.current = null;
      return;
    }
    if (tool === "angle") {
      // Each press sets the next point (snapped like the tape); a fourth starts a new angle.
      const pts = protractor && protractor.pts.length < 3 ? protractor.pts : [];
      const t = measureTarget(toSvg(e.clientX, e.clientY), pts[0] ?? null, !snapOn || e.shiftKey);
      setProtractor({ pts: [...pts, t.p], cursor: null });
      setHint(t.snap);
      drag.current = null;
      return;
    }
    if (editing && tool === "hole") {
      drag.current = null;
      const p = toSvg(e.clientX, e.clientY);
      const aim = aimAt(e.target as Element, p);
      setDrillAim(null);
      if (!aim) return;
      if ("error" in aim) {
        setLive({ p, text: aim.error });
        return;
      }
      const r = drill({ members, panels }, byCode, aim.spot, holeD, drillDepth);
      if ("error" in r) {
        setLive({ p, text: r.error });
        return;
      }
      const through = r.bars + r.plates > 1 ? ` ${tr("kroz {0} dela", r.bars + r.plates)}` : "";
      if (props.onDrawingChange(r.members, r.panels)) setLive({ p, text: tr("Rupa Ø{0}{1}", toUnit(holeD), through) });
      return;
    }
    const resizeAttr = (e.target as Element).closest("[data-resize]")?.getAttribute("data-resize");
    if (resizeAttr && editing) {
      drag.current = null;
      openResize(resizeAttr, e.clientX, e.clientY);
      return;
    }
    const slideAttr = (e.target as Element).closest("[data-slide]")?.getAttribute("data-slide");
    if (slideAttr && editing && !drawing && tool === "select") {
      const [si, kind, sk] = slideAttr.split(":");
      const i = Number(si);
      const thing: SlideThing = { kind: kind === "hole" ? "hole" : "fitting", k: Number(sk) };
      if (members[i] && !locked.has(i) && canSlide(members[i], thing, (c) => itemByCode.get(c))) {
        drag.current = { kind: "slide", ...base, i, thing, start: members, key: nextKey(), at: slideStart(members[i], thing), typed: "" };
        return;
      }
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
    if (editing && tool === "stretch" && memberAttr != null) {
      const i = Number(memberAttr);
      if (locked.has(i)) {
        drag.current = null;
        setLive({ p: toSvg(e.clientX, e.clientY), text: tr("Ovaj deo nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!)) });
        return;
      }
      const startP = toSvg(e.clientX, e.clientY);
      // Ctrl turns "Ceo model" the other way for this pull, as in 3D.
      if (pullWhole !== (e.ctrlKey || e.metaKey)) {
        props.onSelect([i]);
        drag.current = { kind: "stretch", ...base, i, startP, start: members, key: nextKey() };
        return;
      }
      const m = members[i];
      const [a2, b2] = [project(view, m.a), project(view, m.b)];
      const end = (startP[0] - a2[0]) ** 2 + (startP[1] - a2[1]) ** 2 <= (startP[0] - b2[0]) ** 2 + (startP[1] - b2[1]) ** 2 ? "a" : "b";
      const with_ = selSet.has(i) ? sel : [i];
      if (!selSet.has(i)) props.onSelect([i]);
      drag.current = { kind: "pullEnd", ...base, i, end, startP, start: members, startPanels: panels, sel: with_, key: nextKey() };
      return;
    }
    if (!drawing && memberAttr != null) {
      const i = Number(memberAttr);
      if (additive) {
        const whole = pick([i]);
        props.onSelect(selSet.has(i) ? sel.filter((j) => !whole.includes(j)) : [...sel, ...whole.filter((j) => !selSet.has(j))]);
        drag.current = null;
        return;
      }
      // A finger on a piece while viewing may be the start of scrolling the page, so the piece is
      // selected only once the finger lifts without moving.
      if (!editing && !mouse) {
        drag.current = { kind: "pan", ...base, startVb: vb, tap: i };
        return;
      }
      const indices = selSet.has(i) ? sel : pick([i]);
      if (!selSet.has(i)) props.onSelect(indices);
      // In view mode nothing can move, so dragging from a piece with the mouse draws a selection rectangle.
      if (!editing) {
        drag.current = { kind: "box", ...base, a: toSvg(e.clientX, e.clientY), base: [], tap: "none" };
        return;
      }
      drag.current = {
        kind: "move",
        ...base,
        indices,
        startP: toSvg(e.clientX, e.clientY),
        start: members,
        key: nextKey(),
        tap: i,
        rect: selRect(members, indices) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        others: placed(members, new Set(indices)),
      };
      return;
    }
    // A plate: a click selects it; a drag from it still draws a selection rectangle or pans.
    const panelAttr = (e.target as Element).closest("[data-panel]")?.getAttribute("data-panel");
    const panel = panelAttr != null && !drawing ? Number(panelAttr) : undefined;
    if (panel !== undefined && additive && sel.length && tool === "select") {
      // Ctrl+click on a plate with pieces selected: its assembly joins the selection, or a loose
      // plate is added to the pieces, to join them with it (Ctrl+J).
      const owner = plateOwner(members, panels[panel], open);
      if (owner) {
        const whole = assemblyIndices(members, owner);
        props.onSelect(whole.every((i) => selSet.has(i)) ? sel.filter((j) => !whole.includes(j)) : [...sel, ...whole.filter((j) => !selSet.has(j))]);
      } else if (editing) {
        toggleExtra(panel);
      }
      drag.current = null;
      return;
    }
    // A plate of an assembly is picked, and moved, with its whole assembly.
    const owner = panel !== undefined ? plateOwner(members, panels[panel], open) : null;
    if (owner) {
      const whole = assemblyIndices(members, owner);
      const indices = whole.every((i) => selSet.has(i)) ? sel : whole;
      setSelPanel(null);
      if (!editing && !mouse) {
        drag.current = { kind: "pan", ...base, startVb: vb, tap: whole[0] };
        return;
      }
      if (indices !== sel) props.onSelect(indices);
      drag.current = editing
        ? {
            kind: "move",
            ...base,
            indices,
            startP: toSvg(e.clientX, e.clientY),
            start: members,
            key: nextKey(),
            tap: whole[0],
            rect: selRect(members, indices) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 },
            others: placed(members, new Set(indices)),
          }
        : { kind: "box", ...base, a: toSvg(e.clientX, e.clientY), base: [], tap: "none" };
      return;
    }
    if (panel !== undefined && editing && tool === "select" && panels[panel]?.cut) {
      drag.current = { kind: "plate", ...base, k: panel, startP: toSvg(e.clientX, e.clientY), origin: panels[panel].origin, key: nextKey() };
      return;
    }
    if (panel !== undefined) {
      drag.current = mouse
        ? { kind: "box", ...base, a: toSvg(e.clientX, e.clientY), base: additive ? sel : [], tap: "none", panel }
        : { kind: "pan", ...base, startVb: vb, tap: "none", panel };
      return;
    }
    // Empty space: the mouse draws a selection rectangle (like selecting files in Windows);
    // a finger pans. While viewing, the browser takes a one-finger drag to scroll the page and
    // cancels this pointer, so only a tap (clear the selection) or two fingers reach the drawing.
    drag.current = mouse
      ? { kind: "box", ...base, a: toSvg(e.clientX, e.clientY), base: additive ? sel : [], tap: additive ? "none" : "clear" }
      : { kind: "pan", ...base, startVb: vb, tap: "clear" };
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

    if (d?.kind === "plateDraw") {
      const t = drawTarget(toSvg(e.clientX, e.clientY), d.startP, free);
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) >= DRAG_PX) d.moved = true;
      setCursor(t.p);
      setHint(t.snap);
      if (d.moved) {
        setGhostPlate(drawnPlate(d.startP, t.p));
        setLive({ p: t.p, text: tr("{0} × {1} mm", toUnit(Math.abs(t.p[0] - d.startP[0])), toUnit(Math.abs(t.p[1] - d.startP[1]))) });
      }
      return;
    }

    if (!d || (d.kind !== "pinch" && !d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_PX)) {
      if (platting && !d && e.pointerType === "mouse") {
        // Hovering: the opening a click fills, or where a drawn plate would start.
        const raw = toSvg(e.clientX, e.clientY);
        const filled = (e.target as Element).closest("[data-panel]") ? null : fillPlateAt(raw);
        setGhostPlate(filled);
        const t = drawTarget(raw, null, free);
        setCursor(filled ? null : t.p);
        setHint(filled ? null : t.snap);
      } else if (drawing && e.pointerType === "mouse") {
        // Hovering: show where the bar would start.
        const t = drawTarget(toSvg(e.clientX, e.clientY), null, free);
        setCursor(t.p);
        setHint(t.snap);
      } else if (editing && tool === "hole" && !d && e.pointerType === "mouse") {
        const p = toSvg(e.clientX, e.clientY);
        const aim = aimAt(e.target as Element, p);
        setDrillAim(aim && !("error" in aim) ? aim : null);
        setLive(aim && "error" in aim ? { p, text: aim.error } : null);
      } else if (tool === "measure" && !d && e.pointerType === "mouse") {
        const from = measure && !measure.done ? measure.a : null;
        const t = measureTarget(toSvg(e.clientX, e.clientY), from, free);
        setHint(t.snap);
        if (from) setMeasure({ a: from, b: t.p, done: false });
      } else if (tool === "angle" && !d && e.pointerType === "mouse") {
        const pts = protractor && protractor.pts.length < 3 ? protractor.pts : [];
        const t = measureTarget(toSvg(e.clientX, e.clientY), pts[0] ?? null, free);
        setHint(t.snap);
        if (pts.length) setProtractor({ pts, cursor: t.p });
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
    if (d.kind === "slide") {
      slideDrag(d, p, free);
      return;
    }
    if (d.kind === "plate") {
      const step = free ? 1 : 5;
      const du = Math.round((p[0] - d.startP[0]) / step) * step;
      const dv = Math.round((p[1] - d.startP[1]) / step) * step;
      const origin = [...d.origin] as Vec3;
      origin[view.u] += du;
      origin[view.v] += view.flipV ? -dv : dv;
      changePanels(
        panels.map((q, j) => (j === d.k ? { ...q, origin } : q)),
        d.key,
      );
      setLive({ p, text: `↔ ${toUnit(du)}  ↕ ${toUnit(-dv)}` });
      return;
    }
    if (d.kind === "box") {
      // The selection follows the rectangle live, so you see what you are about to pick.
      const hits = pick(boxHits(d.a, p, e.altKey));
      const next = d.base.length ? [...d.base, ...hits.filter((i) => !d.base.includes(i))] : hits;
      if (next.length !== sel.length || next.some((i, k) => i !== sel[k])) props.onSelect(next);
      setMarquee({ a: d.a, b: p, inside: e.altKey });
      setLive({ p, text: `${countPieces(next.length)}${e.altKey ? ` ${tr("· samo ceo deo unutra (Alt)")}` : ""}` });
      return;
    }
    if (d.kind === "pullEnd") {
      pullEndDrag(d, p, free);
      return;
    }
    if (d.kind === "stretch") {
      stretchDrag(d, p, free);
      return;
    }
    if (d.kind === "end") {
      const segs = segments(view, d.start, new Set([d.i]));
      let target: P2;
      let snap: Snap | null = null;
      if (free) target = roundP(p);
      else {
        snap = snapPoint(p, segs, tol, allFaces(new Set([d.i])), d.fixed);
        target = snap ? snap.p : polar(d.fixed, p, STEP);
      }
      const m = d.start[d.i];
      const updated = dragEnd(m, view, d.end, target, byCode.get(m.profileCode)?.kind);
      if (!updated) return;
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

    // Moving the selection: an end that comes near another piece's end, middle or side snaps onto
    // it, or the selection clicks into equal gaps, whichever is closer to where the pointer is.
    const moving = new Set(d.indices);
    const raw: P2 = [p[0] - d.startP[0], p[1] - d.startP[1]];
    let delta: P2 = raw;
    let snap: Snap | null = null;
    let equal = false;
    if (free) delta = roundP(delta);
    else {
      const segs = segments(view, d.start, new Set([...moving, ...offPlane]));
      const fs = allFaces(moving);
      let best = Infinity;
      for (const i of d.indices) {
        for (const q of [project(view, d.start[i].a), project(view, d.start[i].b)]) {
          const s = snapPoint([q[0] + delta[0], q[1] + delta[1]], segs, tol, fs, null, false);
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
      // Per axis: line the box up with other pieces' edges or centres, or click into equal gaps
      // on both sides (or along a row), whichever needs the smaller correction.
      const g = grid(raw, STEP);
      const t = shiftRect(d.rect, g);
      const eq = snapEqualGaps(t, d.others, tol);
      const al = snapAlign(t, d.others, tol);
      const fitted: P2 = [...g];
      let any = false;
      let eqUsed = false;
      for (const k of [0, 1] as const) {
        const e = (k === 0 ? eq.axes.h : eq.axes.v) ? eq.d[k] : null;
        const a = al.d[k];
        const c = e !== null && (a === null || Math.abs(e) <= Math.abs(a)) ? e : a;
        if (c === null) continue;
        fitted[k] = round1(g[k] + c);
        any = true;
        if (c === e) eqUsed = true;
      }
      // A piece's end onto another's end, middle or side wins only when it is closer to the pointer.
      if (any && (!snap || dist2(fitted, raw) < dist2(delta, raw))) {
        delta = fitted;
        snap = null;
        equal = eqUsed;
      } else if (!snap) {
        delta = g;
      }
    }
    const wd = worldDelta(view, delta);
    onChange(
      d.start.map((m, j) => (moving.has(j) ? translate(m, wd) : m)),
      d.key,
    );
    setHint(snap);
    setLive({ p, text: tr("pomeraj → {0}  ↑ {1} mm{2}", toUnit(delta[0]), toUnit(-delta[1]), equal ? `  ${tr("· jednaki razmaci")}` : "") });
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
    if (d.moved) props.onDragEnd();
    if (d.kind === "box") {
      setMarquee(null);
      if (e.type === "pointercancel") props.onSelect(d.base);
      else if (!d.moved && d.panel !== undefined) pickPanel(d.panel);
      else if (!d.moved && d.tap === "clear") {
        props.onSelect([]);
        setSelPanel(null);
      }
      return;
    }
    if (d.kind === "plateDraw") {
      setGhostPlate(null);
      if (e.type === "pointercancel") return;
      if (d.moved) {
        const plate = drawnPlate(d.startP, drawTarget(toSvg(e.clientX, e.clientY), d.startP, !snapOn || e.shiftKey).p);
        if (plate) putNewPlate(plate);
      } else if (d.fill) putNewPlate(d.fill);
      else if (d.onPlate) {
        void showMessage({
          title: tr("Ovde već ima ploča"),
          message: tr("Za drugu ploču preko nje pritisni na jedan ugao, vuci do suprotnog i pusti. Postojeću menjaš desnim klikom."),
        });
      } else {
        void showMessage({
          title: tr("Ovde nema otvora"),
          message: tr("Klikni unutar rama da ga ispuniš pločom, ili pritisni na jedan ugao ploče, vuci do suprotnog i pusti."),
        });
      }
      return;
    }
    if (d.kind === "draw") {
      setDrawStart(null);
      if (d.moved && e.type !== "pointercancel") {
        finishDraw(d.startP, d.depth, drawTarget(toSvg(e.clientX, e.clientY), d.startP, !snapOn || e.shiftKey).p);
      }
      return;
    }
    if (d.kind === "plate") {
      if (!d.moved) pickPanel(d.k);
      return;
    }
    if (d.moved || e.type === "pointercancel") return;
    if (d.kind === "pan") {
      if (d.panel !== undefined) pickPanel(d.panel);
      else if (d.tap === "clear") {
        props.onSelect([]);
        setSelPanel(null);
      } else if (typeof d.tap === "number") props.onSelect(pick([d.tap]));
    } else if (d.kind === "move" && sel.length > 1) {
      props.onSelect(pick([d.tap]));
    } else if (d.kind === "slide") {
      props.onSelect(pick([d.i]));
    }
  }

  /** A hole or fitting follows the pointer along its bar, catching on the ends, the middle and the others (Shift: freely). */
  function slideDrag(d: Extract<Drag, { kind: "slide" }>, p: P2, free: boolean) {
    const m = d.start[d.i];
    const [a2, b2] = [project(view, m.a), project(view, m.b)];
    const seen = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
    if (seen < 1) {
      setLive({ p, text: tr("Ova šipka se ovde vidi s kraja: pomeri je u drugom pogledu") });
      return;
    }
    const len = distance(m.a, m.b);
    const raw = (((p[0] - a2[0]) * (b2[0] - a2[0]) + (p[1] - a2[1]) * (b2[1] - a2[1])) / (seen * seen)) * len;
    const s = slideAt(m, d.thing, raw, free ? 0 : (SLIDE_PX * pxSize * len) / seen);
    d.at = s.at;
    onChange(
      d.start.map((x, j) => (j === d.i ? slidTo(x, d.thing, s.at) : x)),
      d.key,
    );
    const t = s.at / len;
    setLive({
      p: [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t],
      text: `${slideText(m, s)}${d.typed ? ` ${tr("· {0} mm od bližeg kraja, Enter", d.typed)}` : ` ${tr("· kucaj meru od bližeg kraja")}`}`,
    });
  }

  /** Keys while a hole or fitting is dragged: a measure from the nearer end, Enter puts it there, Escape puts it back. */
  function slideKey(d: Extract<Drag, { kind: "slide" }>, key: string): boolean {
    const m = d.start[d.i];
    const done = () => {
      drag.current = null;
      setLive(null);
      props.onDragEnd();
    };
    if (key === "Escape") {
      if (d.moved) onChange(d.start, d.key);
      done();
    } else if (key === "Enter") {
      const mm = parseLength(d.typed);
      const t = mm === null ? null : typedSlide(m, d.thing, d.at, mm);
      if (!t) return true;
      onChange(
        d.start.map((x, j) => (j === d.i ? slidTo(x, d.thing, t.at) : x)),
        d.key,
      );
      done();
    } else if (key === "Backspace") d.typed = d.typed.slice(0, -1);
    else if (/^[0-9.,/ ]$/.test(key) && (d.typed || key !== " ")) d.typed += key;
    else return false;
    if (drag.current === d) {
      const len = distance(m.a, m.b);
      const [a2, b2] = [project(view, m.a), project(view, m.b)];
      const t = d.at / len;
      setLive({
        p: [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t],
        text: `${slideText(m, { at: d.at, label: null })}${d.typed ? ` ${tr("· {0} mm od bližeg kraja, Enter", d.typed)}` : ""}`,
      });
    }
    return true;
  }

  /** The nearer end of a piece follows the pointer along the piece: it gets longer or shorter by whole 10 mm (Shift: by 1 mm). */
  function pullEndDrag(d: Extract<Drag, { kind: "pullEnd" }>, p: P2, free: boolean) {
    const m = d.start[d.i];
    const [a2, b2] = [project(view, m.a), project(view, m.b)];
    const seen = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
    const length = distance(m.a, m.b);
    if (seen < 1 || length < 1) {
      setLive({ p, text: tr("Ova šipka se ovde vidi s kraja: povuci je u drugom pogledu") });
      return;
    }
    const sign = d.end === "b" ? 1 : -1;
    const dir: Vec3 = [0, 1, 2].map((k) => (sign * (m.b[k] - m.a[k])) / length) as Vec3;
    const along: P2 = [(sign * (b2[0] - a2[0])) / seen, (sign * (b2[1] - a2[1])) / seen];
    const raw = (((p[0] - d.startP[0]) * along[0] + (p[1] - d.startP[1]) * along[1]) * length) / seen;
    const delta = free ? round1(raw) : Math.round(raw / STEP) * STEP;
    const spot = { kind: "bar" as const, index: d.i, end: d.end, p: m[d.end], dir, length };
    const r = pulled({ members: d.start, panels: d.startPanels }, pulledWith(d.start, d.sel, spot, false), dir, delta);
    if ("error" in r) {
      props.onDrawingChange(d.start, d.startPanels, d.key);
      setLive({ p, text: r.error });
      return;
    }
    props.onDrawingChange(r.members, r.panels, d.key);
    setLive({ p, text: tr("{0} mm ({1}{2})", toUnit(length + delta), delta >= 0 ? "+" : "−", measured(Math.abs(delta))) });
  }

  /**
   * Pulling a piece sideways or up and down: the piece and everything on its side of the model (away
   * from the middle) moves with the pointer, and the pieces running across get longer or shorter.
   */
  function stretchDrag(d: Extract<Drag, { kind: "stretch" }>, p: P2, free: boolean) {
    const raw: P2 = [p[0] - d.startP[0], p[1] - d.startP[1]];
    const horizontal = Math.abs(raw[0]) >= Math.abs(raw[1]);
    const axis = unit(worldDelta(view, horizontal ? [1, 0] : [0, -1]));
    const m = d.start[d.i];
    const ts = d.start.flatMap((x) => [dot3(x.a, axis), dot3(x.b, axis)]);
    const centre = (Math.min(...ts) + Math.max(...ts)) / 2;
    const [p0, p1] = [dot3(m.a, axis), dot3(m.b, axis)].sort((x, y) => x - y);
    const pulled = dot3(worldDelta(view, raw), axis);
    const mid = (p0 + p1) / 2;
    const positive = Math.abs(mid - centre) > 0.5 ? mid > centre : pulled >= 0;
    const dir: Vec3 = positive ? axis : [-axis[0], -axis[1], -axis[2]];
    // The piece and everything beyond it moves; the cut goes through the widest gap before it.
    const at = positive ? pullCut(d.start, dir, p0, centre) : pullCut(d.start, dir, -p1, -centre);
    let delta = positive ? pulled : -pulled;
    delta = free ? round1(delta) : Math.round(delta / STEP) * STEP;
    const gap = at === null ? null : stretchGap(d.start, dir, at);
    const dimName = tr(AXIS_DIMS[horizontal ? view.u : view.v]);
    if (at === null || !gap) {
      onChange(d.start, d.key);
      setLive({ p, text: tr("Ovaj deo ide celom dužinom: vuci ga popreko ili uhvati deo na kraju") });
      return;
    }
    delta = Math.max(delta, -Math.floor(gap.hi - gap.lo - MIN_GAP));
    const r = stretch(d.start, dir, at, delta);
    if ("error" in r) {
      onChange(d.start, d.key);
      setLive({ p, text: r.error });
      return;
    }
    onChange(r.members, d.key);
    const b = boundsOf(view, r.members, byCode);
    const size = horizontal ? b.maxX - b.minX : b.maxY - b.minY;
    setLive({ p, text: tr("{0}{1} mm · {2} {3} mm", delta >= 0 ? "+" : "−", measured(Math.abs(delta)), dimName, toUnit(size)) });
  }

  function pickPanel(k: number) {
    props.onSelect([]);
    setSelPanel(k);
  }

  function deleteSelected() {
    if (!editing || !sel.length) return;
    const r = withoutPieces(members, panels, sel);
    if (!props.onDrawingChange(r.members, r.panels)) return;
    if (r.panels.length < panels.length) setSelPanel(null);
    props.onSelect([]);
  }

  function onDoubleClick(e: ReactMouseEvent<SVGSVGElement>) {
    if (tool !== "select") return;
    // The drawing captures the pointer while a piece is pressed, so the event's target is the drawing
    // itself: find the piece under the pointer instead.
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest("[data-member]"));
    const attr = hit?.closest("[data-member]")?.getAttribute("data-member");
    const i = attr != null ? Number(attr) : null;
    // A plate of an assembly opens it too, with the plate picked.
    const plateAttr =
      i === null
        ? document
            .elementsFromPoint(e.clientX, e.clientY)
            .find((el) => el.closest("[data-panel]"))
            ?.closest("[data-panel]")
            ?.getAttribute("data-panel")
        : null;
    const k = plateAttr != null ? Number(plateAttr) : null;
    if (i === null && k === null) assemblies.exit();
    else assemblies.enterAt(i, k);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // In a field the keys belong to the text in it: Backspace takes a letter, not the chosen pieces.
    if (isTextField(e.target) || (e.target as HTMLElement).tagName === "SELECT") return;
    const sliding = drag.current;
    if (sliding?.kind === "slide" && slideKey(sliding, e.key)) {
      e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === " ") {
      // On a button reached with Tab, Space presses it.
      if ((e.target as HTMLElement).closest("button, input")) return;
      // Space + drag pans with the mouse; keep the page from scrolling.
      e.preventDefault();
      if (!spaceHeld) setSpaceHeld(true);
      return;
    }
    if (e.key === "Escape") {
      const d = drag.current;
      if (d?.kind === "plateDraw") {
        drag.current = null;
        setGhostPlate(null);
        setLive(null);
        return;
      }
      if (d?.kind === "pullEnd" || d?.kind === "stretch") {
        // Escape while pulling puts the drawing back as it was.
        drag.current = null;
        if (d.moved && d.kind === "pullEnd") props.onDrawingChange(d.start, d.startPanels, d.key);
        else if (d.moved) onChange(d.start, d.key);
        setLive(null);
        return;
      }
      if (d?.kind === "box") {
        // Escape while dragging a selection rectangle puts the previous selection back.
        drag.current = null;
        setMarquee(null);
        setLive(null);
        props.onSelect(d.base);
        return;
      }
      if (drawStart) cancelDraw();
      else if (measure) setMeasure(null);
      else if (protractor) setProtractor(null);
      else if (tool !== "select") setTool("select");
      else if (open && !sel.length) assemblies.exit();
      else {
        props.onSelect([]);
        setSelPanel(null);
      }
      setLive(null);
      setHint(null);
      return;
    }
    const key = e.key.toLowerCase();
    if (mod && key === "a") {
      e.preventDefault();
      props.onSelect(everything());
      return;
    }
    // Copying is harmless, so it works in view mode too (e.g. to paste into another project).
    if (mod && key === "c") {
      e.preventDefault();
      copySelection();
      return;
    }
    if (!editing) return;
    if (mod && (key === "j" || key === "g")) {
      // Ctrl+J (as in Blender) or Ctrl+G joins into an assembly; with Shift it splits.
      e.preventDefault();
      if (e.shiftKey) assemblies.split();
      else assemblies.startJoin();
      return;
    }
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
      if (activePanel !== null) removePanel(activePanel);
      else deleteSelected();
    } else if (e.key in ARROWS && activePanel !== null && panels[activePanel].cut) {
      // A plate of its own shape is nudged like the pieces.
      e.preventDefault();
      const step = e.shiftKey ? 1 : mod ? 100 : 10;
      const [dx, dy] = ARROWS[e.key];
      const wd = worldDelta(view, [dx * step, dy * step]);
      const k = activePanel;
      changePanels(
        panels.map((q, j) => (j === k ? { ...q, origin: q.origin.map((c, i) => Math.round((c + wd[i]) * 10) / 10) as Vec3 } : q)),
        `nudge-plate:${view.key}:${k}`,
      );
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

  /** Turns piece `i` in the view about the end that stays, with the plates on it, as the 3D turn tool does. */
  function turnPiece(i: number, deg: number, anchor: End) {
    const next = changed({ members, panels }, byCode, { members: [i], plate: null }, turnInView(view, members[i][anchor], deg));
    props.onDrawingChange(next.members, next.panels);
  }
  const spreadAlong = (axis: Axis) => distributeShifts(members, sel, byCode, axis, open);
  /** Holes that go on through what lies behind a bar change plates too. */
  const beyond = { panels, apply: (next: MemberDraft[], nextPanels: PanelDraft[]) => void props.onDrawingChange(next, nextPanels) };

  // ---- drawing ----
  const shapes = members
    .map((m, i) => {
      const profile = byCode.get(m.profileCode);
      if (!profile) return null;
      const t = viewHalf(view, m, profile).across * 2;
      const a = project(view, m.a);
      const b = project(view, m.b);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2d = Math.hypot(dx, dy);
      const depth = (m.a[view.depth] + m.b[view.depth]) / 2;
      const round = profile.kind === "round_tube" || profile.kind === "round_bar";
      const points = outline(view, m, profile, cuts[i]);
      const sec = sectionMarks(view, m, profile, cuts[i]);
      return {
        i,
        m,
        a,
        b,
        t,
        len2d,
        depth,
        round,
        points,
        sec,
        dim: offPlane.has(i) || locked.has(i),
        holes: holeMarks(view, m, profile),
        fits: fittingMarks(view, m, profile, (c) => itemByCode.get(c)),
      };
    })
    .filter((s) => s !== null)
    .sort((s1, s2) => s1.depth - s2.depth);

  const minorStep = GRID_STEPS.find((s) => s / pxSize >= 14) ?? 10000;
  const majorStep = minorStep * 5;
  const fs = 11.5 * pxSize;
  /** A dashed box around each assembly selected whole, and around the open one. */
  const assemblyBoxes = [...new Set([...wholeAssemblies(members, sel, open), ...(open ? [open] : [])])].flatMap((name) => {
    const list = assemblyIndices(members, name)
      .filter((i) => !offPlane.has(i))
      .map((i) => members[i]);
    if (!list.length) return [];
    const b = boundsOf(view, list, byCode);
    const pad = 6 * pxSize;
    return [{ name, open: name === open, x: b.minX - pad, y: b.minY - pad, w: b.maxX - b.minX + 2 * pad, h: b.maxY - b.minY + 2 * pad }];
  });
  const bounds = members.length ? boundsOf(view, members, byCode) : null;
  const handleR = (coarse ? 11 : 7) * pxSize;
  const single = sel.length === 1 ? shapes.find((s) => s.i === sel[0]) : undefined;

  // Clear distances from the selection to its neighbours, live while moving it.
  const selBox = tool === "select" && sel.length ? selRect(members, sel) : null;
  const gaps: Gap[] = selBox && sel.length <= 60 ? neighborGaps(selBox, placed(members, selSet)) : [];

  return (
    <div
      ref={wrapRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === " ") setSpaceHeld(false);
      }}
      onBlur={() => setSpaceHeld(false)}
      onPointerDownCapture={() => {
        // A measure just typed under the drawing goes in before what is pressed works with the pieces.
        const field = document.activeElement;
        if (isTextField(field) && wrapRef.current?.contains(field)) flushSync(() => (field as HTMLElement).blur());
      }}
      className="space-y-2 outline-none"
    >
      <div
        className="flex flex-wrap items-center gap-2"
        // The keys belong to the drawing again once a tool is taken.
        onClick={refocus}
      >
        <Segmented value={viewKey} onChange={switchView} options={VIEWS.map((v) => ({ value: v.key, label: v.short }))} />
        <Segmented
          value={tool}
          onChange={(t) => {
            setTool(t);
            setDrawStart(null);
            setGhostPlate(null);
            setCursor(null);
            setLive(null);
            setHint(null);
            if (t !== "measure") setMeasure(null);
            setProtractor(null);
            setDrillAim(null);
          }}
          options={[
            { value: "select", label: tr("↖ Izbor") },
            ...(editing ? [{ value: "draw" as const, label: tr("✏ Crtaj") }] : []),
            ...(editing ? [{ value: "plate" as const, label: tr("▭ Ploča") }] : []),
            ...(editing ? [{ value: "hole" as const, label: tr("◎ Rupa") }] : []),
            ...(editing ? [{ value: "stretch" as const, label: tr("⇥ Povuci") }] : []),
            { value: "measure", label: tr("📏 Meri") },
            { value: "angle", label: tr("📐 Ugao") },
          ]}
        />
        {editing && (
          <>
            <button
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${snapOn ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-400"}`}
              onClick={() => setSnapOn(!snapOn)}
              title={tr("Lepljenje za krajeve, sredine i stranice drugih delova, prave uglove i okrugle mere. Shift privremeno isključuje.")}
            >
              {tr("🧲 Lepljenje {0}", snapOn ? tr("uklj.") : tr("isklj."))}
            </button>
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400"
              onClick={() => openAddDialog(null)}
              title={tr("Početak, dužina i ugao ukucani umesto crtanja (i desni klik na crtež)")}
            >
              {tr("+ Šipka po merama")}
            </button>
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400"
              onClick={() => openParts(null)}
              title={tr("Ubaci deo koji si sačuvao (desni klik na izabrane delove → Sačuvaj kao moj deo)")}
            >
              {tr("★ Moji delovi")}
            </button>
            <div className="flex">
              <IconBtn label={tr("Poništi (Ctrl+Z)")} disabled={!props.canUndo} onClick={props.onUndo}>
                ↶
              </IconBtn>
              <IconBtn label={tr("Vrati (Ctrl+Y)")} disabled={!props.canRedo} onClick={props.onRedo}>
                ↷
              </IconBtn>
            </div>
          </>
        )}
        <button
          className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${posOn ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-400 hover:border-steel-400"}`}
          onClick={() => setPosOn(!posOn)}
          aria-pressed={posOn}
          title={tr("Brojevi pozicija iz krojne liste na delovima")}
        >
          {tr("# Pozicije")}
        </button>
        <div className="flex">
          <IconBtn label={tr("Umanji")} onClick={() => zoomCenter(1.25)}>
            −
          </IconBtn>
          <IconBtn label={tr("Uvećaj")} onClick={() => zoomCenter(0.8)}>
            +
          </IconBtn>
          <IconBtn label={tr("Uklopi ceo crtež")} onClick={fit}>
            ⤢
          </IconBtn>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <span className="rounded-full bg-spark-500/15 px-2.5 py-1 text-xs font-semibold text-spark-300">{tr("Režim uređivanja")}</span>
              {props.saveStatus}
              <button className="btn btn-ghost" onClick={props.onCancel} disabled={props.saving}>
                {tr("Otkaži")}
              </button>
              <button className="btn btn-primary" onClick={props.onSave} disabled={props.saving}>
                {props.saving ? tr("Čuvam…") : props.saveLabel}
              </button>
            </>
          ) : (
            <button className="btn btn-ghost" onClick={props.onStartEdit} title={props.editHint}>
              {tr("✎ Uredi")}
            </button>
          )}
        </div>
      </div>

      {(planes.length >= 2 || plane !== null) && (
        <PlaneBar
          axis={tr(AXIS_DIMS[view.depth])}
          planes={planes}
          value={plane}
          onChange={(v) => {
            setPlane(v);
            // Pieces in other planes can no longer be clicked, so they leave the selection.
            if (v !== null) props.onSelect([]);
          }}
        />
      )}

      <div className={`drawing-area relative overflow-hidden rounded-lg bg-[#0c3a66] ${editing ? "ring-2 ring-spark-500/70" : "ring-1 ring-sky-200/10"}`}>
        {/* The hints for the tool lie over the top of the drawing, so the drawing never moves under
            the pointer when a tool is picked. */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-col gap-2">
          {open && (
            <OpenAssemblyBar
              open={open}
              copies={assemblies.reach}
              onOpen={assemblies.enter}
              onExit={assemblies.exit}
              className="pointer-events-auto self-start"
            />
          )}
          {plane !== null && (
            <div className="self-start rounded bg-steel-950/80 px-2 py-1 text-xs text-sky-100">
              {tr("Radna ravan:")} <b>{planeLabel(plane)}</b> {tr("· ostali delovi su prigušeni")}
            </div>
          )}
          {tool === "measure" && (
            <div className="rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              {/* All the steps share one cell, so the drawing does not jump when the text changes. */}
              <span className="grid">
                {[
                  tr("Klikni prvu tačku, pa drugu. Lepi se za krajeve, uglove i ivice delova (Shift isključuje); vodoravno i uspravno se samo poravna."),
                  tr("Klikni drugu tačku. Do nje možeš da zumiraš točkićem i pomeriš crtež srednjim tasterom. Esc ili desni klik poništava."),
                  tr("Novi klik počinje novo merenje. Esc ili desni klik briše merenje."),
                ].map((t, k) => (
                  <span key={k} className={`col-start-1 row-start-1 ${k === (!measure ? 0 : measure.done ? 2 : 1) ? "" : "invisible"}`}>
                    {t}
                  </span>
                ))}
              </span>
            </div>
          )}

          {tool === "angle" && (
            <div className="rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              {/* All the steps share one cell, so the drawing does not jump when the text changes. */}
              <span className="grid">
                {[
                  tr(
                    "Klikni teme ugla (gde se šipke sastaju), pa po jednu tačku na svakom kraku. Lepi se za krajeve, uglove i ivice delova (Shift isključuje).",
                  ),
                  tr("Klikni tačku na prvom kraku. Esc ili desni klik poništava."),
                  tr("Klikni tačku na drugom kraku. Esc ili desni klik poništava."),
                  tr("Ugao je na crtežu, uz dopunu do 180°. Novi klik počinje novo merenje, Esc ili desni klik ga briše."),
                ].map((t, k) => (
                  <span key={k} className={`col-start-1 row-start-1 ${k === Math.min(protractor?.pts.length ?? 0, 3) ? "" : "invisible"}`}>
                    {tr("{0} Ovo je ugao kako se vidi u ovom pogledu; za šipke koje ne leže u njemu izmeri u 3D.", t)}
                  </span>
                ))}
              </span>
            </div>
          )}

          {editing && tool === "hole" && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              <label className="flex items-center gap-1.5">
                {tr("Prečnik")}
                <span className="w-24">
                  <NumberField value={holeD} min={1} max={100} unit="Ø" onChange={setHoleD} className="[&_input]:py-1 [&_input]:text-xs" />
                </span>
              </label>
              <Choice<DrillDepth>
                label={tr("Dubina")}
                value={drillDepth}
                onChange={setDrillDepth}
                options={[
                  { value: "wall", label: tr("Jedan zid"), title: tr("Samo zid cevi okrenut ka tebi") },
                  { value: "bar", label: tr("Cela šipka"), title: tr("Burgija prolazi kroz oba zida cevi") },
                  { value: "all", label: tr("I deo ispod"), title: tr("Rupa ide dalje kroz šipke i ploče koje leže iza ovog dela, u istoj liniji") },
                ]}
              />
              <span>{tr("Klikni na šipku ili ploču: rupa se buši pravo u crtež, sa strane koja gleda ka tebi. Lepi se za sredinu i postojeće rupe.")}</span>
            </div>
          )}

          {editing && tool === "stretch" && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              <button
                className={`rounded border px-2 py-0.5 font-semibold ${pullWhole ? "border-spark-500 bg-spark-500/20 text-spark-200" : "border-steel-600 text-steel-300 hover:border-steel-400"}`}
                aria-pressed={pullWhole}
                title={tr("Sve iza povučenog kraja ide zajedno, pa se ceo model razvlači (Ctrl)")}
                onClick={() => setPullWhole(!pullWhole)}
              >
                {tr("↔ Ceo model")}
              </button>
              <span>
                {tr(
                  "{0} Po 10 mm, Shift po 1 mm. Tačnu meru upiši klikom na kotu.",
                  pullWhole
                    ? tr("Uhvati deo na ivici (nogu, stub, stranicu) i vuci: on i sve iza njega se pomera, a šipke koje idu preko se produžavaju ili skraćuju.")
                    : tr(
                        "Uhvati šipku bliže kraju koji povlačiš i vuci: produžava se ili skraćuje, a izabrane paralelne šipke idu zajedno. Ctrl razvlači ceo model.",
                      ),
                )}
              </span>
            </div>
          )}

          {platting && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              <select
                className="input w-52 py-1 text-xs"
                aria-label={tr("Materijal ploče")}
                value={plateMaterial}
                onChange={(e) => setPlateMaterial(e.target.value)}
              >
                {PANEL_MATERIALS.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
              <span>
                {tr(
                  "Klikni unutar rama da ga ispuniš: ploča prati ram kad mu promeniš meru. Ili pritisni na jedan ugao, vuci do suprotnog i pusti. Oblik i rupe daješ desnim klikom na ploču.",
                )}
              </span>
            </div>
          )}
          {drawing && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              <span className="w-56">
                <ProfileSelect profiles={profiles} value={drawProfile} onChange={setDrawProfile} className="input py-1 text-xs" />
              </span>
              {/* Both texts take the same space, so the drawing does not jump under the pointer when a
                  drag starts and the text changes. */}
              <span className="grid">
                <span className={`col-start-1 row-start-1 ${drawStart ? "invisible" : ""}`}>
                  {tr("Pritisni na početak šipke, drži i vuci do kraja, pa pusti. Kraj se lepi za krajeve, sredine i stranice drugih delova.")}
                </span>
                <span className={`col-start-1 row-start-1 ${drawStart ? "" : "invisible"}`}>{tr("Vuci do kraja šipke i pusti. Esc odustaje.")}</span>
              </span>
            </div>
          )}
        </div>
        <svg
          ref={svgRef}
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
          // While viewing, one finger scrolls the page (the drawing is most of a phone screen) and two
          // fingers move the drawing, like an embedded map; editing and measuring take every touch.
          className={`block h-full w-full select-none ${editing || tool !== "select" ? "touch-none" : "touch-pan-x touch-pan-y"}`}
          style={{
            cursor: spaceHeld ? "grab" : drawing || platting || tool === "measure" || tool === "angle" ? "crosshair" : "default",
            fontFamily: "var(--font-geist-mono), monospace",
          }}
          onPointerDown={onPointerDown}
          onMouseDown={(e) => {
            // Middle button pans; stop the browser's auto-scroll. The left one has set the focus on
            // pointer down, also in the field of a dimension; the browser must not take it from there.
            if (e.button !== 2) e.preventDefault();
          }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
          onPointerLeave={() => {
            hoverP.current = null;
            if (!drag.current) {
              setCursor(null);
              if (drawing || tool === "measure" || tool === "angle") setHint(null);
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

          {panels
            .map((p, k) => ({ p, k, depth: panelDepth(view, p) }))
            .sort((x, y) => x.depth - y.depth)
            .map(({ p, k }) => {
              const color = PANEL_COLORS[panelMaterial(p.material).kind];
              const on = activePanel === k || extraSet.has(k) || wholeSel.some((path) => within(p.assembly, path));
              const still = plateLocked(p, open);
              return (
                <g key={`panel${k}`} opacity={still ? 0.22 : 1}>
                  <path
                    data-panel={still ? undefined : k}
                    d={panelPath(view, p)}
                    fillRule="evenodd"
                    fill={on ? "rgba(255,138,61,0.35)" : color.fill}
                    fillOpacity={on ? 1 : 0.28}
                    stroke={on ? "#ff8a3d" : color.stroke}
                    strokeWidth={on ? 2 : 1}
                    strokeDasharray={on ? undefined : "6 3"}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents={still || drawing || tool === "measure" || tool === "angle" ? "none" : undefined}
                    style={{ cursor: platting || (editing && tool === "hole") ? "crosshair" : "pointer" }}
                  >
                    <title>{`${p.label || tr("Ploča")} · ${panelMaterial(p.material).label}${p.assembly ? ` ${tr("· sklop „{0}“", titleOf(p.assembly))}` : ""}`}</title>
                  </path>
                  {/* Drilled holes stand out as on the bars; the plate's own fill is too faint to show them. */}
                  {panelHoles(view, p).map((h, j) => (
                    <circle
                      key={j}
                      cx={h.c[0]}
                      cy={h.c[1]}
                      r={h.r}
                      fill="#04213d"
                      stroke={on ? "#ff8a3d" : color.stroke}
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  ))}
                </g>
              );
            })}

          {shapes.map((s) => {
            const isSel = selSet.has(s.i);
            const isHi = !isSel && highlight !== null && memberPos[s.i] === highlight;
            const fill = isSel ? "rgba(255,138,61,0.5)" : isHi ? "rgba(255,178,125,0.28)" : "rgba(186,230,253,0.12)";
            const stroke = isSel ? "#ff8a3d" : isHi ? "#ffb27d" : "#e0f2fe";
            const cur =
              drawing || tool === "measure" || tool === "angle" || (editing && tool === "hole")
                ? "crosshair"
                : editing && tool === "stretch"
                  ? "col-resize"
                  : editing
                    ? "move"
                    : "pointer";
            return (
              <g key={s.i} data-member={s.dim ? undefined : s.i} style={{ cursor: cur }} opacity={s.dim ? 0.22 : 1} pointerEvents={s.dim ? "none" : undefined}>
                {s.sec.endOn ? (
                  // Seen end-on, the real section (an L, a U, a ring); its box stays the place to click.
                  <>
                    <polygon points={s.points.map((p) => p.join(",")).join(" ")} fill="transparent" stroke="none" />
                    <path d={s.sec.endOn} fillRule="evenodd" fill={fill} stroke={stroke} strokeWidth={isSel ? 2 : 1} vectorEffect="non-scaling-stroke" />
                  </>
                ) : s.round && s.len2d < 0.5 ? (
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
                {s.sec.lines.map((l, k) => (
                  <line
                    key={`e${k}`}
                    x1={l.p[0]}
                    y1={l.p[1]}
                    x2={l.q[0]}
                    y2={l.q[1]}
                    stroke={stroke}
                    strokeWidth={1}
                    strokeOpacity={l.hidden ? 0.6 : 0.9}
                    strokeDasharray={l.hidden ? "5 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.holes.circles.map((h, k) => (
                  <circle
                    key={`h${k}`}
                    cx={h.c[0]}
                    cy={h.c[1]}
                    r={h.r}
                    fill="#04213d"
                    stroke={stroke}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.holes.lines.map((h, k) => (
                  <line
                    key={`l${k}`}
                    x1={h.p[0]}
                    y1={h.p[1]}
                    x2={h.q[0]}
                    y2={h.q[1]}
                    stroke={stroke}
                    strokeWidth={1}
                    strokeDasharray="4 2"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.fits.map((f, k) => (
                  <polygon
                    key={`f${k}`}
                    points={f.points.map((p) => p.join(",")).join(" ")}
                    fill="rgba(201,162,39,0.55)"
                    stroke="#f0d070"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                  />
                ))}
                {s.len2d >= 0.5 && (
                  <line x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} stroke="transparent" strokeWidth={coarse ? 22 : 14} vectorEffect="non-scaling-stroke" />
                )}
                {/* Over the piece, holes and hardware to drag along it. */}
                {editing && tool === "select" && !s.dim && s.len2d >= 0.5 && (
                  <g className="cursor-grab" fill="transparent">
                    {s.holes.circles.map((h) => (
                      <circle key={`hh${h.k}`} data-slide={`${s.i}:hole:${h.k}`} cx={h.c[0]} cy={h.c[1]} r={Math.max(h.r, 5 * pxSize)} />
                    ))}
                    {s.holes.lines.map((h) => (
                      <line
                        key={`hl${h.k}`}
                        data-slide={`${s.i}:hole:${h.k}`}
                        x1={h.p[0]}
                        y1={h.p[1]}
                        x2={h.q[0]}
                        y2={h.q[1]}
                        stroke="transparent"
                        strokeWidth={10}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    {s.fits
                      .filter((f) => canSlide(s.m, { kind: "fitting", k: f.fit }, (c) => itemByCode.get(c)))
                      .map((f, k) => (
                        <polygon key={`hf${k}`} data-slide={`${s.i}:fitting:${f.fit}`} points={f.points.map((q) => q.join(",")).join(" ")} />
                      ))}
                  </g>
                )}
              </g>
            );
          })}

          {posOn &&
            placeBalloons(
              shapes.filter((s) => !s.dim && memberPos[s.i] != null).map((s) => ({ pos: memberPos[s.i], a: s.a, b: s.b })),
              9 * pxSize,
            ).map((b) => {
              const hi = highlight === b.pos;
              return (
                <g key={`pos${b.pos}`} pointerEvents="none">
                  <circle
                    cx={b.x}
                    cy={b.y}
                    r={9 * pxSize}
                    fill={hi ? "#ff8a3d" : "#0c3a66"}
                    stroke="#e0f2fe"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={b.x}
                    y={b.y}
                    fontSize={b.pos > 99 ? fs * 0.75 : fs * 0.95}
                    fill="#f0f9ff"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontWeight={600}
                  >
                    {b.pos}
                  </text>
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
                  pointerEvents={editing && tool === "select" ? "auto" : "none"}
                  data-resize={`p${s.i}`}
                  style={editing ? { cursor: "pointer", textDecoration: "underline dotted" } : undefined}
                  stroke="#0c3a66"
                  strokeWidth={fs * 0.3}
                  paintOrder="stroke"
                >
                  {editing && <title>{tr("Klikni da upišeš novu dužinu")}</title>}
                  {toUnit(cuts[s.i].longMm)}
                </text>
              );
            })}

          {bounds && (
            <>
              <DimH x1={bounds.minX} x2={bounds.maxX} y={bounds.maxY + fs * 2.4} fs={fs} label={toUnit(bounds.maxX - bounds.minX)} />
              <DimV y1={bounds.minY} y2={bounds.maxY} x={bounds.minX - fs * 2.4} fs={fs} label={toUnit(bounds.maxY - bounds.minY)} />
              {editing && tool === "select" && (
                <>
                  <DimHit
                    which="w"
                    cx={(bounds.minX + bounds.maxX) / 2}
                    cy={bounds.maxY + fs * 2.4 - fs * 0.7}
                    w={fs * 0.62 * toUnit(bounds.maxX - bounds.minX).length + fs}
                    h={fs * 1.35}
                    px={pxSize}
                  />
                  <DimHit
                    which="h"
                    cx={bounds.minX - fs * 2.4 - fs * 0.7}
                    cy={(bounds.minY + bounds.maxY) / 2}
                    w={fs * 1.35}
                    h={fs * 0.62 * toUnit(bounds.maxY - bounds.minY).length + fs}
                    px={pxSize}
                  />
                </>
              )}
            </>
          )}

          {gaps.map((g, k) => (
            <GapDim key={k} gap={g} fs={fs} px={pxSize} editable={editing && !g.chained} />
          ))}

          {measure && dist2(measure.a, measure.b) > 0 && <Measurement a={measure.a} b={measure.b} fs={fs} px={pxSize} />}
          {protractor && protractor.pts.length > 0 && (
            <Protractor pts={protractor.pts.length < 3 && protractor.cursor ? [...protractor.pts, protractor.cursor] : protractor.pts} fs={fs} px={pxSize} />
          )}
          {assemblyBoxes.map((b) => (
            <g key={b.name} pointerEvents="none">
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill="none"
                stroke={b.open ? "#fbbf24" : "#ff8a3d"}
                strokeWidth={1}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
              <text x={b.x} y={b.y - 4 * pxSize} fontSize={fs} fill={b.open ? "#fbbf24" : "#ffb27d"} style={{ fontWeight: 600 }}>
                {b.open ? tr("Unutar sklopa „{0}“", titleOf(b.name)) : tr("Sklop „{0}“", titleOf(b.name))}
              </text>
            </g>
          ))}
          {marquee && <MarqueeBox a={marquee.a} b={marquee.b} inside={marquee.inside} />}

          {editing && tool === "select" && single && single.len2d >= 0.5 && (
            <g>
              {(["a", "b"] as const).map((end) => {
                const p = end === "a" ? single.a : single.b;
                return (
                  <g key={end} data-handle={`${single.i}:${end}`} style={{ cursor: "crosshair" }}>
                    <circle cx={p[0]} cy={p[1]} r={handleR * 1.8} fill="transparent" />
                    <circle cx={p[0]} cy={p[1]} r={handleR} fill="#ff8a3d" stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    <text
                      x={p[0]}
                      y={p[1]}
                      fontSize={handleR * 1.25}
                      fill="#0e1215"
                      fontWeight={700}
                      textAnchor="middle"
                      dominantBaseline="central"
                      pointerEvents="none"
                    >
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
          {ghostPlate && (
            <path
              d={panelPath(view, ghostPlate)}
              fill="rgba(255,138,61,0.25)"
              stroke="#ff8a3d"
              strokeWidth={1.5}
              strokeDasharray="6 3"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
          {(drawing || platting) && cursor && !hint && (
            <circle
              cx={cursor[0]}
              cy={cursor[1]}
              r={handleR * 0.5}
              fill="none"
              stroke="#ffb27d"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}

          {hint && <SnapMarker snap={hint} r={handleR} fs={fs} />}

          {drillAim && editing && tool === "hole" && (
            <g pointerEvents="none">
              {drillAim.dims.map((m, k) => {
                const dx = m.q[0] - m.p[0];
                const dy = m.q[1] - m.p[1];
                const l = Math.hypot(dx, dy) || 1;
                // Square to the measure, toward the upper side on screen.
                const n: P2 = dx >= 0 ? [dy / l, -dx / l] : [-dy / l, dx / l];
                const tick = 5 * pxSize;
                const mid: P2 = [(m.p[0] + m.q[0]) / 2 + n[0] * 8 * pxSize, (m.p[1] + m.q[1]) / 2 + n[1] * 8 * pxSize];
                return (
                  <g key={k} stroke="#7dd3fc" strokeWidth={1}>
                    <line x1={m.p[0]} y1={m.p[1]} x2={m.q[0]} y2={m.q[1]} vectorEffect="non-scaling-stroke" />
                    {[m.p, m.q].map((e, j) => (
                      <line
                        key={j}
                        x1={e[0] - n[0] * tick}
                        y1={e[1] - n[1] * tick}
                        x2={e[0] + n[0] * tick}
                        y2={e[1] + n[1] * tick}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    <text
                      x={mid[0]}
                      y={mid[1]}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={fs * 0.95}
                      fill="#e0f2fe"
                      fontWeight={600}
                      stroke="#0c3a66"
                      strokeWidth={fs * 0.3}
                      paintOrder="stroke"
                    >
                      {toUnit(m.mm)}
                    </text>
                  </g>
                );
              })}
              <circle
                cx={drillAim.c[0]}
                cy={drillAim.c[1]}
                r={drillAim.r}
                fill="rgba(255,138,61,0.35)"
                stroke="#ff8a3d"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={drillAim.c[0] + drillAim.r + 10 * pxSize}
                y={drillAim.c[1] + drillAim.r + 18 * pxSize}
                fontSize={fs * 1.1}
                fill="#fff"
                fontWeight={600}
                stroke="#0c3a66"
                strokeWidth={fs * 0.35}
                paintOrder="stroke"
              >
                {tr("Ø{0} · {1}", toUnit(holeD), drillAim.label)}
              </text>
            </g>
          )}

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
        {resize && editing && (
          <ResizePopup
            key={`${resize.x},${resize.y},${resize.title}`}
            x={resize.x}
            y={resize.y}
            title={resize.title}
            current={resize.current}
            sides={resize.sides}
            initialSide={resize.initial}
            members={members}
            plan={resize.plan}
            allowZero={resize.allowZero}
            onApply={(next) => {
              onChange(next);
              setResize(null);
              refocus();
            }}
            onClose={() => {
              setResize(null);
              refocus();
            }}
          />
        )}
        {!members.length && !drawing && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-sky-100/70">
            {editing
              ? tr("Nema delova. Izaberi ✏ Crtaj, pa pritisni, vuci i pusti da nacrtaš šipku.")
              : tr("Projekat još nema delova. Klikni ✎ Uredi da ih dodaš.")}
          </div>
        )}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu)} onClose={() => setMenu(null)} />}

      {partsAt && (
        <PartsDialog
          view={view}
          byCode={byCode}
          onClose={() => {
            setPartsAt(null);
            refocus();
          }}
          onInsert={(pieces, plates, name) => {
            insertPart(pieces, partsAt, plates, name);
            setPartsAt(null);
            refocus();
          }}
        />
      )}

      {savePartFor && (
        <SavePartDialog
          pieces={savePartFor.filter((i) => i < members.length).map((i) => members[i])}
          plates={platesWith(members, panels, savePartFor).map((k) => panels[k])}
          onClose={() => {
            setSavePartFor(null);
            refocus();
          }}
        />
      )}

      {actions.dialogs}
      {holesFor && (
        <HolesDialog
          members={members}
          indices={holesFor}
          byCode={byCode}
          beyond={beyond}
          onChange={(next) => onChange(next)}
          onClose={() => setHolesFor(null)}
        />
      )}
      {fitFor && (
        <FittingsDialog
          members={members}
          indices={fitFor}
          catalog={props.catalog}
          profiles={byCode}
          onChange={(next) => onChange(next)}
          onClose={() => setFitFor(null)}
        />
      )}
      {assemblies.dialogs}

      <AssemblyStrip
        members={members}
        sel={sel}
        plates={extraPlates.length}
        open={open}
        editing={editing}
        copies={assemblies.copies}
        onJoin={() => assemblies.startJoin()}
        onEnter={assemblies.enter}
        onExit={assemblies.exit}
        onRename={assemblies.rename}
        onSplit={() => assemblies.split()}
        onLeave={() => assemblies.takeOut()}
      />

      {activePanel !== null && (
        <PanelPanel
          panel={panels[activePanel]}
          editing={editing}
          onChange={(next) =>
            changePanels(
              panels.map((q, j) => (j === activePanel ? next : q)),
              `panel-${activePanel}`,
            )
          }
          onEdit={() => (panels[activePanel].cut ? actions.editShape(activePanel) : actions.editFill(activePanel))}
          onShape={() => actions.editShape(activePanel)}
          onDelete={() => removePanel(activePanel)}
        />
      )}

      {activePanel === null && (
        <SelectionPanel
          members={members}
          selected={sel}
          profiles={profiles}
          byCode={byCode}
          editing={editing}
          onHoles={() => setHolesFor(sel)}
          turn={{ view, by: turnPiece }}
          onChange={onChange}
          onDelete={deleteSelected}
          help={<Help editing={editing} />}
          onFittings={() => setFitFor(sel)}
          tools={
            editing &&
            sel.length > 0 && (
              <CopyTools
                onDuplicate={duplicateSelection}
                onRow={() => actions.startRow(sel, view)}
                flat={{
                  depthAxis: tr(AXIS_DIMS[view.depth]),
                  canSpread: { h: !!spreadAlong(view.u), v: !!spreadAlong(view.v) },
                  onMirror: mirrorSelection,
                  onOpposite: inMiddle(members, sel, view.depth, open) ? null : () => addMirrored(mirrorAcross({ members, panels }, sel, view.depth, open)),
                  onSpread: (way) => {
                    const by = spreadAlong(way === "h" ? view.u : view.v);
                    if (by) onChange(shifted(members, by));
                  },
                }}
              />
            )
          }
        />
      )}
    </div>
  );
}

/**
 * Depth planes that hold pieces drawn flat in this view (both ends at the same depth), such as
 * the two sides of a table frame in the side view.
 */
function planesOf(view: ViewDef, members: MemberDraft[], byCode: Map<string, ProfileLite>): Plane[] {
  // Pieces whose profiles overlap in depth form one plane (a 60 mm leg and a 40 mm rail flush
  // with it are the same side); the plane sits at the centre of its thickest piece.
  const items: { d: number; h: number }[] = [];
  for (const m of members) {
    const [lo, hi] = depthRange(view, m);
    const prof = byCode.get(m.profileCode);
    if (hi - lo > 0.5 || !prof) continue;
    items.push({ d: (lo + hi) / 2, h: depthHalf(view, m, prof) });
  }
  items.sort((p, q) => p.d - p.h - (q.d - q.h));
  const clusters: { end: number; best: { d: number; h: number } }[] = [];
  for (const it of items) {
    const last = clusters[clusters.length - 1];
    if (last && it.d - it.h < last.end) {
      last.end = Math.max(last.end, it.d + it.h);
      if (it.h > last.best.h) last.best = it;
    } else {
      clusters.push({ end: it.d + it.h, best: it });
    }
  }
  const depths = clusters.map((c) => round1(c.best.d)).sort((x, y) => x - y);
  const names = PLANE_NAMES[view.key];
  const axis = tr(AXIS_DIMS[view.depth]);
  return depths.map((depth, k) => {
    const name = names && depths.length >= 2 ? (k === 0 ? names[0] : k === depths.length - 1 ? names[1] : null) : null;
    return { depth, label: tr("{0}{1} {2} mm", name ? `${name} · ` : "", axis, toUnit(depth)) };
  });
}

function PlaneBar({ axis, planes, value, onChange }: { axis: string; planes: Plane[]; value: number | null; onChange: (v: number | null) => void }) {
  const [custom, setCustom] = useState("");
  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 text-xs font-semibold whitespace-nowrap ${active ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 bg-steel-800 text-steel-300 hover:border-steel-400"}`;
  const commit = () => {
    const v = parseLength(custom);
    if (v !== null) onChange(round1(v));
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-steel-850 px-3 py-2 text-xs text-steel-300">
      <span className="mr-1" title={tr("Delovi se crtaju, dodaju i lepe u izabranu ravan; delovi iz drugih ravni se ne mogu slučajno uhvatiti")}>
        {tr("Radna ravan:")}
      </span>
      <button className={btn(value === null)} onClick={() => onChange(null)}>
        {tr("Sve")}
      </button>
      {planes.length <= 8 ? (
        planes.map((p) => (
          <button key={p.depth} className={btn(value !== null && Math.abs(value - p.depth) < 0.5)} onClick={() => onChange(p.depth)}>
            {p.label}
          </button>
        ))
      ) : (
        <select className="input w-auto py-1 text-xs" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">{tr("— izaberi ravan —")}</option>
          {planes.map((p) => (
            <option key={p.depth} value={p.depth}>
              {p.label}
            </option>
          ))}
        </select>
      )}
      <span className="ml-1 flex items-center gap-1">
        <input
          className="input w-24 py-1 text-xs"
          placeholder={tr("{0}, mm", axis)}
          inputMode="decimal"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          aria-label={tr("Druga ravan, {0} u mm", axis)}
        />
      </span>
    </div>
  );
}

const GAP_COLOR = "#f472b6";
const EQUAL_COLOR = "#4ade80";

const dot3 = (p: Vec3, d: Vec3) => p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
function unit(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l < 1e-9 ? [1, 0, 0] : [v[0] / l, v[1] / l, v[2] / l];
}

/** One way to stretch: which way the far side moves, and where the cut goes (see `stretch`). */
interface StretchSide {
  label: string;
  dir: Vec3;
  at: number;
}

/**
 * Stretching for a typed size: the far side of the model moves and the pieces across the cut get
 * longer or shorter, so everything stays welded together.
 */
function stretchPlan(current: number, sides: [StretchSide, StretchSide]): ResizePlan {
  return (members, value, side) => {
    const delta = value - current;
    const s = sides[side];
    const r = stretch(members, s.dir, s.at, delta);
    if ("error" in r) return r;
    return {
      members: r.members,
      note: tr(
        "{0} se {1} za {2} mm, pomera se {3}. Spojevi ostaju spojeni.",
        delta > 0 ? tr("Produžava") : tr("Skraćuje"),
        countPieces(r.stretched),
        measured(Math.abs(delta)),
        countPieces(r.moved),
      ),
    };
  };
}

/** A screen direction as an arrow and a word, e.g. tr("desno →") or "↗ gore desno". */
function screenWay([dx, dy]: P2): string {
  const deg = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
  const k = Math.round(deg / 45) % 8;
  return [tr("desno →"), tr("↗ gore desno"), tr("↑ gore"), tr("↖ gore levo"), tr("← levo"), tr("↙ dole levo"), tr("↓ dole"), tr("↘ dole desno")][k];
}

/** The clickable area over an overall dimension's number, shown as a dashed box while editing. */
function DimHit({ which, cx, cy, w, h, px }: { which: "w" | "h"; cx: number; cy: number; w: number; h: number; px: number }) {
  return (
    <rect
      data-resize={which}
      x={cx - w / 2}
      y={cy - h / 2}
      width={w}
      height={h}
      rx={3 * px}
      fill="rgba(125,211,252,0.1)"
      stroke="rgba(125,211,252,0.55)"
      strokeDasharray="3 2"
      strokeWidth={1}
      vectorEffect="non-scaling-stroke"
      style={{ cursor: "pointer" }}
    >
      <title>{tr("Klikni da upišeš novu meru; konstrukcija se razvuče, a spojevi ostaju")}</title>
    </rect>
  );
}

/** Screen direction from the selection toward a neighbour on each side. */
const GAP_WAY: Record<GapDir, P2> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** A clear-distance dimension between the selection and a neighbour, with end ticks; while editing, its number can be clicked to type a new distance. */
function GapDim({ gap, fs, px, editable }: { gap: Gap; fs: number; px: number; editable: boolean }) {
  const [x1, y1] = gap.from;
  const [x2, y2] = gap.to;
  const color = gap.equal ? EQUAL_COLOR : GAP_COLOR;
  const horiz = Math.abs(y2 - y1) < 1e-6;
  const tick = 5 * px;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const label = `${gap.equal ? "= " : ""}${measured(gap.gap)}`;
  return (
    <g pointerEvents="none" opacity={gap.chained ? 0.75 : 1}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray={gap.chained ? "4 3" : undefined}
        vectorEffect="non-scaling-stroke"
      />
      {[gap.from, gap.to].map(([x, y], k) =>
        horiz ? (
          <line key={k} x1={x} y1={y - tick} x2={x} y2={y + tick} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ) : (
          <line key={k} x1={x - tick} y1={y} x2={x + tick} y2={y} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ),
      )}
      <text
        x={horiz ? mx : mx + 7 * px}
        y={horiz ? my - 7 * px : my}
        fontSize={fs * 0.95}
        fill={color}
        fontWeight={700}
        textAnchor={horiz ? "middle" : "start"}
        dominantBaseline={horiz ? "auto" : "central"}
        stroke="#0c3a66"
        strokeWidth={fs * 0.32}
        paintOrder="stroke"
        pointerEvents={editable ? "auto" : "none"}
        data-resize={editable ? `g${gap.dir}` : undefined}
        style={editable ? { cursor: "pointer", textDecoration: "underline dotted" } : undefined}
      >
        {editable && <title>{tr("Klikni da upišeš tačan razmak; pomera se izabrano")}</title>}
        {label}
      </text>
    </g>
  );
}

/** Selection rectangle: solid blue picks everything it touches; dashed green (Alt) only pieces entirely inside. */
function MarqueeBox({ a, b, inside }: { a: P2; b: P2; inside: boolean }) {
  const r = rectFrom(a, b);
  return (
    <rect
      x={r.minX}
      y={r.minY}
      width={r.maxX - r.minX}
      height={r.maxY - r.minY}
      fill={inside ? "rgba(74,222,128,0.10)" : "rgba(96,165,250,0.12)"}
      stroke={inside ? "#4ade80" : "#60a5fa"}
      strokeWidth={1.5}
      strokeDasharray={inside ? "6 4" : undefined}
      vectorEffect="non-scaling-stroke"
      pointerEvents="none"
    />
  );
}

/** The angle at `v` between the rays to `p` and `q`, 0–180°. */
function angleAt(v: P2, p: P2, q: P2): number {
  const a = Math.atan2(p[1] - v[1], p[0] - v[0]);
  const b = Math.atan2(q[1] - v[1], q[0] - v[0]);
  let d = Math.abs(a - b) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return (d * 180) / Math.PI;
}

const fmtDeg = (deg: number) => `${number(Math.round(deg * 10) / 10, 1)}°`;

/**
 * The protractor: from the vertex `pts[0]` to a point on each arm, with an arc between the arms and
 * the angle (and what it lacks to 180°, the other angle a welder may need).
 */
function Protractor({ pts, fs, px }: { pts: P2[]; fs: number; px: number }) {
  const color = "#facc15";
  const [v, p, q] = pts;
  const lines = pts
    .slice(1)
    .map(([x, y], k) => <line key={k} x1={v[0]} y1={v[1]} x2={x} y2={y} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />);
  let arc = null;
  if (p && q && dist2(v, p) > 0 && dist2(v, q) > 0) {
    const deg = angleAt(v, p, q);
    const r = Math.min(dist2(v, p), dist2(v, q), 70 * px) * 0.8;
    const a1 = Math.atan2(p[1] - v[1], p[0] - v[0]);
    let a2 = Math.atan2(q[1] - v[1], q[0] - v[0]);
    // Sweep the short way round, from the first arm to the second.
    let sweep = a2 - a1;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    a2 = a1 + sweep;
    const at = (a: number, rr: number): P2 => [v[0] + rr * Math.cos(a), v[1] + rr * Math.sin(a)];
    const [sx, sy] = at(a1, r);
    const [ex, ey] = at(a2, r);
    const [tx, ty] = at(a1 + sweep / 2, r + 30 * px);
    arc = (
      <>
        <path
          d={`M ${sx} ${sy} A ${r} ${r} 0 0 ${sweep > 0 ? 1 : 0} ${ex} ${ey}`}
          fill="none"
          stroke={color}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        <text
          x={tx}
          y={ty}
          fontSize={fs * 1.25}
          fill={color}
          fontWeight={700}
          stroke="#0c3a66"
          strokeWidth={fs * 0.35}
          paintOrder="stroke"
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {fmtDeg(deg)}
          <tspan x={tx} dy={fs * 1.3} fontSize={fs * 0.85} fontWeight={500}>
            {tr("dopuna {0}", fmtDeg(180 - deg))}
          </tspan>
        </text>
      </>
    );
  }
  return (
    <g pointerEvents="none">
      {lines}
      {arc}
      {pts.map(([x, y], k) => (
        <circle key={k} cx={x} cy={y} r={(k === 0 ? 4.5 : 3.5) * px} fill={color} stroke="#0c3a66" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  );
}

/** The measuring tape: length, and the horizontal and vertical parts when it is slanted. */
function Measurement({ a, b, fs, px }: { a: P2; b: P2; fs: number; px: number }) {
  const len = dist2(a, b);
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  const slanted = dx > 0.5 && dy > 0.5;
  const fmt = (v: number) => measured(v);
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const color = "#facc15";
  return (
    <g pointerEvents="none">
      {slanted && (
        <path
          d={`M ${a[0]} ${a[1]} L ${b[0]} ${a[1]} L ${b[0]} ${b[1]}`}
          fill="none"
          stroke={color}
          strokeOpacity={0.45}
          strokeDasharray="3 3"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      )}
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {[a, b].map(([x, y], k) => (
        <circle key={k} cx={x} cy={y} r={3.5 * px} fill={color} stroke="#0c3a66" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
      <text x={mx + 10 * px} y={my - 10 * px} fontSize={fs * 1.15} fill={color} fontWeight={700} stroke="#0c3a66" strokeWidth={fs * 0.35} paintOrder="stroke">
        {tr("{0} mm", fmt(len))}
        {slanted && (
          <tspan x={mx + 10 * px} dy={fs * 1.3} fontSize={fs * 0.9} fontWeight={500}>
            {tr("↔ {0} · ↕ {1} · {2} od vodoravne", fmt(dx), fmt(dy), fmtDeg((Math.atan2(dy, dx) * 180) / Math.PI))}
          </tspan>
        )}
      </text>
    </g>
  );
}

function SnapMarker({ snap, r, fs }: { snap: Snap; r: number; fs: number }) {
  const [x, y] = snap.p;
  return (
    <g pointerEvents="none">
      {(snap.kind === "kraj" || snap.kind === "ugao") && (
        <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {snap.kind === "sredina" && (
        <polygon
          points={`${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}`}
          fill="none"
          stroke="#4ade80"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {snap.kind === "sredina stranice" && (
        <polygon
          points={`${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}`}
          fill="none"
          stroke="#4ade80"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {/* The names are compared as they are stored. */}
      {(snap.kind === "na šipki" || snap.kind === "ivica" || snap.kind === "stranica") && ( // i18n-ignore
        <circle cx={x} cy={y} r={r} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      <text x={x + r * 1.5} y={y + r * 2.6} fontSize={fs * 0.85} fill="#86efac" stroke="#0c3a66" strokeWidth={fs * 0.3} paintOrder="stroke">
        {tx(snap.kind)}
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

/** How to use the drawing, shown under it while nothing is selected. */
function Help({ editing }: { editing: boolean }) {
  if (!editing) {
    return (
      <p>
        {tr(
          "Režim pregleda: ništa se ne može slučajno promeniti. Klikni deo da vidiš njegove mere i razmake do susednih delova, točkićem ili sa dva prsta zumiraš. Prevlačenjem pravougaonika biraš više delova odjednom (sve što dodirne; sa Alt samo ceo deo unutra), a crtež pomeraš srednjim točkićem ili sa Space + prevlačenje. Na telefonu jedan prst pomera stranu, a dva prsta pomeraju i zumiraju crtež.",
        )}{" "}
        <b className="text-steel-200">{tr("📏 Meri")}</b> {tr("meri bilo koje dve tačke. Za izmene klikni")} <b className="text-steel-200">{tr("✎ Uredi")}</b>.
      </p>
    );
  }
  return (
    <p>
      <b className="text-steel-200">{tr("Klik")}</b> {tr("na deo ga bira (Ctrl + klik dodaje još delova).")}{" "}
      <b className="text-steel-200">{tr("Prevuci pravougaonik")}</b>{" "}
      {tr(
        "preko praznog prostora da izabereš više delova odjednom (bira sve što dodirne; sa Alt samo delove koji su ceo unutra). Crtež pomeraš srednjim točkićem ili sa Space + prevlačenje.",
      )}{" "}
      <b className="text-steel-200">{tr("Povuci deo")}</b> {tr("da ga pomeriš, a")} <b className="text-steel-200">{tr("povuci narandžasti krug A ili B")}</b>{" "}
      {tr("da mu promeniš dužinu i ugao. Krajevi se sami lepe za krajeve, sredine i stranice drugih delova.")}{" "}
      <b className="text-steel-200">{tr("Povuci rupu ili okov")}</b>{" "}
      {tr("da ga pomeriš duž šipke: lepi se za krajeve, sredinu i druge rupe, a mera od bližeg kraja može da se ukuca dok vučeš.")}{" "}
      <b className="text-steel-200">{tr("Izaberi dve šipke")}</b> {tr("koje se sastaju u uglu (ili ceo ram) da im spoj prebaciš u gerung ili sučeono. Pomoću")}{" "}
      <b className="text-steel-200">{tr("✏ Crtaj")}</b> {tr("dodaješ nove šipke: pritisni na početak, drži i vuci, pa pusti na kraju.")}{" "}
      <b className="text-steel-200">{tr("Strelice")}</b> {tr("pomeraju izabrane delove za 10 mm (Shift: 1 mm, Ctrl: 100 mm). Kad izabereš deo,")}{" "}
      <span className="text-pink-300">{tr("roze kote")}</span> {tr("pokazuju čist razmak do susednih delova, a")}{" "}
      <span className="text-green-300">{tr("zelene")}</span>{" "}
      {tr("znače da su razmaci jednaki. Klik na kotu menja meru. Desni klik nudi sve što se sa delom može. Ctrl+Z poništava, Delete briše.")}
    </p>
  );
}
