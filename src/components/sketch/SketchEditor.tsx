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
import { distance } from "@/lib/geometry";
import { endsTo, resolveCuts, type EndTo } from "@/lib/joints";
import { number, pieces as countPieces } from "@/lib/format";
import { marqueeMode, polygonInside, polygonTouches, rectFrom } from "@/lib/sketch/marquee";
import { placeBalloons } from "@/lib/sketch/balloons";
import { countPaste, getClipboard, getClipboardPlates, nextPasteNumber, setClipboard } from "@/lib/sketch/clipboard";
import { mirrorPanel } from "@/lib/mirror";
import { sectionMarks } from "@/lib/sketch/section2d";
import { nextBarLabel, numberCopies } from "@/lib/sketch/labels";
import { boundsOf, canTurn, depthHalf, depthRange, mirrorCopies, mirrorDepth, outline, translate, viewHalf } from "@/lib/sketch/ops";
import { fittingMarks } from "@/lib/sketch/fittings2d";
import { holeMarks } from "@/lib/sketch/holes2d";
import { faces, grid, measureFree, polar, segments, snapMeasure, snapPoint, type Face, type Seg, type Snap } from "@/lib/sketch/snap";
import {
  centerShift,
  distribute,
  nearest,
  neighborGaps,
  opposite,
  rectOf,
  shiftRect,
  snapAlign,
  snapEqualGaps,
  unionRect,
  type Axis2,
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
  unproject,
  VIEWS,
  worldDelta,
  type P2,
  type ViewDef,
  type ViewKey,
} from "@/lib/sketch/views";
import { barsOf, nextPanelLabel, panelCorners, PANEL_COLORS, PANEL_MATERIALS, panelCentre, panelDepth, panelMaterial, panelPath, placeOf, planFill, type FillPlan } from "@/lib/panels";
import { barEndPlaces, viewPlace, type PlatePlace } from "@/lib/sketch/platePlaces";
import { platesWith } from "@/lib/parts";
import {
  assemblyIndices,
  assemblyNames,
  expandPick,
  freshAssemblies,
  joinAssembly,
  leaveAssembly as takeOut,
  plateAssembly,
  plateLocked,
  plateOwner,
  renameAssembly,
  setPlatesAssembly,
  splitAssemblies,
  suggestAssemblyName,
  wholeAssemblies,
  withoutPieces,
} from "@/lib/assembly";
import { AssemblyDialog } from "./AssemblyDialog";
import { useExtraPlates } from "./useExtraPlates";
import type { CatalogItemLite, MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { showMessage } from "@/components/ui/dialogs";
import { AddPieceDialog } from "./AddPieceDialog";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { FittingsDialog } from "./FittingsDialog";
import { HolesDialog } from "./HolesDialog";
import { PartsDialog } from "./PartsDialog";
import { SavePartDialog } from "./SavePartDialog";
import { LEAN_NONE, LEAN_TITLE, canLean, jointError, jointMenuItems, leanSelection } from "./jointMenu";
import { GroupDialog } from "./GroupDialog";
import { ResizePopup, stretchPlan, type ResizePlan, type StretchSide } from "./ResizePopup";
import { MIN_GAP, pullCut, stretch, stretchGap } from "@/lib/sketch/stretch";
import { SelectionPanel } from "./SelectionPanel";
import { FillDialog } from "./FillDialog";
import { PanelPanel } from "./PanelPanel";
import { PlateEditor } from "./PlateEditor";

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
  /** Pulling one piece with everything beyond it, the pieces across getting longer (tool "Razvuci"). */
  | { kind: "stretch"; startX: number; startY: number; moved: boolean; i: number; startP: P2; start: MemberDraft[]; key: string }
  /** Selection rectangle; `base` is kept when Ctrl/Shift was held, `tap` decides what a plain click does. */
  | { kind: "box"; startX: number; startY: number; moved: boolean; a: P2; base: number[]; tap: "clear" | "none"; panel?: number }
  | { kind: "pinch"; lastDist: number; lastMid: P2 }
  /** Moving a cut plate (one not stretched with a frame) across the view. */
  | { kind: "plate"; startX: number; startY: number; moved: boolean; k: number; startP: P2; origin: Vec3; key: string };

type Tool = "select" | "draw" | "measure" | "angle" | "stretch";

/** A depth plane pieces lie in, e.g. the left or right side of a table in the side view. */
interface Plane {
  depth: number;
  label: string;
}

/** Plane names along each view's depth axis, from the lowest to the highest coordinate. */
const PLANE_NAMES: Record<ViewKey, [string, string] | null> = {
  side: ["Leva strana", "Desna strana"],
  top: ["Donji nivo", "Gornji nivo"],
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
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  /** Plates on the frame (see lib/panels), drawn under the bars. */
  panels: PanelDraft[];
  onPanelsChange: (panels: PanelDraft[], mergeKey?: string) => void;
  /** Bars and plates changed together, as one step (inserting a part with its plates). */
  onDrawingChange: (members: MemberDraft[], panels: PanelDraft[]) => void;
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
const nextKey = () => `sketch-${++keySeq}`;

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

const SAVE_PART_TITLE = "Izabrani delovi postaju tvoj deo (npr. nosač sa rupama), koji ubacuješ u bilo koji projekat, i u ogledalu";

export function SketchEditor(props: SketchEditorProps) {
  const { members, panels, profiles, memberPos, highlight, onHighlight, editing, onChange } = props;
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const itemByCode = new Map(props.catalog.map((c) => [c.code, c]));
  /** How each piece's ends are cut: mitered ends are drawn slanted and lengths are taken at the long edge. */
  const cuts = resolveCuts(members, byCode);
  const sel = props.selected.filter((i) => i < members.length);
  const selSet = new Set(sel);
  /** The open assembly: its pieces are picked one by one, the rest of the drawing is dimmed and still. */
  const open = props.openAssembly && members.some((m) => m.assembly === props.openAssembly) ? props.openAssembly : null;
  const locked = new Set(open ? members.flatMap((m, i) => (m.assembly !== open ? [i] : [])) : []);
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
  const [groupFor, setGroupFor] = useState<number[] | null>(null);
  /** "Spoji u sklop": the pieces being joined; or the assembly being renamed. */
  const [joinFor, setJoinFor] = useState<number[] | null>(null);
  const [renameFor, setRenameFor] = useState<string | null>(null);
  const [holesFor, setHolesFor] = useState<number[] | null>(null);
  const [fittingsFor, setFittingsFor] = useState<number[] | null>(null);
  /** The sheet-metal part editor: a new plate with where it may go, or plate `edit` changed. */
  const [plateFor, setPlateFor] = useState<{ initial: PanelDraft; places?: PlatePlace[]; edit?: number } | null>(null);
  /** "Moji delovi" open, to put a part at this point. */
  const [partsAt, setPartsAt] = useState<P2 | null>(null);
  const [savePartFor, setSavePartFor] = useState<number[] | null>(null);
  const [snapOn, setSnapOn] = useState(true);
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
  const [hint, setHint] = useState<Snap | null>(null);
  const [live, setLive] = useState<{ p: P2; text: string } | null>(null);
  const [clipCount, setClipCount] = useState(() => getClipboard().length || getClipboardPlates().length);
  const [menu, setMenu] = useState<{ x: number; y: number; p: P2; onMember: boolean; panel: number | null } | null>(null);
  const [addAt, setAddAt] = useState<{ p: P2; depth: number } | null>(null);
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
  const wholeSel = new Set(wholeAssemblies(members, sel));
  /** The fill dialog, open with the field worked out from these bars. */
  const [fillFor, setFillFor] = useState<{ plan: FillPlan; count: number; edit?: number; fromClick?: boolean; fields?: { label: string; note: string; plan: FillPlan; count: number }[] } | null>(null);
  /** Space held: dragging with the mouse pans instead of selecting. */
  const [spaceHeld, setSpaceHeld] = useState(false);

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
      if (tool === "draw" || tool === "stretch") setTool("select");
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
  const planeLabel = (depth: number) => planes.find((p) => Math.abs(p.depth - depth) < 0.5)?.label ?? `${AXIS_DIMS[view.depth]} ${number(depth)} mm`;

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
    return `${number(Math.round(len3d ?? dist2(a, b)))} mm · ${number(angleOf(a, b))}°`;
  }

  /**
   * The group of the bar a newly drawn end touches (on its axis or against its side), so a brace drawn
   * onto the frame joins the frame. Nothing touched: none, and the bar goes to `NEW_GROUP`.
   */
  function touchedGroup(p: Vec3): string | undefined {
    let best: { d: number; group: string } | undefined;
    members.forEach((o) => {
      const prof = byCode.get(o.profileCode);
      const reach = (prof ? Math.max(prof.widthMm, prof.heightMm) / 2 : 20) + 2;
      const d = pointSegment3(p, o.a, o.b);
      if (d <= reach && (!best || d < best.d)) best = { d, group: o.group };
    });
    return best?.group;
  }

  /** Adds the bar drawn by press–drag–release; a press without dragging adds nothing. */
  function finishDraw(start: P2, depth: number, end: P2) {
    if (dist2(start, end) < 1) return;
    const a = roundVec(pointAt(view, start, depth));
    const b = roundVec(pointAt(view, end, depth));
    const m: MemberDraft = {
      group: touchedGroup(a) ?? touchedGroup(b) ?? NEW_GROUP,
      ...(open && { assembly: open }),
      label: nextBarLabel(members),
      profileCode: drawProfile,
      a,
      b,
    };
    onChange([...members, m]);
    props.onSelect([members.length]);
  }

  // ---- clipboard ----
  function copySelection() {
    if (!sel.length && activePanel !== null) {
      // A plate picked on its own (a sheet-metal part) is copied by itself.
      setClipboard([], [panels[activePanel]]);
      setClipCount(1);
      return;
    }
    if (!sel.length) return;
    setClipboard(
      sel.map((i) => members[i]),
      platesFor(sel),
    );
    setClipCount(sel.length);
  }

  /** The plates lying on pieces `indices` (a sheet on its frame), which go with them when copied. */
  function platesFor(indices: number[]): PanelDraft[] {
    return plateIdxFor(indices).map((k) => panels[k]);
  }

  /** A new plate, in the assembly it is made in or laid on (see plateAssembly). */
  function withAssembly(p: PanelDraft): PanelDraft {
    const name = plateAssembly(members, p, open);
    return name ? { ...p, assembly: name } : p;
  }

  /** The plates on pieces `indices`, and the plates of the assemblies taken whole. */
  function plateIdxFor(indices: number[]): number[] {
    return platesWith(members, panels, indices);
  }

  const movePlate = (p: PanelDraft, d: Vec3): PanelDraft => ({ ...p, origin: p.origin.map((c, k) => Math.round((c + d[k]) * 10) / 10) as Vec3 });

  /** How far pieces move along the depth axis so the first of them (or the first plate, of plates alone) sits at `depth` (see toDepth). */
  function depthShift(pieces: MemberDraft[], depth: number, plates: PanelDraft[] = []): Vec3 {
    const d: Vec3 = [0, 0, 0];
    if (!pieces.length && !plates.length) return d;
    // A plate is measured on its reference face, where `origin` is, so one already in the plane stays put.
    const k = view.depth;
    const at = pieces.length ? depthRange(view, pieces[0]) : plates.slice(0, 1).flatMap(({ origin: o, u, v }) => [o[k], o[k] + u[k], o[k] + v[k], o[k] + u[k] + v[k]]);
    const [lo, hi] = [Math.min(...at), Math.max(...at)];
    d[view.depth] = depth - (lo + hi) / 2;
    return d;
  }

  /** The drawing with pieces changed and plates added, as one step; copied plates get the next free names. */
  function changeWithPlates(nextMembers: MemberDraft[], added: PanelDraft[], keep: PanelDraft[] = panels) {
    if (!added.length && keep === panels) {
      onChange(nextMembers);
      return;
    }
    let all = keep;
    for (const p of added) all = [...all, /^Ploča \d+$/.test(p.label) ? { ...p, label: nextPanelLabel(all) } : p];
    props.onDrawingChange(nextMembers, all);
  }

  /** Adds copies of `pieces` (and their plates), moved so their center lands on `at` (or offset from the originals), and selects them. */
  function placeCopies(pieces: MemberDraft[], at: P2 | null, offsetSteps: number, plates: PanelDraft[] = []) {
    if (!pieces.length && !plates.length) return;
    let delta: P2;
    if (at) {
      const b = pieces.length ? boundsOf(view, pieces, byCode) : platesBox(plates);
      delta = grid([at[0] - (b.minX + b.maxX) / 2, at[1] - (b.minY + b.maxY) / 2], STEP);
    } else {
      delta = [PASTE_OFFSET * offsetSteps, PASTE_OFFSET * offsetSteps];
    }
    const d = worldDelta(view, delta);
    const start = members.length;
    // Copies of whole assemblies are assemblies of their own ("Krilo" → "Krilo 2").
    const fresh = freshAssemblies(
      members,
      panels,
      numberCopies(members, pieces.map((m) => translate(m, d))),
      plates.map((p) => movePlate(p, d)),
      open,
    );
    if (!pieces.length) {
      // Plates alone: they leave any assembly (except the one open), and the new plate is picked.
      changeWithPlates(
        members,
        plates.map((p) => {
          const q = movePlate(p, d);
          const { assembly: _a, ...rest } = q;
          void _a;
          return open ? { ...rest, assembly: open } : rest;
        }),
      );
      props.onSelect([]);
      setSelPanel(panels.length + plates.length - 1);
      return;
    }
    changeWithPlates([...members, ...fresh.members], fresh.panels);
    props.onSelect(pieces.map((_, k) => start + k));
  }

  /** The same plate again right beside it, with a 50 mm gap. */
  function duplicatePlate(k: number) {
    const b = platesBox([panels[k]]);
    placeCopies([], [(b.minX + b.maxX) / 2 + (b.maxX - b.minX) + 50, (b.minY + b.maxY) / 2], 0, [panels[k]]);
  }

  /** The box the plates cover in this view. */
  function platesBox(plates: PanelDraft[]) {
    const pts = plates.flatMap((p) => panelCorners(p).map((c) => project(view, c)));
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }

  function paste(at: P2 | null) {
    const items = getClipboard();
    if (!editing || (!items.length && !getClipboardPlates().length)) return;
    // With a working plane chosen, what is pasted lands in it (e.g. copied from the left side to the right).
    const s = plane !== null ? depthShift(items, plane, getClipboardPlates()) : ([0, 0, 0] as Vec3);
    placeCopies(
      items.map((m) => translate(m, s)),
      at,
      nextPasteNumber(),
      getClipboardPlates().map((p) => movePlate(p, s)),
    );
    countPaste();
  }

  // ---- groups ----
  const groupNames = [...new Set(members.map((m) => m.group))];
  /** The pieces of a group; inside an open assembly only those in it, the others being locked. */
  const groupIndices = (group: string) => members.flatMap((m, j) => (m.group === group && !locked.has(j) ? [j] : []));

  function copyGroup(group: string) {
    const idx = groupIndices(group);
    setClipboard(
      idx.map((i) => members[i]),
      platesFor(idx),
    );
    setClipCount(idx.length);
  }

  function duplicateGroup(group: string) {
    if (!editing) return;
    const idx = groupIndices(group);
    placeCopies(
      idx.map((i) => members[i]),
      null,
      1,
      platesFor(idx),
    );
  }

  function newGroupName() {
    for (let n = groupNames.length + 1; ; n++) if (!groupNames.includes(`Grupa ${n}`)) return `Grupa ${n}`;
  }

  function assignGroup(indices: number[], group: string) {
    const set = new Set(indices);
    onChange(members.map((m, i) => (set.has(i) ? { ...m, group } : m)));
  }

  // ---- spacing ----
  function distributeSelection(axis: Axis2) {
    if (!editing || sel.length < 3) return;
    onChange(distribute(view, members, sel, byCode, axis));
  }

  function centerSelection(axis: Axis2) {
    const r = selRect(members, sel);
    const shift = r && centerShift(r, placed(members, selSet), axis);
    if (!editing || !shift) return;
    const d = worldDelta(view, axis === "h" ? [shift, 0] : [0, shift]);
    onChange(members.map((m, i) => (selSet.has(i) ? translate(m, d) : m)));
  }

  /** Adds copies of the selection to the drawing, one copy after another in `copies`. */
  function addSelectionCopies(copies: MemberDraft[], plates: PanelDraft[], keepOriginals: boolean) {
    const start = members.length;
    // Each copy of a whole assembly is an assembly of its own ("Polje 1" → "Polje 2", "Polje 3").
    const fresh = freshAssemblies(members, panels, numberCopies(members, copies), plates, open, sel.length);
    changeWithPlates([...members, ...fresh.members], fresh.panels);
    const added = copies.map((_, k) => start + k);
    props.onSelect(keepOriginals ? [...sel, ...added] : added);
  }

  /** A copy of the selection and the plates on it at each of the offsets `steps`. */
  function copySelectionBy(steps: Vec3[], keepOriginals: boolean) {
    if (!editing || !sel.length) return;
    const plates = platesFor(sel);
    addSelectionCopies(
      steps.flatMap((d) => sel.map((i) => translate(members[i], d))),
      steps.flatMap((d) => plates.map((p) => movePlate(p, d))),
      keepOriginals,
    );
  }

  /** A mirrored copy of the selection and the plates on it, to the right of it ("h") or above it ("v"). */
  function mirrorSelection(axis: Axis2) {
    if (!editing || !sel.length) return;
    const r = mirrorCopies(
      view,
      sel.map((i) => members[i]),
      byCode,
      axis,
      platesFor(sel),
    );
    addSelectionCopies(r.members, r.panels, false);
  }

  /** Copies or moves the selection to the opposite side of the model along the depth axis. */
  function oppositeSide(copy: boolean) {
    if (!editing || !sel.length) return;
    const mirrored = mirrorDepth(
      view,
      members,
      sel.map((i) => members[i]),
    );
    // The plates on the pieces go across with them, reflected in the same plane.
    const ds = members.flatMap((m) => [m.a[view.depth], m.b[view.depth]]);
    const mid = (Math.min(...ds) + Math.max(...ds)) / 2;
    const plateIdx = plateIdxFor(sel);
    const flipped = plateIdx.map((k) => mirrorPanel(panels[k], view.depth, mid));
    if (copy) {
      const start = members.length;
      const fresh = freshAssemblies(members, panels, numberCopies(members, mirrored), flipped, open);
      changeWithPlates([...members, ...fresh.members], fresh.panels);
      props.onSelect(mirrored.map((_, k) => start + k));
    } else {
      const byIdx = new Map(sel.map((i, k) => [i, mirrored[k]]));
      const byPlate = new Map(plateIdx.map((k, j) => [k, flipped[j]]));
      changeWithPlates(
        members.map((m, i) => byIdx.get(i) ?? m),
        [],
        panels.map((p, k) => byPlate.get(k) ?? p),
      );
    }
  }

  function cutSelection() {
    if (editing && !sel.length && activePanel !== null) {
      copySelection();
      removePanel(activePanel);
      return;
    }
    if (!editing || !sel.length) return;
    copySelection();
    // The plates that went to the clipboard with the pieces leave with them.
    const gone = new Set(plateIdxFor(sel));
    if (!gone.size) {
      deleteSelected();
      return;
    }
    changeWithPlates(
      members.filter((_, i) => !selSet.has(i)),
      [],
      panels.filter((_, k) => !gone.has(k)),
    );
    setSelPanel(null);
    props.onSelect([]);
  }

  function duplicateSelection() {
    if (editing && !sel.length && activePanel !== null) {
      duplicatePlate(activePanel);
      return;
    }
    if (!editing || !sel.length) return;
    placeCopies(
      sel.map((i) => members[i]),
      null,
      1,
      platesFor(sel),
    );
  }

  /** Opens "Moji delovi" to put a part at `at`, or in the middle of what the drawing shows. */
  function openParts(at: P2 | null) {
    setPartsAt(at ?? grid([vb.x + vb.w / 2, vb.y + vb.h / 2], 100));
  }

  function insertPart(pieces: MemberDraft[], at: P2, plates: PanelDraft[] = []) {
    if (!editing || !pieces.length) return;
    // The pieces land centred on the point, at the working depth; the plates move the same way.
    const s = depthShift(pieces, defaultDepth());
    placeCopies(
      pieces.map((m) => translate(m, s)),
      at,
      0,
      plates.map((p) => movePlate(p, s)),
    );
  }

  function selectGroupOf(i: number) {
    const group = members[i]?.group;
    if (group != null) props.onSelect(groupIndices(group));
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
    setAddAt({ p, depth: defaultDepth() });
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

  /** The assembly entries of the menu: join, open, rename, split; inside one, leave it. */
  function assemblyItems(): MenuItem[] {
    const whole = wholeAssemblies(members, sel);
    if (open) {
      return [
        { label: `Izađi iz sklopa „${open}“`, shortcut: "Esc", onClick: exitAssembly },
        ...(editing && sel.length
          ? [{ label: sel.length > 1 ? `Izdvoji iz sklopa (${sel.length})` : "Izdvoji iz sklopa", title: "Izabrani delovi više nisu deo sklopa", onClick: leaveAssembly }]
          : []),
      ];
    }
    const items: MenuItem[] = [];
    if (whole.length === 1) {
      items.push({
        label: `Sklop „${whole[0]}“`,
        items: [
          { label: "Uđi u sklop", shortcut: "dupli klik", title: "Menjaš pojedinačne delove sklopa; ostatak crteža miruje", onClick: () => enterAssembly(whole[0]) },
          ...(editing
            ? ([
                { label: "Preimenuj…", onClick: () => setRenameFor(whole[0]) },
                { label: "Razdvoji sklop", shortcut: "Ctrl+Shift+J", onClick: splitSelection },
              ] satisfies MenuItem[])
            : []),
        ],
      });
    } else if (whole.length > 1 && editing) {
      items.push({ label: `Razdvoji sklopove (${whole.length})`, shortcut: "Ctrl+Shift+J", onClick: splitSelection });
    }
    const justOne = whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length;
    if (editing && justOne && extraPlates.length) {
      items.push({ label: `Dodaj ${extraPlates.length > 1 ? `ploče (${extraPlates.length})` : "ploču"} u sklop „${whole[0]}“`, shortcut: "Ctrl+J", onClick: startJoin });
    } else if (editing && sel.length + extraPlates.length > 1 && !justOne) {
      items.push({
        label: whole.length ? "Spoji u jedan sklop…" : "Spoji u sklop…",
        shortcut: "Ctrl+J",
        title: "Izabrani delovi postaju jedan element: bira se jednim klikom, pomera, kopira i briše zajedno",
        onClick: startJoin,
      });
    }
    return items;
  }

  function menuItems(m: { p: P2; onMember: boolean; panel: number | null }): MenuItem[] {
    if (m.panel !== null && panels[m.panel]) return panelMenu(m.panel);
    // Rendered after the right-click selected the piece, so `sel` already includes it.
    const el = m.onMember;
    const hasSel = el || sel.length > 0;
    const groupOf = sel.length ? members[sel[0]]?.group : undefined;
    if (!editing) {
      return [
        { label: "Kopiraj", shortcut: "Ctrl+C", disabled: !hasSel, onClick: copySelection },
        { label: "Sačuvaj kao moj deo…", disabled: !hasSel, title: SAVE_PART_TITLE, onClick: () => setSavePartFor(sel) },
        ...assemblyItems(),
        ...(groupOf
          ? [
              {
                label: `Grupa „${groupOf}“`,
                items: [
                  { label: "Izaberi celu grupu", onClick: () => selectGroupOf(sel[0]) },
                  { label: "Kopiraj celu grupu", onClick: () => copyGroup(groupOf) },
                ],
              },
            ]
          : []),
        { label: "Izaberi sve", shortcut: "Ctrl+A", onClick: () => props.onSelect(everything()) },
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
        { label: "Ubaci moj deo…", title: "Deo koji si sačuvao u Moje delove, po želji u ogledalu", onClick: () => openParts(m.p) },
        { label: "Ispuni polje ovde…", title: "Ploča (lim, drvo, polikarbonat) u otvoru oko ove tačke", onClick: () => fillAround(m.p) },
        { label: "Limeni deo ovde…", title: "Ploča isečena po meri: oblik, zaobljeni uglovi, rupe", onClick: () => openPlate([viewPlace(view, m.p, defaultDepth())]) },
        ...(open ? (["separator", ...assemblyItems()] satisfies MenuItem[]) : []),
        "separator",
        { label: "Izaberi sve", shortcut: "Ctrl+A", onClick: () => props.onSelect(everything()) },
        { label: "Uklopi prikaz", onClick: fit },
      ];
    }
    const r = selRect(members, sel);
    const others = r ? placed(members, selSet) : [];
    const canCenter = (axis: Axis2) => !!r && !!centerShift(r, others, axis);
    const n = sel.length;
    const depthAxis = AXIS_DIMS[view.depth];
    return [
      { label: n > 1 ? `Kopiraj (${n})` : "Kopiraj", shortcut: "Ctrl+C", onClick: copySelection },
      { label: "Iseci", shortcut: "Ctrl+X", onClick: cutSelection },
      { label: pasteLabel, shortcut: "Ctrl+V", disabled: !clipCount, onClick: () => paste(m.p) },
      { label: "Dupliraj", shortcut: "Ctrl+D", onClick: duplicateSelection },
      "separator",
      ...jointItems(),
      {
        label: "Okreni profil 90°",
        disabled: !sel.some((i) => canTurn(byCode.get(members[i].profileCode))),
        title: "Pravougaona cev se okreće oko svoje ose: uspravna postaje položena i obrnuto",
        onClick: turnSelection,
      },
      {
        label: n > 1 ? `Nasloni na šipku ispod (${n})` : "Nasloni na šipku ispod",
        disabled: !canLean(members, sel, byCode),
        title: canLean(members, sel, byCode) ? LEAN_TITLE : LEAN_NONE,
        onClick: () => editing && leanSelection(members, sel, byCode, onChange),
      },
      {
        label: n > 1 ? `Krajevi šipki (${n})` : "Krajevi šipke",
        title: "Za šipke koje krajem ulaze u drugu šipku (stubići između gornje i donje cevi)",
        items: [
          { label: "Do ivice šipke", title: "Kraj staje uz bližu stranu šipke u koju ulazi; tačna mera za sečenje", onClick: () => endsOfSelection("face") },
          { label: "Do sredine šipke", title: "Kraj na osi šipke u koju ulazi (mera od sredine do sredine)", onClick: () => endsOfSelection("centre") },
          { label: "Kroz, do spoljne ivice", title: "Kraj prolazi kroz šipku do njene dalje strane", onClick: () => endsOfSelection("outer") },
        ],
      },
      {
        label: n > 1 ? `Rupe… (${n})` : "Rupe…",
        title: "Bušenje rupa: prečnik, broj, strana sa koje se buši",
        onClick: () => setHolesFor(sel),
      },
      {
        label: n > 1 ? `Okov… (${n})` : "Okov…",
        title: "Šarke, reze, brave, točkovi, nožice, kape: postavljeni na šipku i uračunati u cenu",
        onClick: () => setFittingsFor(sel),
      },
      {
        label: "Limeni deo na kraj šipke…",
        disabled: n !== 1,
        title: n !== 1 ? "Za jednu izabranu šipku" : "Ankerska ili završna ploča preko kraja šipke: oblik i rupe po meri",
        onClick: () => openPlate(barEndPlaces(members[sel[0]]), members[sel[0]].group),
      },
      {
        label: "Ispuni polje…",
        disabled: n < 2,
        title: n < 2 ? "Izaberi šipke koje okružuju polje (npr. sve četiri strane rama)" : "Ploča (lim, drvo, polikarbonat) preko izabranih šipki ili u otvoru između njih",
        onClick: () => openFill(sel),
      },
      ...assemblyItems(),
      {
        label: groupOf ? `Grupa „${groupOf}“` : "Grupa",
        items: [
          ...(groupOf
            ? ([
                { label: "Izaberi celu grupu", onClick: () => selectGroupOf(sel[0]) },
                { label: "Kopiraj celu grupu", onClick: () => copyGroup(groupOf) },
                { label: "Dupliraj celu grupu", onClick: () => duplicateGroup(groupOf) },
                "separator",
              ] satisfies MenuItem[])
            : []),
          { label: n > 1 ? `Nova grupa od izabranih (${n})…` : "Nova grupa od izabranog…", onClick: () => setGroupFor(sel) },
        ],
      },
      { label: n > 1 ? `Sačuvaj kao moj deo (${n})…` : "Sačuvaj kao moj deo…", title: SAVE_PART_TITLE, onClick: () => setSavePartFor(sel) },
      {
        label: "Raspored",
        items: [
          { label: "Rasporedi ravnomerno ↔", disabled: n < 3, title: "Za bar tri izabrana dela", onClick: () => distributeSelection("h") },
          { label: "Rasporedi ravnomerno ↕", disabled: n < 3, title: "Za bar tri izabrana dela", onClick: () => distributeSelection("v") },
          "separator",
          { label: "Centriraj između suseda ↔", disabled: !canCenter("h"), onClick: () => centerSelection("h") },
          { label: "Centriraj između suseda ↕", disabled: !canCenter("v"), onClick: () => centerSelection("v") },
        ],
      },
      {
        label: `Suprotna strana (${depthAxis})`,
        items: [
          { label: "Kopiraj na suprotnu stranu", onClick: () => oppositeSide(true) },
          { label: "Prebaci na suprotnu stranu", onClick: () => oppositeSide(false) },
        ],
      },
      "separator",
      { label: "Dodaj deo ovde…", onClick: () => openAddDialog(m.p) },
      { label: "Ubaci moj deo…", onClick: () => openParts(m.p) },
      { label: n > 1 ? `Ukloni (${n})` : "Ukloni", shortcut: "Del", danger: true, onClick: deleteSelected },
    ];
  }

  // ---- panels ----
  const activePanel = selPanel !== null && sel.length === 0 && selPanel < panels.length ? selPanel : null;

  /** Opens the fill dialog for the field framed by the bars `indices`, or says why there is none. */
  function openFill(indices: number[], at?: Vec3) {
    const plan = planFill(members, byCode, indices, at);
    if ("error" in plan) void showMessage({ title: "Polje se ne može ispuniti", message: plan.error });
    else setFillFor({ plan, count: indices.length });
  }

  /** "Izmeni…": the fill dialog again, for the bars the plate lies on, starting from its settings. */
  function editPanel(k: number) {
    const p = panels[k];
    if (!editing || !p) return;
    const bars = barsOf(members, byCode, p);
    const plan = bars.length >= 2 ? planFill(members, byCode, bars, panelCentre(p)) : null;
    if (!plan || "error" in plan) {
      void showMessage({
        title: "Ploča se ne može menjati",
        message: `Ne nalazim šipke na kojima ploča leži${plan ? ` (${plan.error})` : ""}. Ukloni je i ponovo ispuni polje.`,
      });
      return;
    }
    setFillFor({ plan, count: bars.length, edit: k });
  }

  /** The bars nearest a point on each side (left, right, up, down): the frame of the opening it is in. */
  function fillAround(p: P2) {
    const r: Rect = { minX: p[0] - 1, maxX: p[0] + 1, minY: p[1] - 1, maxY: p[1] + 1 };
    const others = placed(members, new Set());
    const ring = (list: Placed[]) => [...new Set((["left", "right", "up", "down"] as const).flatMap((d) => nearest(r, list, d)?.neighbor ?? []))];
    const around = ring(others);
    if (around.length < 2) {
      void showMessage({ title: "Polje se ne može ispuniti", message: "Oko ove tačke nema šipki. Klikni unutar rama, ili izaberi šipke koje okružuju polje pa „Ispuni polje…“." });
      return;
    }
    // The clicked point marks which opening is meant (e.g. below or above a gate's middle rail).
    const depthOf = (idx: number[]) => idx.reduce((s, i) => s + (members[i].a[view.depth] + members[i].b[view.depth]) / 2, 0) / idx.length;
    const gap = planFill(members, byCode, around, pointAt(view, p, depthOf(around)));
    // Between thin infill bars, the opening of the frame around them is offered too (and first): the
    // bars as strong as the strongest around the point, e.g. a gate's posts and rails, not its pickets.
    const size = (i: number) => {
      const pr = byCode.get(members[i].profileCode);
      return pr ? Math.max(pr.widthMm, pr.heightMm) : 0;
    };
    const strong = Math.max(...around.map(size));
    const frame = ring(others.filter((o) => size(o.i) >= strong));
    const sameRing = frame.length === around.length && frame.every((i) => around.includes(i));
    const whole = !sameRing && frame.length >= 2 ? planFill(members, byCode, frame, pointAt(view, p, depthOf(frame))) : null;
    if (whole && !("error" in whole) && !("error" in gap)) {
      setFillFor({
        plan: whole,
        count: frame.length,
        fromClick: true,
        fields: [
          { label: "Ceo otvor rama", note: "Ploča preko celog otvora, iza ili između tanjih šipki ispune.", plan: whole, count: frame.length },
          { label: "Samo procep oko tačke", note: "Ploča samo između najbližih šipki oko kliknute tačke.", plan: gap, count: around.length },
        ],
      });
      return;
    }
    if ("error" in gap) void showMessage({ title: "Polje se ne može ispuniti", message: gap.error });
    else setFillFor({ plan: gap, count: around.length, fromClick: true });
  }

  /** The sheet-metal part editor for a new plate, placed at one of `places`. */
  function openPlate(places: PlatePlace[], group = "") {
    if (!editing || !places.length) return;
    const initial: PanelDraft = { group, label: nextPanelLabel(panels), material: "LIM_3_1250x2500", ...places[0].frame(200, 200) };
    setPlateFor({ initial, places });
  }

  /** The sheet-metal part editor for plate `k`. */
  function editPlate(k: number) {
    if (!editing || !panels[k]) return;
    setPlateFor({ initial: panels[k], edit: k });
  }

  function removePanel(k: number) {
    if (!editing) return;
    props.onPanelsChange(panels.filter((_, j) => j !== k));
    setSelPanel(null);
  }

  function panelMenu(k: number): MenuItem[] {
    if (!editing) return [{ label: "✎ Uredi crtež", onClick: props.onStartEdit }];
    const p = panels[k];
    return [
      ...(p.cut
        ? [{ label: "Izmeni oblik i rupe…", onClick: () => editPlate(k) }]
        : [
            { label: "Izmeni…", onClick: () => editPanel(k) },
            { label: "Oblik i rupe…", title: "Iseci ploču po meri: zaobljeni ili zarubljeni uglovi, temena, rupe", onClick: () => editPlate(k) },
          ]),
      {
        label: "Materijal",
        items: PANEL_MATERIALS.map((mat) => ({
          label: `${mat.code === p.material ? "✓ " : ""}${mat.label}`,
          onClick: () => props.onPanelsChange(panels.map((q, j) => (j === k ? { ...q, material: mat.code } : q))),
        })),
      },
      ...plateAssemblyItems(k),
      "separator",
      { label: "Kopiraj", shortcut: "Ctrl+C", onClick: () => (setSelPanel(k), setClipboard([], [panels[k]]), setClipCount(1)) },
      { label: "Dupliraj", shortcut: "Ctrl+D", title: "Ista ploča pored ove", onClick: () => duplicatePlate(k) },
      { label: "Iseci", shortcut: "Ctrl+X", onClick: () => (setClipboard([], [panels[k]]), setClipCount(1), removePanel(k)) },
      "separator",
      { label: "Ukloni ploču", shortcut: "Del", danger: true, onClick: () => removePanel(k) },
    ];
  }

  /** The menu entries for plate `k` and assemblies: pick or open its assembly, take it out, or put it in one. */
  function plateAssemblyItems(k: number): MenuItem[] {
    const p = panels[k];
    const own = p.assembly && members.some((m) => m.assembly === p.assembly) ? p.assembly : null;
    if (own) {
      return [
        {
          label: `Sklop „${own}“`,
          items: [
            ...(own !== open
              ? ([
                  { label: "Izaberi ceo sklop", title: "Klik na ploču bira ceo sklop", onClick: () => (setSelPanel(null), props.onSelect(assemblyIndices(members, own))) },
                  { label: "Uđi u sklop", shortcut: "dupli klik", onClick: () => (enterAssembly(own), setSelPanel(k)) },
                ] satisfies MenuItem[])
              : []),
            { label: "Izdvoji ploču iz sklopa", title: "Ploča se opet bira i pomera sama", onClick: () => plateToAssembly(k, null) },
          ],
        },
      ];
    }
    if (open) return [];
    // The assembly it lies on comes first.
    const near = plateAssembly(members, p, null);
    const names = assemblyNames(members).sort((a, b) => Number(b === near) - Number(a === near));
    if (!names.length) return [];
    return [
      {
        label: "Dodaj u sklop",
        items: names.map((n) => ({ label: `„${n}“`, title: "Ploča se bira, pomera, kopira i briše zajedno sa sklopom", onClick: () => plateToAssembly(k, n) })),
      },
    ];
  }

  /** Puts plate `k` into assembly `name`, which is then selected, or takes it out of its own (null). */
  function plateToAssembly(k: number, name: string | null) {
    if (!editing) return;
    props.onPanelsChange(setPlatesAssembly(panels, [k], name));
    if (name && name !== open) {
      setSelPanel(null);
      props.onSelect(assemblyIndices(members, name));
    } else setSelPanel(open && !name ? null : k);
  }

  /** Corner joints between the selected pieces, as a submenu; nothing when no two of them meet. */
  /** Turns every selected rectangular tube a quarter about its own axis (upright ↔ flat). */
  function turnSelection() {
    const set = new Set(sel.filter((i) => canTurn(byCode.get(members[i].profileCode))));
    if (!editing || !set.size) return;
    onChange(members.map((m, i) => (set.has(i) ? { ...m, turned: !m.turned } : m)));
  }

  /** Puts the ends of the selected bars that stop inside another bar on its near face, its centreline or its far face. */
  function endsOfSelection(to: EndTo) {
    if (!editing || !sel.length) return;
    const r = endsTo(members, sel, to, byCode);
    if (r.moved) onChange(r.members);
    else
      void showMessage({
        title: "Nema šta da se menja",
        message: r.skipped
          ? "Izabrane šipke se sastaju u uglovima ili su u gerungu; tu se spoj bira u traci ispod crteža (gerung ili sučeono)."
          : to === "face"
            ? "Krajevi izabranih šipki već staju uz ivicu, ili ne ulaze u drugu šipku."
            : "Krajevi izabranih šipki su već tu, ili ne ulaze u drugu šipku.",
      });
  }

  function jointItems(): MenuItem[] {
    return jointMenuItems(members, sel, byCode, (r) => {
      if (!("error" in r)) onChange(r);
      else void showMessage({ title: "Spoj nije moguć", message: jointError(members, r) });
    });
  }

  /**
   * Opens the new-size box for a clicked dimension: "w"/"h" the overall size, "p<i>" a piece's
   * length (both stretch the model), "g<dir>" the clear distance from the selection to its
   * neighbour on that side (moves the selection).
   */
  function openResize(which: string, clientX: number, clientY: number) {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !members.length) return;
    const at = { x: clientX - r.left, y: clientY - r.top };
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
        stretching(`Ukupna ${AXIS_DIMS[view.u]}`, b.maxX - b.minX, [side([-1, 0], "← levo", centre), side([1, 0], "desno →", centre)], 1);
      } else {
        stretching(`Ukupna ${AXIS_DIMS[view.v]}`, b.maxY - b.minY, [side([0, -1], "↑ gore", centre), side([0, 1], "↓ dole", centre)], 0);
      }
      return;
    }
    if (which.startsWith("g")) {
      const dir = which.slice(1) as GapDir;
      const box = selRect(members, sel);
      const gap = box && nearest(box, placed(members, selSet), dir);
      if (!gap) return;
      const neighbor = members[gap.neighbor]?.label || "susednog dela";
      setResize({ ...at, title: `Razmak do: ${neighbor}`, current: gap.gap, sides: null, initial: 0, plan: gapPlan(dir, gap.gap), allowZero: true });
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
    stretching(`Dužina: ${m.label || "deo"}`, cuts[i].longMm, bFirst ? [away, toward] : [toward, away], 1);
  }

  /**
   * Typing a clear distance to the neighbour on side `dir`: the selection moves straight toward or
   * away from it, and nothing else moves. Refused when that would run into the piece on the other side.
   */
  function gapPlan(dir: GapDir, current: number): ResizePlan {
    const picked = new Set(sel);
    return (list, value) => {
      const box = selRect(list, sel);
      if (!box) return { error: "Ništa nije izabrano." };
      const others = placed(list, picked);
      // Moving by `shift` away from the neighbour grows this gap and shrinks the one behind.
      const shift = value - current;
      const behind = nearest(box, others, opposite(dir));
      if (behind && shift > behind.gap + 0.05) {
        const who = list[behind.neighbor]?.label || "drugi deo";
        return { error: `Udario bi u ${who}: na drugoj strani ima mesta za najviše ${number(round1(current + behind.gap))} mm.` };
      }
      const toward = GAP_WAY[dir];
      const screen: P2 = [-toward[0] * shift, -toward[1] * shift];
      const d = worldDelta(view, screen);
      const mm = number(Math.abs(round1(shift)), shift % 1 ? 1 : 0);
      return {
        members: list.map((m, i) => (picked.has(i) ? translate(m, d) : m)),
        note: `Pomera se ${picked.size === 1 ? "izabrani deo" : `izabrano (${countPieces(picked.size)})`} ${mm} mm, ${screenWay(screen)}. Ostali delovi ostaju na mestu.`,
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

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    const mouse = e.pointerType === "mouse";
    if (resize) setResize(null);
    // Middle button, or Space + left button, pans the drawing with the mouse.
    const panButton = mouse && (e.button === 1 || (e.button === 0 && spaceHeld));
    if (mouse && e.button !== 0 && !panButton) return;
    if (panButton) e.preventDefault();
    wrapRef.current?.focus({ preventScroll: true });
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
    const resizeAttr = (e.target as Element).closest("[data-resize]")?.getAttribute("data-resize");
    if (resizeAttr && editing) {
      drag.current = null;
      openResize(resizeAttr, e.clientX, e.clientY);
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
    if (editing && tool === "stretch" && memberAttr != null) {
      const i = Number(memberAttr);
      props.onSelect([i]);
      drag.current = { kind: "stretch", ...base, i, startP: toSvg(e.clientX, e.clientY), start: members, key: nextKey() };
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

    if (!d || (d.kind !== "pinch" && !d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_PX)) {
      if (drawing && e.pointerType === "mouse") {
        // Hovering: show where the bar would start.
        const t = drawTarget(toSvg(e.clientX, e.clientY), null, free);
        setCursor(t.p);
        setHint(t.snap);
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
    if (d.kind === "plate") {
      const step = free ? 1 : 5;
      const du = Math.round((p[0] - d.startP[0]) / step) * step;
      const dv = Math.round((p[1] - d.startP[1]) / step) * step;
      const origin = [...d.origin] as Vec3;
      origin[view.u] += du;
      origin[view.v] += view.flipV ? -dv : dv;
      props.onPanelsChange(
        panels.map((q, j) => (j === d.k ? { ...q, origin } : q)),
        d.key,
      );
      setLive({ p, text: `↔ ${number(du)}  ↕ ${number(-dv)}` });
      return;
    }
    if (d.kind === "box") {
      // The selection follows the rectangle live, so you see what you are about to pick.
      const hits = pick(boxHits(d.a, p, e.altKey));
      const next = d.base.length ? [...d.base, ...hits.filter((i) => !d.base.includes(i))] : hits;
      if (next.length !== sel.length || next.some((i, k) => i !== sel[k])) props.onSelect(next);
      setMarquee({ a: d.a, b: p, inside: e.altKey });
      setLive({ p, text: `${countPieces(next.length)}${e.altKey ? " · samo ceo deo unutra (Alt)" : ""}` });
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
    setLive({ p, text: `pomeraj → ${number(delta[0])}  ↑ ${number(-delta[1])} mm${equal ? "  · jednaki razmaci" : ""}` });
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
      }
      else if (typeof d.tap === "number") props.onSelect(pick([d.tap]));
    } else if (d.kind === "move" && sel.length > 1) {
      props.onSelect(pick([d.tap]));
    }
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
    const dimName = AXIS_DIMS[horizontal ? view.u : view.v];
    if (at === null || !gap) {
      onChange(d.start, d.key);
      setLive({ p, text: "Ovaj deo ide celom dužinom: vuci ga popreko ili uhvati deo na kraju" });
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
    setLive({ p, text: `${delta >= 0 ? "+" : "−"}${number(Math.abs(delta), delta % 1 ? 1 : 0)} mm · ${dimName} ${number(size)} mm` });
  }

  function pickPanel(k: number) {
    props.onSelect([]);
    setSelPanel(k);
  }

  function deleteSelected() {
    if (!editing || !sel.length) return;
    const r = withoutPieces(members, panels, sel);
    if (r.panels.length < panels.length) setSelPanel(null);
    props.onDrawingChange(r.members, r.panels);
    props.onSelect([]);
  }

  // ---- assemblies ----
  /** Joins the selection into one assembly, after asking its name. */
  function startJoin() {
    if (!editing || open || !sel.length) return;
    // Plates added to one whole assembly go into it, with no name to ask.
    const whole = wholeAssemblies(members, sel);
    if (whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length) {
      if (!extraPlates.length) return;
      props.onPanelsChange(setPlatesAssembly(panels, extraPlates, whole[0]));
      clearExtra();
      return;
    }
    if (sel.length + extraPlates.length < 2) return;
    setJoinFor(sel);
  }

  function join(indices: number[], name: string) {
    const r = joinAssembly(members, panels, indices, [...plateIdxFor(indices), ...extraPlates], name);
    props.onDrawingChange(r.members, r.panels);
    props.onSelect(indices);
    clearExtra();
  }

  /** Splits the assemblies taken whole in the selection back into loose pieces. */
  function splitSelection() {
    const names = wholeAssemblies(members, sel);
    if (!editing || !names.length) return;
    const r = splitAssemblies(members, panels, names);
    props.onDrawingChange(r.members, r.panels);
  }

  /** Takes the selected pieces out of the open assembly: they stand alone again. */
  function leaveAssembly() {
    if (!editing || !open || !sel.length) return;
    const r = takeOut(members, panels, sel, open);
    props.onDrawingChange(r.members, r.panels);
    if (r.empty) props.onOpenAssembly(null);
    props.onSelect([]);
  }

  function enterAssembly(name: string, piece?: number) {
    props.onOpenAssembly(name);
    props.onSelect(piece !== undefined ? [piece] : []);
    setSelPanel(null);
  }

  /** Leaves the open assembly, which stays selected as a whole. */
  function exitAssembly() {
    if (!open) return;
    props.onOpenAssembly(null);
    props.onSelect(assemblyIndices(members, open));
  }

  function onDoubleClick(e: ReactMouseEvent<SVGSVGElement>) {
    if (tool !== "select") return;
    // The drawing captures the pointer while a piece is pressed, so the event's target is the drawing
    // itself: find the piece under the pointer instead.
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest("[data-member]"));
    const attr = hit?.closest("[data-member]")?.getAttribute("data-member");
    const i = attr != null ? Number(attr) : null;
    const name = i !== null ? members[i]?.assembly : undefined;
    // A plate of an assembly opens it too, with the plate picked.
    const plateAttr = i === null ? document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest("[data-panel]"))?.closest("[data-panel]")?.getAttribute("data-panel") : null;
    const k = plateAttr != null ? Number(plateAttr) : null;
    const owner = k !== null ? plateOwner(members, panels[k], open) : null;
    if (i !== null && name && name !== open) enterAssembly(name, i);
    else if (k !== null && owner) {
      enterAssembly(owner);
      setSelPanel(k);
    } else if (i === null && k === null && open) exitAssembly();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === " ") {
      // Space + drag pans with the mouse; keep the page from scrolling.
      e.preventDefault();
      if (!spaceHeld) setSpaceHeld(true);
      return;
    }
    if (e.key === "Escape") {
      const d = drag.current;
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
      else if (open && !sel.length) exitAssembly();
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
      if (e.shiftKey) splitSelection();
      else startJoin();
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
      props.onPanelsChange(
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
      return { i, m, a, b, t, len2d, depth, round, points, sec, dim: offPlane.has(i) || locked.has(i), holes: holeMarks(view, m, profile), fits: fittingMarks(view, m, profile, (c) => itemByCode.get(c)) };
    })
    .filter((s) => s !== null)
    .sort((s1, s2) => s1.depth - s2.depth);

  const minorStep = GRID_STEPS.find((s) => s / pxSize >= 14) ?? 10000;
  const majorStep = minorStep * 5;
  const fs = 11.5 * pxSize;
  /** A dashed box around each assembly selected whole, and around the open one. */
  const assemblyBoxes = [...new Set([...wholeAssemblies(members, sel), ...(open ? [open] : [])])].flatMap((name) => {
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
      className="outline-none"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Segmented
          value={viewKey}
          onChange={switchView}
          options={VIEWS.map((v) => ({ value: v.key, label: v.short }))}
        />
        <Segmented
          value={tool}
          onChange={(t) => {
            setTool(t);
            setDrawStart(null);
            setCursor(null);
            setLive(null);
            setHint(null);
            if (t !== "measure") setMeasure(null);
            setProtractor(null);
          }}
          options={[
            { value: "select", label: "↖ Izbor" },
            ...(editing ? [{ value: "draw" as const, label: "✏ Crtaj" }] : []),
            ...(editing ? [{ value: "stretch" as const, label: "↔ Razvuci" }] : []),
            { value: "measure", label: "📏 Meri" },
            { value: "angle", label: "📐 Ugao" },
          ]}
        />
        {editing && (
          <>
            <button
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${snapOn ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-400"}`}
              onClick={() => setSnapOn(!snapOn)}
              title="Lepljenje za krajeve, sredine i stranice drugih delova, prave uglove i okrugle mere. Shift privremeno isključuje."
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
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400"
              onClick={() => openParts(null)}
              title="Ubaci deo koji si sačuvao (desni klik na izabrane delove → Sačuvaj kao moj deo)"
            >
              ★ Moji delovi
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
        <button
          className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${posOn ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-400 hover:border-steel-400"}`}
          onClick={() => setPosOn(!posOn)}
          aria-pressed={posOn}
          title="Brojevi pozicija iz krojne liste na delovima"
        >
          # Pozicije
        </button>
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
              {props.saveStatus}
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

      {(planes.length >= 2 || plane !== null) && (
        <PlaneBar
          axis={AXIS_DIMS[view.depth]}
          planes={planes}
          value={plane}
          onChange={(v) => {
            setPlane(v);
            // Pieces in other planes can no longer be clicked, so they leave the selection.
            if (v !== null) props.onSelect([]);
          }}
        />
      )}

      <div
        className={`drawing-area relative overflow-hidden rounded-lg bg-[#0c3a66] ${editing ? "ring-2 ring-spark-500/70" : "ring-1 ring-sky-200/10"}`}
      >
        {/* The hints for the tool lie over the top of the drawing, so the drawing never moves under
            the pointer when a tool is picked. */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-col gap-2">
          {open && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 self-start rounded-md bg-amber-950/90 px-3 py-1.5 text-xs text-amber-100 shadow-lg ring-1 ring-amber-700">
              <span>
                Unutar sklopa <b>„{open}“</b>: menjaš pojedinačne delove, ostalo miruje.
              </span>
              <button className="rounded border border-amber-600 bg-amber-900 px-2 py-0.5 font-semibold hover:bg-amber-800" onClick={exitAssembly}>
                Izađi iz sklopa (Esc)
              </button>
            </div>
          )}
          {tool === "measure" && (
            <div className="rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              {/* All the steps share one cell, so the drawing does not jump when the text changes. */}
              <span className="grid">
                {[
                  "Klikni prvu tačku, pa drugu. Lepi se za krajeve, uglove i ivice delova (Shift isključuje); vodoravno i uspravno se samo poravna.",
                  "Klikni drugu tačku. Do nje možeš da zumiraš točkićem i pomeriš crtež srednjim tasterom. Esc ili desni klik poništava.",
                  "Novi klik počinje novo merenje. Esc ili desni klik briše merenje.",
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
                  "Klikni teme ugla (gde se šipke sastaju), pa po jednu tačku na svakom kraku. Lepi se za krajeve, uglove i ivice delova (Shift isključuje).",
                  "Klikni tačku na prvom kraku. Esc ili desni klik poništava.",
                  "Klikni tačku na drugom kraku. Esc ili desni klik poništava.",
                  "Ugao je na crtežu, uz dopunu do 180°. Novi klik počinje novo merenje, Esc ili desni klik ga briše.",
                ].map((t, k) => (
                  <span key={k} className={`col-start-1 row-start-1 ${k === Math.min(protractor?.pts.length ?? 0, 3) ? "" : "invisible"}`}>
                    {t} Ovo je ugao kako se vidi u ovom pogledu; za šipke koje ne leže u njemu izmeri u 3D.
                  </span>
                ))}
              </span>
            </div>
          )}

          {editing && tool === "stretch" && (
            <div className="rounded-md bg-steel-900/90 px-3 py-2 text-xs text-steel-300 shadow-lg ring-1 ring-steel-700">
              Uhvati deo na ivici (nogu, stub, stranicu) i vuci: on i sve iza njega se pomera, a šipke koje idu preko se produžavaju ili skraćuju. Po
              10 mm, Shift po 1 mm. Tačnu meru upiši klikom na kotu.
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
                  Pritisni na početak šipke, drži i vuci do kraja, pa pusti. Kraj se lepi za krajeve, sredine i stranice drugih delova.
                </span>
                <span className={`col-start-1 row-start-1 ${drawStart ? "" : "invisible"}`}>Vuci do kraja šipke i pusti. Esc odustaje.</span>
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
            cursor: spaceHeld ? "grab" : drawing || tool === "measure" || tool === "angle" ? "crosshair" : "default",
            fontFamily: "var(--font-geist-mono), monospace",
          }}
          onPointerDown={onPointerDown}
          onMouseDown={(e) => {
            // Middle button pans; stop the browser's auto-scroll.
            if (e.button === 1) e.preventDefault();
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
              const on = activePanel === k || extraSet.has(k) || (!!p.assembly && wholeSel.has(p.assembly));
              const still = plateLocked(p, open);
              return (
                <path
                  key={`panel${k}`}
                  data-panel={still ? undefined : k}
                  opacity={still ? 0.22 : 1}
                  d={panelPath(view, p)}
                  fillRule="evenodd"
                  fill={on ? "rgba(255,138,61,0.35)" : color.fill}
                  fillOpacity={on ? 1 : 0.28}
                  stroke={on ? "#ff8a3d" : color.stroke}
                  strokeWidth={on ? 2 : 1}
                  strokeDasharray={on ? undefined : "6 3"}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents={still || drawing || tool === "measure" || tool === "angle" ? "none" : undefined}
                  style={{ cursor: "pointer" }}
                >
                  <title>{`${p.label || "Ploča"} · ${panelMaterial(p.material).label}${p.assembly ? ` · sklop „${p.assembly}“` : ""}`}</title>
                </path>
              );
            })}

          {shapes.map((s) => {
            const isSel = selSet.has(s.i);
            const isHi = !isSel && highlight !== null && memberPos[s.i] === highlight;
            const fill = isSel ? "rgba(255,138,61,0.5)" : isHi ? "rgba(255,178,125,0.28)" : "rgba(186,230,253,0.12)";
            const stroke = isSel ? "#ff8a3d" : isHi ? "#ffb27d" : "#e0f2fe";
            const cur = drawing || tool === "measure" || tool === "angle" ? "crosshair" : editing && tool === "stretch" ? "col-resize" : editing ? "move" : "pointer";
            return (
              <g
                key={s.i}
                data-member={s.dim ? undefined : s.i}
                style={{ cursor: cur }}
                opacity={s.dim ? 0.22 : 1}
                pointerEvents={s.dim ? "none" : undefined}
              >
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
                  <circle key={`h${k}`} cx={h.c[0]} cy={h.c[1]} r={h.r} fill="#04213d" stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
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
                  <text x={b.x} y={b.y} fontSize={b.pos > 99 ? fs * 0.75 : fs * 0.95} fill="#f0f9ff" textAnchor="middle" dominantBaseline="central" fontWeight={600}>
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
                  {editing && <title>Klikni da upišeš novu dužinu</title>}
                  {number(Math.round(cuts[s.i].longMm))}
                </text>
              );
            })}

          {bounds && (
            <>
              <DimH x1={bounds.minX} x2={bounds.maxX} y={bounds.maxY + fs * 2.4} fs={fs} label={number(bounds.maxX - bounds.minX)} />
              <DimV y1={bounds.minY} y2={bounds.maxY} x={bounds.minX - fs * 2.4} fs={fs} label={number(bounds.maxY - bounds.minY)} />
              {editing && tool === "select" && (
                <>
                  <DimHit
                    which="w"
                    cx={(bounds.minX + bounds.maxX) / 2}
                    cy={bounds.maxY + fs * 2.4 - fs * 0.7}
                    w={fs * 0.62 * number(bounds.maxX - bounds.minX).length + fs}
                    h={fs * 1.35}
                    px={pxSize}
                  />
                  <DimHit
                    which="h"
                    cx={bounds.minX - fs * 2.4 - fs * 0.7}
                    cy={(bounds.minY + bounds.maxY) / 2}
                    w={fs * 1.35}
                    h={fs * 0.62 * number(bounds.maxY - bounds.minY).length + fs}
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
                {b.open ? `Unutar sklopa „${b.name}“` : `Sklop „${b.name}“`}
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
        {resize && editing && (
          <ResizePopup
            key={`${resize.x},${resize.y},${resize.title}`}
            x={resize.x}
            y={resize.y}
            area={size}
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
              wrapRef.current?.focus({ preventScroll: true });
            }}
            onClose={() => {
              setResize(null);
              wrapRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {plane !== null && (
          <div className="pointer-events-none absolute top-2 left-2 rounded bg-steel-950/80 px-2 py-1 text-xs text-sky-100">
            Radna ravan: <b>{planeLabel(plane)}</b> · ostali delovi su prigušeni
          </div>
        )}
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
          defaultGroup={touchedGroup(pointAt(view, addAt.p, addAt.depth)) ?? NEW_GROUP}
          nextLabel={nextBarLabel(members)}
          onClose={() => {
            setAddAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onAdd={(m) => {
            onChange([...members, open ? { ...m, assembly: open } : m]);
            props.onSelect([members.length]);
            setAddAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {partsAt && (
        <PartsDialog
          view={view}
          byCode={byCode}
          onClose={() => {
            setPartsAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onInsert={(pieces, plates) => {
            insertPart(pieces, partsAt, plates);
            setPartsAt(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {savePartFor && (
        <SavePartDialog
          pieces={savePartFor.filter((i) => i < members.length).map((i) => members[i])}
          plates={platesWith(members, panels, savePartFor).map((k) => panels[k])}
          onClose={() => {
            setSavePartFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {plateFor && (
        <PlateEditor
          initial={plateFor.initial}
          places={plateFor.places}
          onSubmit={(panel) => {
            const k = plateFor.edit;
            if (k !== undefined) props.onPanelsChange(panels.map((q, j) => (j === k ? panel : q)));
            else props.onPanelsChange([...panels, withAssembly(panel)]);
            props.onSelect([]);
            setSelPanel(k ?? panels.length);
            setPlateFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onClose={() => {
            setPlateFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {fittingsFor && (
        <FittingsDialog
          members={members}
          indices={fittingsFor}
          catalog={props.catalog}
          onChange={onChange}
          onClose={() => {
            setFittingsFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {holesFor && (
        <HolesDialog
          members={members}
          indices={holesFor}
          byCode={byCode}
          onChange={onChange}
          onClose={() => {
            setHolesFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {groupFor && (
        <GroupDialog
          count={groupFor.length}
          groups={groupNames}
          initial={newGroupName()}
          onClose={() => {
            setGroupFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onSubmit={(name) => {
            assignGroup(groupFor, name);
            setGroupFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {fillFor && (
        <FillDialog
          plan={fillFor.plan}
          count={fillFor.count}
          fields={fillFor.fields}
          fromClick={fillFor.fromClick}
          initialLabel={fillFor.edit !== undefined ? panels[fillFor.edit].label : nextPanelLabel(panels)}
          editing={
            fillFor.edit !== undefined
              ? { place: placeOf(panels[fillFor.edit]), material: panels[fillFor.edit].material, inset: panels[fillFor.edit].inset ?? 0 }
              : undefined
          }
          onClose={() => {
            setFillFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onSubmit={(panel) => {
            const k = fillFor.edit;
            if (k !== undefined) props.onPanelsChange(panels.map((q, j) => (j === k ? { ...panel, group: q.group, assembly: q.assembly } : q)));
            else props.onPanelsChange([...panels, withAssembly(panel)]);
            props.onSelect([]);
            setSelPanel(k ?? panels.length);
            setFillFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      {activePanel !== null && (
        <PanelPanel
          panel={panels[activePanel]}
          editing={editing}
          onChange={(next) => props.onPanelsChange(panels.map((q, j) => (j === activePanel ? next : q)), `panel-${activePanel}`)}
          onEdit={() => (panels[activePanel].cut ? editPlate(activePanel) : editPanel(activePanel))}
          onShape={() => editPlate(activePanel)}
          onDelete={() => removePanel(activePanel)}
        />
      )}

      <AssemblyStrip
        members={members}
        sel={sel}
        plates={extraPlates.length}
        open={open}
        editing={editing}
        onJoin={startJoin}
        onEnter={(name) => enterAssembly(name)}
        onExit={exitAssembly}
        onRename={setRenameFor}
        onSplit={splitSelection}
        onLeave={leaveAssembly}
      />

      {joinFor && (
        <AssemblyDialog
          title="Spoji u sklop"
          count={joinFor.length}
          plates={new Set([...plateIdxFor(joinFor), ...extraPlates]).size}
          initial={suggestAssemblyName(members, panels, joinFor)}
          taken={assemblyNames(
            members.filter((_, i) => !joinFor.includes(i)),
            panels,
          )}
          onClose={() => {
            setJoinFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onSubmit={(name) => {
            join(joinFor, name);
            setJoinFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {renameFor && (
        <AssemblyDialog
          title="Preimenuj sklop"
          count={assemblyIndices(members, renameFor).length}
          initial={renameFor}
          taken={assemblyNames(members, panels).filter((n) => n !== renameFor)}
          onClose={() => {
            setRenameFor(null);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          onSubmit={(name) => {
            const r = renameAssembly(members, panels, renameFor, name);
            props.onDrawingChange(r.members, r.panels);
            if (props.openAssembly === renameFor) props.onOpenAssembly(name);
            setRenameFor(null);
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
        catalog={props.catalog}
        editing={editing}
        onChange={onChange}
        onSelect={props.onSelect}
        onDelete={deleteSelected}
        onDistribute={distributeSelection}
        onOpposite={oppositeSide}
        onCopy={copySelectionBy}
        onMirror={mirrorSelection}
        onNewGroup={() => setGroupFor(sel)}
        depthAxis={AXIS_DIMS[view.depth]}
        openAssembly={open}
      />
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
  const axis = AXIS_DIMS[view.depth];
  return depths.map((depth, k) => {
    const name = names && depths.length >= 2 ? (k === 0 ? names[0] : k === depths.length - 1 ? names[1] : null) : null;
    return { depth, label: `${name ? `${name} · ` : ""}${axis} ${number(depth)} mm` };
  });
}

function PlaneBar({ axis, planes, value, onChange }: { axis: string; planes: Plane[]; value: number | null; onChange: (v: number | null) => void }) {
  const [custom, setCustom] = useState("");
  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 text-xs font-semibold whitespace-nowrap ${active ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 bg-steel-800 text-steel-300 hover:border-steel-400"}`;
  const commit = () => {
    const v = Number(custom.replace(",", "."));
    if (custom.trim() && Number.isFinite(v)) onChange(round1(v));
  };
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-md bg-steel-850 px-3 py-2 text-xs text-steel-300">
      <span className="mr-1" title="Delovi se crtaju, dodaju i lepe u izabranu ravan; delovi iz drugih ravni se ne mogu slučajno uhvatiti">
        Radna ravan:
      </span>
      <button className={btn(value === null)} onClick={() => onChange(null)}>
        Sve
      </button>
      {planes.length <= 8 ? (
        planes.map((p) => (
          <button key={p.depth} className={btn(value !== null && Math.abs(value - p.depth) < 0.5)} onClick={() => onChange(p.depth)}>
            {p.label}
          </button>
        ))
      ) : (
        <select className="input w-auto py-1 text-xs" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">— izaberi ravan —</option>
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
          placeholder={`${axis}, mm`}
          inputMode="decimal"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          aria-label={`Druga ravan, ${axis} u mm`}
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

/** A screen direction as an arrow and a word, e.g. "desno →" or "↗ gore desno". */
function screenWay([dx, dy]: P2): string {
  const deg = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
  const k = Math.round(deg / 45) % 8;
  return ["desno →", "↗ gore desno", "↑ gore", "↖ gore levo", "← levo", "↙ dole levo", "↓ dole", "↘ dole desno"][k];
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
      <title>Klikni da upišeš novu meru; konstrukcija se razvuče, a spojevi ostaju</title>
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
  const label = `${gap.equal ? "= " : ""}${number(round1(gap.gap), gap.gap % 1 ? 1 : 0)}`;
  return (
    <g pointerEvents="none" opacity={gap.chained ? 0.75 : 1}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={1.5} strokeDasharray={gap.chained ? "4 3" : undefined} vectorEffect="non-scaling-stroke" />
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
        {editable && <title>Klikni da upišeš tačan razmak; pomera se izabrano</title>}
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
  const lines = pts.slice(1).map(([x, y], k) => (
    <line key={k} x1={v[0]} y1={v[1]} x2={x} y2={y} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
  ));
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
            dopuna {fmtDeg(180 - deg)}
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
  const fmt = (v: number) => number(round1(v), round1(v) % 1 ? 1 : 0);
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
      <text
        x={mx + 10 * px}
        y={my - 10 * px}
        fontSize={fs * 1.15}
        fill={color}
        fontWeight={700}
        stroke="#0c3a66"
        strokeWidth={fs * 0.35}
        paintOrder="stroke"
      >
        {fmt(len)} mm
        {slanted && (
          <tspan x={mx + 10 * px} dy={fs * 1.3} fontSize={fs * 0.9} fontWeight={500}>
            ↔ {fmt(dx)} · ↕ {fmt(dy)} · {fmtDeg((Math.atan2(dy, dx) * 180) / Math.PI)} od vodoravne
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
      {(snap.kind === "kraj" || snap.kind === "ugao") && <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      {snap.kind === "sredina" && (
        <polygon points={`${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}`} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {snap.kind === "sredina stranice" && (
        <polygon points={`${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}`} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {(snap.kind === "na šipki" || snap.kind === "ivica" || snap.kind === "stranica") && <circle cx={x} cy={y} r={r} fill="none" stroke="#4ade80" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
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

/**
 * The line above the selection panel for assemblies: what is selected and what can be done with it
 * (join, open, rename, split), or that an assembly is open.
 */
function AssemblyStrip(props: {
  members: MemberDraft[];
  sel: number[];
  /** Plates added to the selection with Ctrl+click. */
  plates: number;
  open: string | null;
  editing: boolean;
  onJoin: () => void;
  onEnter: (name: string) => void;
  onExit: () => void;
  onRename: (name: string) => void;
  onSplit: () => void;
  onLeave: () => void;
}) {
  const { members, sel, open, editing, plates } = props;
  const whole = wholeAssemblies(members, sel);
  const platesNote = plates ? ` + ${plates} ${plates === 1 ? "ploča" : plates < 5 ? "ploče" : "ploča"}` : "";
  const btn = "rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400";
  const justOne = whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length;
  let body: ReactNode = null;
  if (open) {
    body = (
      <>
        <span>
          Unutar sklopa <b className="text-amber-200">„{open}“</b>
          {sel.length ? ` · izabrano ${sel.length}` : " · klikni deo da ga menjaš"}
        </span>
        {editing && sel.length > 0 && (
          <button className={btn} onClick={props.onLeave} title="Izabrani delovi više nisu deo sklopa">
            Izdvoji iz sklopa
          </button>
        )}
        <button className={btn} onClick={props.onExit}>
          Izađi iz sklopa (Esc)
        </button>
      </>
    );
  } else if (justOne) {
    const n = sel.length;
    body = (
      <>
        <span>
          Sklop <b className="text-orange-200">„{whole[0]}“</b> · {countPieces(n)}
        </span>
        {editing && plates > 0 && (
          <button className={btn} onClick={props.onJoin} title="Ctrl+J: ploče se biraju i pomeraju zajedno sa sklopom">
            ⧉ Dodaj {plates === 1 ? "ploču" : `ploče (${plates})`} u sklop (Ctrl+J)
          </button>
        )}
        <button className={btn} onClick={() => props.onEnter(whole[0])} title="Ili dupli klik na sklop">
          Uđi u sklop
        </button>
        {editing && (
          <>
            <button className={btn} onClick={() => props.onRename(whole[0])}>
              Preimenuj
            </button>
            <button className={btn} onClick={props.onSplit} title="Ctrl+Shift+J">
              Razdvoji
            </button>
          </>
        )}
      </>
    );
  } else if (editing && sel.length + plates > 1) {
    body = (
      <>
        <span className="text-steel-400">
          {whole.length ? `Izabrano ${whole.length > 1 ? `${whole.length} sklopa` : "sklop"} i još delova` : sel.length > 1 ? "Više izabranih delova" : "Izabran deo"}
          {platesNote}.
        </span>
        <button className={btn} onClick={props.onJoin} title="Ctrl+J: izabrano postaje jedan element koji se bira jednim klikom">
          ⧉ Spoji u sklop (Ctrl+J)
        </button>
        {whole.length > 1 && (
          <button className={btn} onClick={props.onSplit}>
            Razdvoji sklopove
          </button>
        )}
      </>
    );
  }
  if (!body) return null;
  return <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-steel-900/60 px-3 py-1.5 text-xs text-steel-300 ring-1 ring-steel-700">{body}</div>;
}

/** Group for drawn bars that touch nothing yet. */
const NEW_GROUP = "Novi delovi";

/** Distance from point p to the segment a–b, in 3D. */
function pointSegment3(p: Vec3, a: Vec3, b: Vec3): number {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]);
}
