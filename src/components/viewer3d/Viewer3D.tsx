"use client";

import { tr } from "@/lib/i18n";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EdgesGeometry, type BufferGeometry, type Matrix4, Mesh, Vector3 } from "three";
import { parseLength, toUnit } from "@/lib/format";
import { DRAG_KEY } from "@/lib/useHistory";
import { canSlide, SLIDE_PX, slideAt, slideStart, slideText, slidTo, typedSlide, type SlideAt, type SlideThing } from "@/lib/slide";
import { PANEL_COLORS, PANEL_MATERIALS, panelCorners, panelMaterial } from "@/lib/panels";
import type { CatalogItemLite, MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { cutSummary, isSlanted, resolveCuts } from "@/lib/joints";
import {
  cutGeometry,
  FINISH_LOOK as FINISHES,
  fittingGeometries,
  fittingMatrices,
  holeGeometry,
  holeMatrices,
  memberMatrix,
  modelBounds,
  panelGeometry,
  profileGeometry,
} from "@/lib/viewer3d/profile3d";
import { isTextField } from "@/lib/textField";
import { recall3D, remember3D } from "@/lib/sketch/viewState";
import { ContextMenu, type MenuItem } from "@/components/sketch/ContextMenu";
import type { Finish, SolidShape } from "@/lib/fittings";
import { addCopies, platesWith } from "@/lib/parts";
import {
  assemblyIndices,
  expandPick,
  levels,
  outOf,
  plateLocked,
  plateOwner,
  putIn,
  titleOf,
  unitOf,
  wholeAssemblies,
  within,
  withoutPieces,
} from "@/lib/assembly";
import { adoptLinks, partAsAssembly } from "@/lib/linked";
import { VIEWS } from "@/lib/sketch/views";
import { ModelTools, type AlignStart, type ModelTool, type ModelToolsHandle, type ToolOptions } from "@/components/viewer3d/ModelTools";
import { GuideLine } from "@/components/viewer3d/tools/GuideLine";
import { EDIT_TOOLS, MeasureBox, OptionsBar, TOOL_KEYS, ToolHint, ToolPalette, hasOptions, type Tool } from "@/components/viewer3d/ToolOverlay";
import { createToolStatus } from "@/lib/viewer3d/toolStatus";
import type { PullSpot } from "@/lib/viewer3d/aims";
import type { DrillSpot } from "@/lib/viewer3d/drill";
import { faceNormal, faceSize, faceTitle, faceToward, platesOnFace, sameFace, sideOutline, sideWord, type Face } from "@/lib/viewer3d/faces";
import { snapScene, type Grab, type Guide } from "@/lib/viewer3d/infer";
import { barEndPlaces } from "@/lib/sketch/platePlaces";
import { OpenAssemblyBar, useAssemblies } from "@/components/sketch/useAssemblies";
import { PartsDialog } from "@/components/sketch/PartsDialog";
import { StructureTree } from "@/components/viewer3d/StructurePanel";
import { CameraRig, PRESETS, type Preset, type Rig } from "@/components/viewer3d/CameraRig";
import { Marquee } from "@/components/viewer3d/Marquee";
import { MovePad } from "@/components/viewer3d/MovePad";
import { useExtraPlates } from "@/components/sketch/useExtraPlates";
import { PanelPanel } from "@/components/sketch/PanelPanel";
import { CopyTools } from "@/components/sketch/CopyTools";
import { SelectionPanel } from "@/components/sketch/SelectionPanel";
import { FittingsDialog, type FittingsAsk } from "@/components/sketch/FittingsDialog";
import { HolesDialog, type HolesAsk } from "@/components/sketch/HolesDialog";
import { FaceLight } from "@/components/viewer3d/FaceLight";
import { FaceStrip } from "@/components/viewer3d/FaceStrip";
import { AssemblyStrip } from "@/components/viewer3d/AssemblyStrip";
import { useEditActions } from "@/components/viewer3d/useEditActions";
import { insideBox, type ScreenBox } from "@/lib/viewer3d/marquee";
import { countPaste, getClipboard, getClipboardPlates, nextPasteNumber, setClipboard } from "@/lib/sketch/clipboard";
import { SavePartDialog } from "@/components/sketch/SavePartDialog";
import { jointError, jointMenuItems } from "@/components/sketch/jointMenu";
import { showMessage } from "@/components/ui/dialogs";
import { LEAN_NONE, LEAN_TITLE, canLean, leanSelection } from "@/components/sketch/jointMenu";

/** Editing the drawing from the 3D view: the same edit mode as the interactive drawing. */
export interface Edit3D {
  editing: boolean;
  /** Puts changed pieces in the drawing, starting edit mode first when needed (it may ask, and refuse). */
  apply: (members: MemberDraft[], mergeKey?: string) => void;
  /**
   * Puts changed pieces and plates in the drawing as one step (copies with their plates, a changed
   * plate). What should follow only if the user agreed (the new selection, the clipboard) goes in `onDone`.
   */
  applyDrawing: (members: MemberDraft[], panels: PanelDraft[], mergeKey?: string, onDone?: () => void) => void;
  /** Starts edit mode; false when the user declined. */
  onStartEdit: () => Promise<boolean>;
  onSave: () => void;
  onCancel: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  saveLabel: string;
  saveStatus?: ReactNode;
  editHint?: string;
  /** Opens the dimensioned drawing of these pieces. */
  onOpenDrawing: (indices: number[]) => void;
}

const NO_PANELS: PanelDraft[] = [];
const NO_ITEMS: CatalogItemLite[] = [];

export interface Viewer3DProps {
  members: MemberDraft[];
  /** Plates on the frame, drawn see-through so the bars under them show. */
  panels?: PanelDraft[];
  profiles: ProfileLite[];
  /** The price list: the hardware on the bars is drawn and named from it. */
  catalog?: CatalogItemLite[];
  /** Cut-list position of each member, for the highlight shared with the cut list. */
  memberPos: number[];
  highlight?: number | null;
  onHighlight?: (pos: number | null) => void;
  selected: number[];
  onSelect: (indices: number[]) => void;
  /** Key for remembering the view (camera, colours, hidden parts) while the tab is closed: the project id. */
  scene: string;
  edit?: Edit3D;
  /** The assembly opened to work on its single pieces, shared with the drawing. */
  openAssembly?: string | null;
  onOpenAssembly?: (name: string | null) => void;
}

const COLORS = { steel: "#9aa6b2", edge: "#1b232b", selected: "#ff8a3d", highlight: "#7cc4ff", hole: "#0a0d10", holeLit: "#7cc4ff", erase: "#ff5d5d" };

/** Distinct colours for "by assembly" and "by profile", readable on the dark background. */
const PALETTE = ["#5fb3f9", "#ffb86b", "#7ddc7d", "#f78fb3", "#c9a0ff", "#ffe066", "#4fd8c8", "#ff8f70", "#a3b8ff", "#d4e157", "#e0a96d", "#9ee6ff"];

type ColorMode = "steel" | "profile" | "assembly";

/** The tools that live inside the canvas and aim at points of the model (see ModelTools). */
const MODEL_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  "draw",
  "rect",
  "plate",
  "move",
  "turn",
  "pull",
  "guide",
  "hole",
  "align",
  "measure",
  "angle",
] satisfies ModelTool[]);

const EMPTY: ReadonlySet<number> = new Set();

/** A side of a bar, and the spot on it that was clicked. */
interface PickedFace {
  face: Face;
  at: Vec3;
}

interface Piece {
  index: number;
  matrix: Matrix4;
  geometry: BufferGeometry;
  edges: BufferGeometry;
  pos: number;
  /** The outermost assembly the piece is in, or "" when it stands alone. */
  unit: string;
  /** Where the piece moves in the exploded view, at full spread. */
  spread: Vector3;
  /** One bore per wall a hole passes through, with the hole's index in the piece's `holes`. */
  holes: { hole: number; matrix: Matrix4 }[];
  /** The solids of its hardware, with the fitting's index in the piece's `fittings`. */
  fittings: { fit: number; shape: SolidShape; finish: Finish; matrix: Matrix4 }[];
}

/**
 * 3D view of the bars, built from the same data as the 2D views: each bar is its real profile
 * section extruded between its two ends. Selection and the cut-list highlight are shared with the
 * drawing and the tables. Pieces and assemblies can be hidden, the model coloured by assembly or profile, pulled
 * apart (exploded) and measured.
 */
export default function Viewer3D({
  members,
  panels = NO_PANELS,
  profiles,
  catalog = NO_ITEMS,
  memberPos,
  highlight,
  onHighlight,
  selected: chosenPieces,
  onSelect,
  scene,
  edit,
  openAssembly = null,
  onOpenAssembly,
}: Viewer3DProps) {
  // What the user had set up the last time this project's 3D view was open.
  const [recalled] = useState(() => recall3D(scene));
  // An undo may take away a piece that is still selected.
  const selected = useMemo(
    () => (chosenPieces.every((i) => i < members.length) ? chosenPieces : chosenPieces.filter((i) => i < members.length)),
    [chosenPieces, members],
  );
  const byCode = useMemo(() => new Map(profiles.map((p) => [p.code, p])), [profiles]);
  const itemByCode = useMemo(() => new Map(catalog.map((c) => [c.code, c])), [catalog]);

  // One unit-length geometry per profile, stretched per bar by its matrix.
  const shapes = useMemo(() => {
    const out = new Map<string, { geometry: BufferGeometry; edges: BufferGeometry }>();
    for (const m of members) {
      const p = byCode.get(m.profileCode);
      if (!p || out.has(p.code)) continue;
      const geometry = profileGeometry(p);
      out.set(p.code, { geometry, edges: new EdgesGeometry(geometry, 25) });
    }
    return out;
  }, [members, byCode]);
  useEffect(
    () => () => {
      for (const s of shapes.values()) {
        s.geometry.dispose();
        s.edges.dispose();
      }
    },
    [shapes],
  );

  // Mitered bars get their own geometry with the end faces tilted; square-cut bars share their profile's.
  const cuts = useMemo(() => resolveCuts(members, byCode), [members, byCode]);
  const mitered = useMemo(() => {
    const out = new Map<number, { geometry: BufferGeometry; edges: BufferGeometry }>();
    members.forEach((m, index) => {
      const shape = shapes.get(m.profileCode);
      if (!shape || !isSlanted(cuts[index])) return;
      const geometry = cutGeometry(shape.geometry, m.a, m.b, cuts[index], m);
      out.set(index, { geometry, edges: new EdgesGeometry(geometry, 25) });
    });
    return out;
  }, [members, shapes, cuts]);
  useEffect(
    () => () => {
      for (const s of mitered.values()) {
        s.geometry.dispose();
        s.edges.dispose();
      }
    },
    [mitered],
  );

  const plates = useMemo(
    () =>
      panels.map((p) => {
        const geometry = panelGeometry(p);
        const c = panelCorners(p);
        const mid = c.reduce((s, q) => s.add(new Vector3(...q)), new Vector3()).divideScalar(c.length);
        return { p, geometry, edges: new EdgesGeometry(geometry, 25), kind: panelMaterial(p.material).kind, corners: c, mid };
      }),
    [panels],
  );
  useEffect(
    () => () => {
      for (const s of plates) {
        s.geometry.dispose();
        s.edges.dispose();
      }
    },
    [plates],
  );

  const pad = useMemo(() => Math.max(0, ...members.map((m) => byCode.get(m.profileCode)?.widthMm ?? 0)) / 2, [members, byCode]);
  const bounds = useMemo(() => modelBounds([...members.flatMap((m) => [m.a, m.b]), ...plates.flatMap((p) => p.corners)], pad), [members, plates, pad]);

  const pieces = useMemo(() => {
    const mid = (m: MemberDraft) => new Vector3((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2);
    const [min, max] = bounds;
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    // A piece standing alone moves on its own, as if it were an assembly of one.
    const unitKey = (m: MemberDraft, index: number) => (m.assembly ? levels(m.assembly)[0] : `#${index}`);
    const unitCenters = new Map<string, { sum: Vector3; n: number }>();
    members.forEach((m, index) => {
      const key = unitKey(m, index);
      const g = unitCenters.get(key) ?? { sum: new Vector3(), n: 0 };
      g.sum.add(mid(m));
      g.n++;
      unitCenters.set(key, g);
    });
    const out: Piece[] = [];
    members.forEach((m, index) => {
      const shape = mitered.get(index) ?? shapes.get(m.profileCode);
      const matrix = memberMatrix(m.a, m.b, m);
      if (!shape || !matrix) return;
      // Assemblies move away from the model's centre, and pieces away from their assembly's centre.
      const g = unitCenters.get(unitKey(m, index))!;
      const gc = g.sum.clone().divideScalar(g.n);
      const spread = gc.clone().sub(center).multiplyScalar(0.5).add(mid(m).sub(gc).multiplyScalar(0.3));
      const p = byCode.get(m.profileCode);
      const holes = p ? holeMatrices(m, p) : [];
      const fittings = fittingMatrices(m, p, (code) => itemByCode.get(code));
      out.push({ index, matrix, ...shape, pos: memberPos[index], unit: m.assembly ? levels(m.assembly)[0] : "", spread, holes, fittings });
    });
    return out;
  }, [members, shapes, mitered, memberPos, bounds, byCode, itemByCode]);
  const bore = useMemo(() => holeGeometry(), []);
  useEffect(() => () => bore.dispose(), [bore]);
  const solids = useMemo(() => fittingGeometries(), []);
  useEffect(() => () => Object.values(solids).forEach((g) => g.dispose()), [solids]);

  /** The outermost assemblies, in drawing order, for colouring by assembly. */
  const units = useMemo(() => [...new Set(members.flatMap((m) => (m.assembly ? [levels(m.assembly)[0]] : [])))], [members]);
  const profileOrder = useMemo(() => [...new Set(members.map((m) => m.profileCode))], [members]);

  const [preset, setPreset] = useState<Preset>(() => (recalled?.preset as Preset) ?? "iso");
  // A request to move the camera: a preset fitted to the whole model, or the selection fitted
  // from where the camera looks now. Key 0 is the first placement, unless a camera is remembered.
  const [fit, setFit] = useState<{ key: number; preset: Preset | null; bounds: [Vec3, Vec3] | null; dir?: Vec3 }>(() => ({
    key: 0,
    preset: (recalled?.preset as Preset) ?? "iso",
    bounds: null,
  }));
  const fitPreset = (p: Preset) => setFit((f) => ({ key: f.key + 1, preset: p, bounds: null }));
  const selSet = useMemo(() => new Set(selected), [selected]);
  /** The open assembly: its pieces are picked one by one, the others are faded and can't be picked. */
  const open = openAssembly && onOpenAssembly && members.some((m) => within(m.assembly, openAssembly)) ? openAssembly : null;
  const whole = (indices: number[]) => expandPick(members, indices, open);
  const isLocked = (i: number) => open !== null && !within(members[i]?.assembly, open);
  const everything = () => (open ? assemblyIndices(members, open) : members.map((_, i) => i));
  const [hover, setHover] = useState<number | null>(null);
  /** The hole under the pointer, as "piece:hole". */
  const [hoverHole, setHoverHole] = useState<string | null>(null);
  /** A hole or fitting being dragged along its bar (see `startSlide`), and what is shown by the pointer meanwhile. */
  const sliding = useRef<{ index: number; thing: SlideThing; base: MemberDraft[]; key: string; at: SlideAt; moved: boolean; typed: string } | null>(null);
  const [slideView, setSlideView] = useState<{ x: number; y: number; text: string; typed: string } | null>(null);
  /** The fitting under the pointer, as "piece:fitting". */
  const [hoverFit, setHoverFit] = useState<string | null>(null);
  // Single hidden pieces, by index in the list of pieces they were hidden in (`of`).
  const [hiddenPieces, setHiddenPieces] = useState<{ of: MemberDraft[]; set: ReadonlySet<number> }>(() => ({
    of: members,
    set: recalled?.pieceCount === members.length ? new Set(recalled.hiddenPieces) : EMPTY,
  }));
  if (hiddenPieces.of !== members) {
    // The drawing changed: the hidden pieces are found again, so hiding outlives the edits.
    const at = new Map(hiddenPieces.set.size ? members.map((m, i) => [m, i]) : []);
    const same = hiddenPieces.of.length === members.length;
    setHiddenPieces({
      of: members,
      set: hiddenPieces.set.size ? new Set([...hiddenPieces.set].flatMap((i) => at.get(hiddenPieces.of[i]) ?? (same ? i : []))) : EMPTY,
    });
  }
  const hiddenSet = hiddenPieces.of === members ? hiddenPieces.set : EMPTY;
  const visible = useMemo(() => pieces.filter((p) => !hiddenSet.has(p.index)), [pieces, hiddenSet]);
  const visibleBars = useMemo(() => visible.map((p) => p.index), [visible]);
  const hidePieces = (indices: Iterable<number>) => setHiddenPieces({ of: members, set: new Set([...hiddenSet, ...indices]) });
  const showPieces = (indices?: Iterable<number>) => {
    const back = new Set(indices ?? hiddenSet);
    setHiddenPieces({ of: members, set: new Set([...hiddenSet].filter((i) => !back.has(i))) });
  };
  // Plates hidden one by one, kept the same way as the pieces.
  const [hiddenOwn, setHiddenOwn] = useState<{ of: PanelDraft[]; set: ReadonlySet<number> }>(() => ({
    of: panels,
    set: recalled?.plateCount === panels.length ? new Set(recalled.hiddenPlates ?? []) : EMPTY,
  }));
  if (hiddenOwn.of !== panels) {
    const at = new Map(hiddenOwn.set.size ? panels.map((p, k) => [p, k]) : []);
    const same = hiddenOwn.of.length === panels.length;
    setHiddenOwn({
      of: panels,
      set: hiddenOwn.set.size ? new Set([...hiddenOwn.set].flatMap((k) => at.get(hiddenOwn.of[k]) ?? (same ? k : []))) : EMPTY,
    });
  }
  const hiddenOwnSet = hiddenOwn.of === panels ? hiddenOwn.set : EMPTY;
  const hidePlates = (ks: Iterable<number>) => {
    const next = new Set([...hiddenOwnSet, ...ks]);
    setHiddenOwn({ of: panels, set: next });
    if (selPlate !== null && next.has(selPlate)) setSelPlate(null);
  };
  const showPlates = (ks?: Iterable<number>) => {
    const back = new Set(ks ?? hiddenOwnSet);
    setHiddenOwn({ of: panels, set: new Set([...hiddenOwnSet].filter((k) => !back.has(k))) });
  };
  /** Everything hidden shown again: pieces and plates. */
  const showEverything = () => {
    showPieces();
    showPlates();
  };
  const hiddenCount = hiddenSet.size + hiddenOwnSet.size;
  /** The list over the right edge: all the pieces by assembly. */
  const [groupsOpen, setGroupsOpen] = useState(recalled?.groupsOpen ?? false);
  const [colorMode, setColorMode] = useState<ColorMode>(() => (recalled?.colorMode === "group" ? "assembly" : (recalled?.colorMode as ColorMode)) ?? "steel");
  const [explode, setExplode] = useState(recalled?.explode ?? 0);
  const [guides, setGuides] = useState<Guide[]>(recalled?.guides ?? []);
  const [menu, setMenu] = useState<{ x: number; y: number; index: number | null; hole?: number; fitting?: number; plate?: number; face?: PickedFace } | null>(
    null,
  );
  /** The side of the selected bar picked with a double click. */
  const [pickedFace, setPickedFace] = useState<PickedFace | null>(null);
  /** The plate clicked (with no piece under the pointer), and the one under the pointer. */
  const [selPlate, setSelPlate] = useState<number | null>(null);
  const [hoverPlate, setHoverPlate] = useState<number | null>(null);
  const { extraPlates, toggleExtra, clearExtra } = useExtraPlates(selSet, panels);
  /** Assemblies selected whole: their plates light up too. */
  const wholeSel = wholeAssemblies(members, selected);
  /** Where the camera is, to turn the arrow keys into the axes on screen. */
  const camRef = useRef<{ position: Vec3; target: Vec3 } | null>(null);
  /** Holes or hardware asked for from a menu: opened in a window. */
  const [holesFor, setHolesFor] = useState<HolesAsk | null>(null);
  const [fitFor, setFitFor] = useState<FittingsAsk | null>(null);
  const [savePartFor, setSavePartFor] = useState<number[] | null>(null);
  const [partsOpen, setPartsOpen] = useState(false);
  const rightDown = useRef<{ x: number; y: number; index: number | null; hole?: number; fitting?: number; plate?: number; face?: PickedFace } | null>(null);

  useEffect(() => {
    remember3D(scene, {
      preset,
      colorMode,
      hiddenPieces: [...hiddenSet],
      pieceCount: members.length,
      hiddenPlates: [...hiddenOwnSet],
      plateCount: panels.length,
      explode,
      groupsOpen,
      guides,
    });
  }, [scene, preset, colorMode, hiddenSet, members.length, hiddenOwnSet, panels.length, explode, groupsOpen, guides]);
  const rememberCamera = useCallback(
    (camera: { position: Vec3; target: Vec3; up: Vec3 }) => {
      camRef.current = camera;
      remember3D(scene, { camera });
    },
    [scene],
  );
  // What the camera keeps in frame: the model as it is drawn, pulled apart or not.
  const viewBounds = useMemo(() => {
    if (!explode) return bounds;
    return modelBounds(
      pieces.flatMap((p) => {
        const m = members[p.index];
        const d = p.spread.clone().multiplyScalar(explode);
        const at = (q: Vec3): Vec3 => [q[0] + d.x, q[1] + d.y, q[2] + d.z];
        return [at(m.a), at(m.b)];
      }),
      pad,
    );
  }, [bounds, explode, pieces, members, pad]);
  const [chosen, setTool] = useState<Tool>("select");
  // The tools that change the drawing go with edit mode, and end with it.
  const tool: Tool = EDIT_TOOLS.has(chosen) && !edit?.editing ? "select" : chosen;
  const modelling = MODEL_TOOLS.has(tool) ? (tool as ModelTool) : null;
  const tools = useRef<ModelToolsHandle>(null);
  const [toolStatus] = useState(createToolStatus);
  const [options, setAllOptions] = useState<ToolOptions>(() => ({
    profileCode: members[members.length - 1]?.profileCode ?? profiles.find((p) => p.code === "KV-40x40x1.8")?.code ?? profiles[0]?.code ?? "",
    turned: false,
    material: PANEL_MATERIALS[0].code,
    facing: null,
    copy: false,
    whole: false,
    holeD: 10,
    depth: "bar",
  }));
  /** The side the align tool starts from, when it was taken with one picked. */
  const [alignFrom, setAlignFrom] = useState<AlignStart>(null);
  const setOptions = (next: Partial<ToolOptions>) => setAllOptions((o) => ({ ...o, ...next }));
  const down = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** The camera and its controls, for what is done from outside the canvas. */
  const rig = useRef<Rig | null>(null);
  /** The selection rectangle being dragged, from where its button went down. */
  const [marquee, setMarquee] = useState<{ x: number; y: number; additive: boolean } | null>(null);
  const assemblies = useAssemblies({
    members,
    panels,
    byCode,
    selected,
    open,
    onOpen: (path) => onOpenAssembly?.(path),
    onSelect,
    onSelectPlate: setSelPlate,
    editing: !!edit?.editing,
    extraPlates,
    clearExtra,
    onChange: (next, nextPanels) => edit?.applyDrawing(next, nextPanels),
    onDone: () => box.current?.focus({ preventScroll: true }),
  });

  const actions = useEditActions({
    members,
    panels,
    byCode,
    profiles,
    open,
    selected,
    onSelect,
    onSelectPlate: setSelPlate,
    apply: (next) => edit?.apply(next),
    applyDrawing: (next, nextPanels, key, onDone) => edit?.applyDrawing(next, nextPanels, key, onDone),
    onDone: () => box.current?.focus({ preventScroll: true }),
  });

  // The side belongs to the one bar selected: with anything else chosen it is forgotten.
  const face = pickedFace && selected.length === 1 && selected[0] === pickedFace.face.index && members[selected[0]] ? pickedFace : null;
  const outlineOf = (f: Face): Vec3[] | null => {
    const n = faceNormal(members[f.index], f);
    const solid = snapScene(members, [], byCode, cuts, [f.index], []).bars[0];
    const spread = pieces.find((p) => p.index === f.index)?.spread;
    if (!n || !solid || !spread) return null;
    return sideOutline(solid, n).map((q): Vec3 => [q[0] + spread.x * explode, q[1] + spread.y * explode, q[2] + spread.z * explode]);
  };
  const faceOutline = face && outlineOf(face.face);
  /** Holes that go on through what lies behind a bar change plates too. */
  const beyond = { panels, apply: (next: MemberDraft[], nextPanels: PanelDraft[]) => edit?.applyDrawing(next, nextPanels) };

  const colorOf = (p: Piece) => {
    if (colorMode === "assembly") return p.unit ? PALETTE[units.indexOf(p.unit) % PALETTE.length] : COLORS.steel;
    if (colorMode === "profile") return PALETTE[profileOrder.indexOf(members[p.index].profileCode) % PALETTE.length];
    return COLORS.steel;
  };

  /** While choosing, the pointer goes through the faded pieces outside the open assembly, to what is behind them. */
  const seeThrough = (index: number) => !modelling && isLocked(index);
  /** Drawing a bar or moving pieces, what the pointer passes over does not light up. */
  const aiming = () =>
    tool === "draw" || tool === "rect" || tool === "plate" || tool === "guide" || tool === "measure" || tool === "angle" || !!tools.current?.busy();

  /** What a click with the eraser would take: shown before it is gone, an assembly in full. */
  const doomed = (() => {
    const owner = hoverPlate !== null && panels[hoverPlate] ? plateOwner(members, panels[hoverPlate], open) : null;
    const pieces = tool !== "erase" ? [] : owner ? assemblyIndices(members, owner) : hover !== null && members[hover] ? whole([hover]) : [];
    const left = pieces.length ? new Set(withoutPieces(members, panels, pieces).panels) : null;
    const gone = left ? panels.flatMap((p, k) => (left.has(p) ? [] : [k])) : tool === "erase" && hoverPlate !== null ? [hoverPlate] : [];
    return { pieces: new Set(pieces), plates: new Set(gone) };
  })();

  /** A click with the eraser: the piece goes, or its whole assembly. */
  const erase = (index: number) => removePieces(whole([index]));

  /**
   * A click with the profile tool gives the piece the chosen profile: the selection it is in, with
   * Ctrl all of its profile in its assembly, with Shift all of its profile. Alt takes the profile from it.
   */
  function paint(index: number, e: MouseEvent) {
    const m = members[index];
    if (e.altKey) {
      setOptions({ profileCode: m.profileCode });
      return;
    }
    const alike = (i: number) => members[i].profileCode === m.profileCode && !isLocked(i);
    const which = new Set(
      e.shiftKey
        ? members.map((_, i) => i).filter(alike)
        : e.ctrlKey || e.metaKey
          ? members.map((_, i) => i).filter((i) => alike(i) && (m.assembly ? members[i].assembly === m.assembly : i === index))
          : selSet.has(index)
            ? selected
            : [index],
    );
    if ([...which].every((i) => members[i].profileCode === options.profileCode)) return;
    edit?.apply(members.map((x, i) => (which.has(i) ? { ...x, profileCode: options.profileCode } : x)));
  }

  function pick(e: ThreeEvent<MouseEvent>, index: number) {
    if (seeThrough(index)) return;
    e.stopPropagation();
    // A drag that orbits the model ends in a click too; only a real click selects.
    if (e.delta > 4 || modelling) return;
    if (tool === "erase") return erase(index);
    if (tool === "paint") return paint(index, e.nativeEvent);
    const additive = e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || e.nativeEvent.shiftKey;
    setSelPlate(null);
    const all = whole([index]);
    // With a side of this bar picked, a click on another one picks that one.
    setPickedFace(!additive && face?.face.index === index && tool === "select" ? faceUnder(e, index) : null);
    if (!additive) onSelect(all);
    else onSelect(selSet.has(index) ? selected.filter((i) => !all.includes(i)) : [...selected, ...all.filter((i) => !selSet.has(i))]);
  }

  /**
   * A click on plate `k`: a plate of an assembly picks the whole assembly; with Ctrl, it joins the
   * selection, or a loose plate is added to the selected pieces to join them with it (Ctrl+J).
   */
  function clickPlate(k: number, additive: boolean) {
    const owner = plateOwner(members, panels[k], open);
    if (tool === "erase") {
      if (owner) removePieces(assemblyIndices(members, owner));
      else removePlate(k);
      return;
    }
    if (owner) {
      const all = assemblyIndices(members, owner);
      setSelPlate(null);
      if (!additive) onSelect(all);
      else onSelect(all.every((i) => selSet.has(i)) ? selected.filter((i) => !all.includes(i)) : [...selected, ...all.filter((i) => !selSet.has(i))]);
      return;
    }
    if (additive && selected.length) {
      if (edit?.editing) toggleExtra(k);
      return;
    }
    onSelect([]);
    setSelPlate(k);
  }

  /** The side of bar `index` under the pointer. */
  function faceUnder(e: ThreeEvent<MouseEvent>, index: number): PickedFace | null {
    const n = e.face?.normal.clone().transformDirection(e.object.matrixWorld);
    const p = pieces.find((x) => x.index === index);
    const found = n && faceToward(members[index], index, [n.x, n.y, n.z]);
    if (!found || !p) return null;
    const at = e.point.clone().addScaledVector(p.spread, -explode);
    return { face: found, at: [at.x, at.y, at.z] };
  }

  /** A double click goes one level deeper: an assembly opens, and a bar on its own gives the side under the pointer. */
  function enterFrom(e: ThreeEvent<MouseEvent>, index: number) {
    // A faded piece opens its own assembly only when no piece of the open one is behind it.
    if (seeThrough(index) && e.intersections.some((i) => i.object.userData.piece !== undefined && !isLocked(i.object.userData.piece))) return;
    e.stopPropagation();
    if (tool !== "select" || seeThrough(index)) {
      if (tool === "select" && onOpenAssembly) assemblies.enterAt(index);
      return;
    }
    if (onOpenAssembly && assemblies.enterAt(index)) return;
    setPickedFace(faceUnder(e, index));
  }

  /** Bounds of the given pieces as drawn now (pulled apart or not), for "Približi izabrano". */
  function boundsOf(indices: number[]): [Vec3, Vec3] | null {
    const ps = pieces.filter((p) => indices.includes(p.index));
    if (!ps.length) return null;
    const pad1 = Math.max(0, ...ps.map((p) => byCode.get(members[p.index].profileCode)?.widthMm ?? 0)) / 2;
    return modelBounds(
      ps.flatMap((p) => {
        const m = members[p.index];
        const d = p.spread.clone().multiplyScalar(explode);
        return [m.a, m.b].map((q): Vec3 => [q[0] + d.x, q[1] + d.y, q[2] + d.z]);
      }),
      pad1,
    );
  }

  /**
   * What can be done with one side of a bar. On a bar in a closed assembly it first goes into that
   * assembly, as a double click would: the change is to that one bar.
   */
  function faceActions({ face: f, at }: PickedFace): MenuItem[] {
    const m = members[f.index];
    const p = byCode.get(m.profileCode);
    if (!p) return [];
    const take = () => {
      if (unitOf(m.assembly, open)) onOpenAssembly?.(m.assembly ?? null);
      setSelPlate(null);
      onSelect([f.index]);
      setPickedFace({ face: f, at });
    };
    const places = f.end ? barEndPlaces(m).filter((x) => x.key === f.end) : platesOnFace(m, p, f, at);
    // On a side of one of several chosen pieces, holes and hardware go on that side of all of them.
    const all = selected.length > 1 && selSet.has(f.index) ? selected : [f.index];
    const takeAll = () => {
      if (all.length === 1) return take();
      setSelPlate(null);
      setPickedFace({ face: f, at });
    };
    const many = all.length > 1 ? ` (${all.length})` : "";
    return [
      ...(edit
        ? ([
            ...(f.end
              ? []
              : [
                  {
                    label: tr("Rupe na ovoj strani…{0}", many),
                    title:
                      all.length > 1
                        ? tr("Iste rupe na ovoj strani svih izabranih delova")
                        : tr("Jedna ili više rupa odavde, na meru; po želji i kroz deo ispod"),
                    onClick: () => (takeAll(), setHolesFor({ indices: all, side: sideWord(m, f) })),
                  },
                  { label: tr("Buši klikom"), shortcut: "H", title: tr("Rupa ide baš tamo gde klikneš"), onClick: () => void chooseTool("hole") },
                ]),
            {
              label: `${f.end ? tr("Okov na ovaj kraj…") : tr("Okov na ovu stranu…")}${many}`,
              title: tr("Šarka, reza, točak, kapa…"),
              onClick: () => (takeAll(), setFitFor({ indices: all, side: f.end ? undefined : sideWord(m, f), end: f.end })),
            },
            {
              label: f.end ? tr("Limeni deo na ovaj kraj…") : tr("Limeni deo na ovu stranu…"),
              title: tr("Pločica koja leži na njoj: oblik i rupe po meri"),
              onClick: () => (take(), actions.newPlate(places)),
            },
            {
              label: tr("Poravnaj sa drugom stranom…"),
              shortcut: "A",
              title: tr("Pa klikni stranu uz koju treba da legne, ili sa kojom treba da bude u ravni"),
              onClick: () => void chooseTool("align", f),
            },
          ] satisfies MenuItem[])
        : []),
      { label: tr("Pogledaj pravo na stranu"), title: tr("Kamera staje tačno naspram ove strane"), onClick: () => lookAt(f) },
    ];
  }

  /** The camera square to a side, close to the bar. */
  function lookAt(f: Face) {
    const n = faceNormal(members[f.index], f);
    const b = boundsOf([f.index]);
    if (n && b) setFit((x) => ({ key: x.key + 1, preset: null, bounds: b, dir: n }));
  }

  /** The middle of a side and the way it looks, for the align tool to start from. */
  function alignStart(f: Face): AlignStart {
    const n = faceNormal(members[f.index], f);
    const outline = n && outlineOf(f);
    return outline ? { index: f.index, n, p: [0, 1, 2].map((k) => outline.reduce((s, q) => s + q[k], 0) / outline.length) as Vec3 } : null;
  }

  /** The right-click menu: for the piece under the pointer (and the rest of the selection), or for the view. */
  function menuItems(index: number | null, hole?: number, fitting?: number, plate?: number, side?: PickedFace): MenuItem[] {
    const sel = index === null ? selected : selSet.has(index) ? selected : [index];
    const showAll = { label: tr("Prikaži sve"), disabled: hiddenCount === 0, onClick: showEverything };
    const editing = !!edit?.editing;
    if (index === null && plate !== undefined && panels[plate]) {
      const p = panels[plate];
      return [
        ...(edit
          ? ([
              ...actions.plateMenu(plate),
              ...assemblies.plateMenu(plate),
              "separator",
              { label: tr("Kopiraj"), shortcut: "Ctrl+C", onClick: () => setClipboard([], [p]) },
              { label: tr("Dupliraj"), shortcut: "Ctrl+D", title: tr("Ista ploča pored ove"), onClick: () => duplicatePlate(plate) },
              { label: tr("Iseci"), shortcut: editing ? "Ctrl+X" : undefined, onClick: () => cutPlate(plate) },
              "separator",
              { label: tr("Ukloni ploču"), shortcut: editing ? tr("Del") : undefined, danger: true, onClick: () => removePlate(plate) },
              "separator",
            ] satisfies MenuItem[])
          : []),
        { label: tr("Sakrij ovu ploču"), onClick: () => hidePlates([plate]) },
        showAll,
      ];
    }
    if (index === null) {
      return [
        ...(edit && (getClipboard().length || getClipboardPlates().length)
          ? ([{ label: tr("Nalepi"), shortcut: "Ctrl+V", onClick: pasteCopies }, "separator"] satisfies MenuItem[])
          : []),
        ...(edit ? [{ label: tr("Dodaj šipku po merama…"), title: tr("Početak, dužina i ugao ukucani umesto crtanja"), onClick: actions.addTyped }] : []),
        ...(edit
          ? [{ label: tr("Ubaci moj deo…"), title: tr("Deo koji si sačuvao u Moje delove, po želji u ogledalu"), onClick: () => setPartsOpen(true) }]
          : []),
        { label: tr("Izaberi sve"), shortcut: "Ctrl+A", onClick: () => onSelect(everything()) },
        ...(selected.length ? [{ label: tr("Poništi izbor"), shortcut: tr("Esc"), onClick: () => onSelect([]) }] : []),
        ...(open ? assemblies.menu([]) : []),
        showAll,
        ...(guides.length ? [{ label: tr("Obriši pomoćne linije ({0})", guides.length), onClick: () => setGuides([]) }] : []),
        "separator",
        { label: tr("Uklopi prikaz"), onClick: () => fitPreset(preset) },
        ...(selected.length ? [{ label: tr("Približi izabrano"), onClick: () => zoomTo(selected) }] : []),
        ...(edit && !editing
          ? (["separator", { label: tr("✎ Uredi"), title: edit.editHint, onClick: () => void edit.onStartEdit() }] satisfies MenuItem[])
          : []),
      ];
    }
    const n = sel.length;
    const drilled = hole !== undefined ? members[index].holes?.[hole] : undefined;
    const holeItems: MenuItem[] =
      edit && drilled && hole !== undefined
        ? [
            {
              label: tr("Izmeni rupu Ø{0}…", toUnit(drilled.d)),
              title: tr("Prečnik, mesto, strana sa koje se buši"),
              onClick: () => (onSelect([index]), setHolesFor({ indices: [index], hole })),
            },
            {
              label: tr("Ukloni rupu"),
              danger: true,
              onClick: () =>
                edit.apply(
                  members.map((m, i) => {
                    if (i !== index) return m;
                    const left = (m.holes ?? []).filter((_, k) => k !== hole);
                    const out: MemberDraft = { ...m, holes: left };
                    if (!left.length) delete out.holes;
                    return out;
                  }),
                ),
            },
            "separator",
          ]
        : [];
    const fitted = fitting !== undefined ? members[index].fittings?.[fitting] : undefined;
    const fitName = fitted ? (itemByCode.get(fitted.code)?.name ?? fitted.code) : "";
    const fitItems: MenuItem[] =
      edit && fitted && fitting !== undefined
        ? [
            {
              label: tr("Izmeni okov „{0}“…", fitName.length > 32 ? `${fitName.slice(0, 31)}…` : fitName),
              title: fitName,
              onClick: () => (onSelect([index]), setFitFor({ indices: [index], fitting })),
            },
            {
              label: tr("Skini ovaj okov"),
              danger: true,
              onClick: () =>
                edit.apply(
                  members.map((m, i) => {
                    if (i !== index) return m;
                    const left = (m.fittings ?? []).filter((_, k) => k !== fitting);
                    const out: MemberDraft = { ...m, fittings: left };
                    if (!left.length) delete out.fittings;
                    return out;
                  }),
                ),
            },
            "separator",
          ]
        : [];
    return [
      ...fitItems,
      ...holeItems,
      ...(side
        ? [
            {
              label: `${faceTitle(members[index], side.face)} (${faceSize(members[index], byCode.get(members[index].profileCode)!, side.face)})`,
              title: tr("Ova strana šipke, baš ona na koju si kliknuo"),
              items: faceActions(side),
            } satisfies MenuItem,
          ]
        : []),
      ...(edit
        ? jointMenuItems(members, sel, byCode, (r) => {
            if ("error" in r) void showMessage({ title: tr("Spoj nije moguć"), message: jointError(members, r) });
            else edit.apply(r);
          })
        : []),
      ...assemblies.menu(sel),
      ...(edit ? actions.arrangeMenu(sel) : []),
      {
        label: tr("Prikaz"),
        items: [
          { label: n > 1 ? tr("Sakrij izabrane ({0})", n) : tr("Sakrij ovaj deo"), onClick: () => (hidePieces(sel), onSelect([])) },
          {
            label: n > 1 ? tr("Prikaži samo izabrane ({0})", n) : tr("Prikaži samo ovaj deo"),
            onClick: () => {
              hidePieces(members.flatMap((_, i) => (sel.includes(i) ? [] : [i])));
              hidePlates(panels.map((_, k) => k));
            },
          },
          "separator",
          showAll,
        ],
      },
      ...(edit ? [{ label: tr("Crtež sa merama"), title: tr("Kotirani crtež sklopa ili dela iz krojne liste"), onClick: () => edit.onOpenDrawing(sel) }] : []),
      { label: n > 1 ? tr("Približi izabrane ({0})", n) : tr("Približi ovaj deo"), onClick: () => zoomTo(sel) },
      {
        label: tr("Kopiraj"),
        shortcut: "Ctrl+C",
        title: tr("Sa pločama koje leže na izabranim delovima; nalepi se ovde ili u drugom projektu"),
        onClick: () => copyPieces(sel),
      },
      ...(edit
        ? ([
            { label: tr("Dupliraj"), shortcut: "Ctrl+D", title: tr("Kopija pored, sa pločama na njima"), onClick: () => duplicatePieces(sel) },
            {
              label: tr("Iseci"),
              shortcut: editing ? "Ctrl+X" : undefined,
              title: tr("Sa pločama koje leže na izabranim delovima"),
              onClick: () => cutPieces(sel),
            },
          ] satisfies MenuItem[])
        : []),
      {
        label: n > 1 ? tr("Sačuvaj kao moj deo ({0})…", n) : tr("Sačuvaj kao moj deo…"),
        title: tr("Izabrani delovi postaju tvoj deo, koji ubacuješ u bilo koji projekat (i u ogledalu)"),
        onClick: () => (onSelect(sel), setSavePartFor(sel)),
      },
      ...(edit
        ? ([
            "separator",
            ...actions.barMenu(sel),
            {
              label: n > 1 ? tr("Nasloni na šipku ispod ({0})", n) : tr("Nasloni na šipku ispod"),
              disabled: !canLean(members, sel, byCode),
              title: canLean(members, sel, byCode) ? tr(LEAN_TITLE) : tr(LEAN_NONE),
              onClick: () => leanSelection(members, sel, byCode, edit.apply),
            },
            {
              label: n > 1 ? tr("Rupe… ({0})", n) : tr("Rupe…"),
              title: tr("Bušenje rupa: prečnik, broj, strana sa koje se buši"),
              onClick: () => (onSelect(sel), setHolesFor({ indices: sel })),
            },
            {
              label: n > 1 ? tr("Okov… ({0})", n) : tr("Okov…"),
              title: tr("Šarke, reze, brave, točkovi, nožice, kape: postavljeni na šipku i uračunati u cenu"),
              onClick: () => (onSelect(sel), setFitFor({ indices: sel })),
            },
            {
              label: n > 1 ? tr("Ukloni ({0})", n) : tr("Ukloni"),
              shortcut: editing ? tr("Del") : undefined,
              danger: true,
              onClick: () => removePieces(sel),
            },
          ] satisfies MenuItem[])
        : []),
    ];
  }

  /** Whether the hole or fitting "piece:index" can be dragged along its bar. */
  const slidable = (spot: string, kind: SlideThing["kind"]) => {
    const [index, k] = spot.split(":").map(Number);
    return !!members[index] && !isLocked(index) && canSlide(members[index], { kind, k }, (c) => itemByCode.get(c));
  };

  /** Where along bar `index` the pointer at (x, y) is, mm from end A, and how many mm make SLIDE_PX there; null looking along the bar. */
  function alongBar(index: number, x: number, y: number): { raw: number; reach: number } | null {
    const el = box.current;
    const camera = rig.current?.camera;
    const m = members[index];
    if (!el || !camera || !m) return null;
    const piece = visible.find((p) => p.index === index);
    const off = piece ? piece.spread.clone().multiplyScalar(explode) : new Vector3();
    const a = new Vector3(...m.a).add(off);
    const len = a.distanceTo(new Vector3(...m.b).add(off));
    if (len < 1e-6) return null;
    const u = new Vector3(...m.b).add(off).sub(a).divideScalar(len);
    const r = el.getBoundingClientRect();
    const nx = ((x - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((y - r.top) / r.height) * 2;
    const o = new Vector3(nx, ny, -1).unproject(camera);
    const d = new Vector3(nx, ny, 1).unproject(camera).sub(o).normalize();
    // The point of the bar's line nearest to the pointer's ray.
    const w = a.clone().sub(o);
    const k = u.dot(d);
    const den = 1 - k * k;
    if (den < 1e-4) return null;
    const raw = (k * d.dot(w) - u.dot(w)) / den;
    const px = (p: Vector3) => {
      const v = p.clone().project(camera);
      return [((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height];
    };
    const p0 = a.clone().addScaledVector(u, raw);
    const [p1, p2] = [px(p0), px(p0.clone().addScaledVector(u, 1))];
    const perMm = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    return { raw, reach: SLIDE_PX / Math.max(perMm, 1e-6) };
  }

  /**
   * Starts dragging the hole or fitting under the pointer along its bar (the select tool, in edit mode):
   * it catches on the ends, the middle and the other holes and hardware, and a measure typed meanwhile
   * puts it that far from the nearer end. Every step is one undo step with the others of the drag.
   */
  function startSlide(e: React.PointerEvent, spot: string, kind: SlideThing["kind"]): boolean {
    const [index, k] = spot.split(":").map(Number);
    const thing: SlideThing = { kind, k };
    const m = members[index];
    if (!edit?.editing || !slidable(spot, kind)) return false;
    const apply = edit.apply;
    const base = members;
    const start = slideStart(m, thing);
    sliding.current = { index, thing, base, key: `${DRAG_KEY}slide-${Math.round(e.timeStamp)}`, at: { at: start, label: null }, moved: false, typed: "" };
    rig.current?.turning(false);
    const from = { x: e.clientX, y: e.clientY };
    let frame = 0;
    let last = { x: e.clientX, y: e.clientY };
    const show = () => {
      const s = sliding.current;
      const r = box.current?.getBoundingClientRect();
      if (!s || !r) return;
      setSlideView({ x: last.x - r.left, y: last.y - r.top, text: slideText(base[index], s.at), typed: s.typed });
    };
    const put = (at: SlideAt) => {
      const s = sliding.current;
      if (!s) return;
      s.at = at;
      apply(
        base.map((x, i) => (i === index ? slidTo(x, thing, at.at) : x)),
        s.key,
      );
      show();
    };
    const onMove = (ev: PointerEvent) => {
      const s = sliding.current;
      if (!s) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (!s.moved && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) <= 4) return;
      s.moved = true;
      frame ||= requestAnimationFrame(follow);
    };
    function follow() {
      frame = 0;
      const g = alongBar(index, last.x, last.y);
      if (g) put(slideAt(base[index], thing, g.raw, g.reach));
    }
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey, true);
      sliding.current = null;
      setSlideView(null);
      rig.current?.turning(true);
    };
    function onUp() {
      // Where the pointer was let go counts, even between two frames.
      if (frame) {
        cancelAnimationFrame(frame);
        follow();
      }
      end();
    }
    function onKey(ev: KeyboardEvent) {
      const s = sliding.current;
      if (!s) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") {
        // Back where it was; the drag is still one step, now with nothing changed in it.
        if (s.moved) apply(base, s.key);
        end();
      } else if (ev.key === "Enter") {
        const mm = parseLength(s.typed);
        const t = mm === null ? null : typedSlide(base[index], thing, s.at.at, mm);
        if (t) {
          s.moved = true;
          put({ at: t.at, label: null });
          end();
        }
      } else if (ev.key === "Backspace") {
        s.typed = s.typed.slice(0, -1);
        show();
      } else if (/^[0-9.,/ ]$/.test(ev.key) && (s.typed || ev.key !== " ")) {
        s.typed += ev.key;
        show();
      }
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey, true);
    show();
    return true;
  }

  /** The pieces a selection rectangle takes: those it touches, or only those wholly `inside` it. */
  function frameSelect(r: ScreenBox, inside: boolean, additive: boolean) {
    const el = box.current;
    const camera = rig.current?.camera;
    if (!el || !camera) return;
    const [w, h] = [el.clientWidth, el.clientHeight];
    const v = new Vector3();
    const hit = visible.flatMap((p) => {
      if (isLocked(p.index)) return [];
      const corners = p.geometry.getAttribute("position");
      const pts: [number, number][] = [];
      for (let i = 0; i < corners.count; i++) {
        v.fromBufferAttribute(corners, i).applyMatrix4(p.matrix).addScaledVector(p.spread, explode).project(camera);
        // What is behind the camera comes out mirrored.
        if (v.z < 1) pts.push([((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]);
      }
      return insideBox(pts, r, inside) ? [p.index] : [];
    });
    const all = whole(hit);
    setSelPlate(null);
    onSelect(additive ? [...selected, ...all.filter((i) => !selSet.has(i))] : all);
  }

  function zoomTo(indices: number[]) {
    const b = boundsOf(indices);
    if (b) setFit((f) => ({ key: f.key + 1, preset: null, bounds: b }));
  }

  function removePieces(indices: number[]) {
    if (!edit || !indices.length) return;
    const r = withoutPieces(members, panels, indices);
    // Another piece takes the number of the one that was pointed at.
    setHover(null);
    setHoverPlate(null);
    onHighlight?.(null);
    edit.applyDrawing(r.members, r.panels, undefined, () => onSelect([]));
  }

  function copyPieces(indices: number[]) {
    if (!indices.length) return;
    setClipboard(
      outOf(
        indices.map((i) => members[i]),
        open,
      ),
      outOf(
        platesWith(members, panels, indices).map((k) => panels[k]),
        open,
      ),
    );
  }

  /** Copies the pieces and takes them out; the plates that went to the clipboard leave with them. */
  function cutPieces(indices: number[]) {
    if (!edit || !indices.length) return;
    const drop = new Set(indices);
    const gone = new Set(platesWith(members, panels, indices));
    edit.applyDrawing(
      members.filter((_, i) => !drop.has(i)),
      panels.filter((_, k) => !gone.has(k)),
      undefined,
      () => {
        copyPieces(indices);
        setSelPlate(null);
        onSelect([]);
      },
    );
  }

  function removePlate(k: number, onDone?: () => void) {
    if (!edit || !panels[k]) return;
    setHoverPlate(null);
    edit.applyDrawing(
      members,
      panels.filter((_, j) => j !== k),
      undefined,
      () => {
        setSelPlate(null);
        onDone?.();
      },
    );
  }

  function cutPlate(k: number) {
    if (!edit || !panels[k]) return;
    removePlate(k, () => setClipboard([], [panels[k]]));
  }

  /** A copy of the pieces (and their plates) right beside them, to the right. */
  function duplicatePieces(indices: number[]) {
    if (!edit || !indices.length) return;
    const xs = indices.flatMap((i) => [members[i].a[0], members[i].b[0]]);
    const step = Math.round((Math.max(...xs) - Math.min(...xs) + 100) / 10) * 10;
    const r = addCopies(
      members,
      panels,
      indices.map((i) => members[i]),
      platesWith(members, panels, indices).map((k) => panels[k]),
      [step, 0, 0],
      open,
    );
    edit.applyDrawing(r.members, r.panels, undefined, () => onSelect(r.added));
  }

  /** The copied pieces again, a little further each time (the way the drawing pastes without a point). */
  function pasteCopies() {
    // Copied in another project, or before a change, a linked assembly may not be the one of that number here.
    const { members: items, panels: plates } = adoptLinks({ members, panels }, { members: getClipboard(), panels: getClipboardPlates() }, byCode);
    if (!edit || (!items.length && !plates.length)) return;
    const k = nextPasteNumber() * 100;
    const r = addCopies(members, panels, items, items.length ? plates : plates.map((p) => loosePlate(p)), [k, 0, k], open);
    edit.applyDrawing(r.members, r.panels, undefined, () => {
      countPaste();
      onSelect(r.added);
      // A plate pasted on its own is picked.
      setSelPlate(items.length ? null : r.panels.length - 1);
    });
  }

  /** A plate copied on its own leaves its assembly, unless it goes into the open one. */
  function loosePlate(p: PanelDraft): PanelDraft {
    return putIn(p, open ?? undefined);
  }

  /** A saved part beside the model, picked and with the move tool in hand to put it in its place. */
  function insertPart(pieces: MemberDraft[], plates: PanelDraft[], name: string) {
    if (!edit) return;
    const part = partAsAssembly({ members, panels }, { members: pieces, panels: plates }, name, byCode);
    const [lo, hi] = modelBounds([...pieces.flatMap((m) => [m.a, m.b]), ...plates.flatMap((p) => panelCorners(p))], 0);
    const [mn, mx] = bounds;
    const d: Vec3 = members.length || panels.length ? [mx[0] + 200 - lo[0], mn[1] - lo[1], (mn[2] + mx[2] - lo[2] - hi[2]) / 2] : [0, 0, 0];
    const at = d.map((v) => Math.round(v / 10) * 10) as Vec3;
    const r = addCopies(members, panels, part.members, part.panels, at, open);
    edit.applyDrawing(r.members, r.panels, undefined, () => {
      onSelect(r.added);
      setSelPlate(null);
      setExplode(0);
      setTool("move");
      setFit((f) => ({
        key: f.key + 1,
        preset: null,
        bounds: [
          [0, 1, 2].map((k) => Math.min(members.length ? mn[k] : Infinity, lo[k] + at[k])) as Vec3,
          [0, 1, 2].map((k) => Math.max(members.length ? mx[k] : -Infinity, hi[k] + at[k])) as Vec3,
        ],
      }));
    });
  }

  /** The same plate again beside it, along its longer side. */
  function duplicatePlate(k: number) {
    const p = panels[k];
    if (!edit || !p) return;
    const corners = panelCorners(p);
    const span = [0, 1, 2].map((i) => Math.max(...corners.map((c) => c[i])) - Math.min(...corners.map((c) => c[i])));
    const along = span[0] >= span[2] ? 0 : 2;
    const d: Vec3 = [0, 0, 0];
    d[along] = Math.round((span[along] + 50) / 10) * 10;
    const r = addCopies(members, panels, [], [loosePlate(p)], d, open);
    edit.applyDrawing(r.members, r.panels, undefined, () => {
      onSelect([]);
      setSelPlate(r.panels.length - 1);
    });
  }

  /**
   * Moves the selected pieces (or the selected plate of its own shape) by `d` mm. Plates on moved
   * pieces go along (see followPanels); a run of moves is one undo step.
   */
  function moveSelection(d: Vec3) {
    if (!edit?.editing) return;
    if (selected.length) {
      const set = new Set(selected);
      const at = (p: Vec3): Vec3 => [Math.round((p[0] + d[0]) * 10) / 10, Math.round((p[1] + d[1]) * 10) / 10, Math.round((p[2] + d[2]) * 10) / 10];
      edit.apply(
        members.map((m, i) => (set.has(i) ? { ...m, a: at(m.a), b: at(m.b) } : m)),
        `move3d:${selected.join(",")}`,
      );
    } else if (selPlate !== null && panels[selPlate]?.cut) {
      const k = selPlate;
      edit.applyDrawing(
        members,
        panels.map((p, j) => (j === k ? { ...p, origin: p.origin.map((c, i) => Math.round((c + d[i]) * 10) / 10) as Vec3 } : p)),
        `move3d-plate:${k}`,
      );
    }
  }

  /** The world axis nearest to where an arrow key points on screen: right, away from you, or up. */
  function arrowAxis(key: string): Vec3 | null {
    if (key === "PageUp") return [0, 1, 0];
    if (key === "PageDown") return [0, -1, 0];
    const c = camRef.current;
    const look = c ? [c.target[0] - c.position[0], c.target[2] - c.position[2]] : [-3000, -4000];
    const fwd: [number, number] = Math.abs(look[0]) > Math.abs(look[1]) ? [Math.sign(look[0]), 0] : [0, Math.sign(look[1])];
    // Right of "forward" on the floor, seen from above with y up: (x, z) -> (-z, x).
    const right: [number, number] = [-fwd[1], fwd[0]];
    const v =
      key === "ArrowUp" ? fwd : key === "ArrowDown" ? [-fwd[0], -fwd[1]] : key === "ArrowRight" ? right : key === "ArrowLeft" ? [-right[0], -right[1]] : null;
    return v ? [v[0] || 0, 0, v[1] || 0] : null;
  }

  async function chooseTool(t: Tool, side: Face | null = face?.face ?? null) {
    if (EDIT_TOOLS.has(t) && !edit?.editing && !(await edit?.onStartEdit())) return;
    setAlignFrom(t === "align" && side ? alignStart(side) : null);
    setTool(t);
    setHover(null);
    setOptions({ copy: false, facing: null });
    if (t === "draw" || t === "rect" || t === "plate" || t === "guide" || t === "erase") {
      onSelect([]);
      setSelPlate(null);
    }
    // Distances only mean something on the assembled model.
    if (t !== "select") setExplode(0);
  }

  /** The same from the palette or the keyboard, where a step may be half done. */
  function takeTool(t: Tool) {
    tools.current?.cancel();
    box.current?.focus({ preventScroll: true });
    void chooseTool(t);
  }
  // The keys belong to the tool just taken, from wherever it was taken.
  const keysFor = useRef(tool);
  useEffect(() => {
    if (keysFor.current === tool) return;
    keysFor.current = tool;
    box.current?.focus({ preventScroll: true });
  }, [tool]);

  /** What the move tool takes along with the piece or plate it grabbed. */
  function targetOf(g: Grab): { members: number[]; plate: number | null } | { error: string } {
    if (g.bar !== undefined) {
      if (isLocked(g.bar)) return { error: tr("Ovaj deo nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!)) };
      return { members: selSet.has(g.bar) ? selected : whole([g.bar]), plate: null };
    }
    const k = g.plate!;
    const owner = plateOwner(members, panels[k], open);
    if (owner) return { members: assemblyIndices(members, owner), plate: null };
    if (plateLocked(panels[k], open)) return { error: tr("Ova ploča nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!)) };
    return panels[k].cut ? { members: [], plate: k } : { error: tr("Ploča u ramu se pomera zajedno sa svojim šipkama") };
  }

  /** Why a hole can't be drilled there. */
  function drillLock(spot: DrillSpot): string | null {
    const out = spot.kind === "bar" ? isLocked(spot.index) : plateLocked(panels[spot.index], open);
    return out ? tr("Ovaj deo nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!)) : null;
  }

  /** Why the end or edge pointed at can't be pulled. In an assembly it takes opening it first. */
  function pullLock(spot: PullSpot): string | null {
    if (spot.kind === "bar") {
      if (isLocked(spot.index)) return tr("Ovaj deo nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!));
      const name = unitOf(members[spot.index].assembly, open);
      return name && !options.whole ? tr("Šipka je u sklopu „{0}“. Uđi u njega duplim klikom (alat Izbor), pa je povuci", titleOf(name)) : null;
    }
    const p = panels[spot.index];
    const owner = plateOwner(members, p, open);
    if (owner) return tr("Ploča je u sklopu „{0}“. Uđi u njega duplim klikom (alat Izbor), pa je povuci", titleOf(owner));
    if (plateLocked(p, open)) return tr("Ova ploča nije u sklopu „{0}“. Esc izlazi iz sklopa", titleOf(open!));
    return p.cut ? null : tr("Ploča u ramu sama prati svoje šipke, pa povuci njih");
  }

  const info = selected.length === 1 ? members[selected[0]] : null;
  const infoProfile = info ? byCode.get(info.profileCode) : undefined;
  const [min, max] = bounds;
  const floorY = min[1];
  const span = Math.max(max[0] - min[0], max[2] - min[2], 1000);
  /** The plates not shown: those of assemblies hidden whole. */
  const hiddenPlates = useMemo(() => {
    const gone = new Set(wholeAssemblies(members, [...hiddenSet]));
    return new Set(panels.flatMap((p, k) => (hiddenOwnSet.has(k) || [...gone].some((path) => within(p.assembly, path)) ? [k] : [])));
  }, [members, panels, hiddenSet, hiddenOwnSet]);
  const visiblePlates = useMemo(() => panels.flatMap((_, k) => (hiddenPlates.has(k) ? [] : [k])), [panels, hiddenPlates]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
          {(Object.keys(PRESETS) as Preset[]).map((key) => (
            <button
              key={key}
              className={`px-3 py-1.5 text-xs font-semibold ${preset === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
              onClick={() => {
                setPreset(key);
                fitPreset(key);
              }}
            >
              {PRESETS[key].label}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost px-2.5 py-1.5 text-xs" onClick={() => fitPreset(preset)} title={tr("Vrati ceo model u kadar")}>
          {tr("⤢ Uklopi")}
        </button>
        <button
          className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${groupsOpen ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-300 hover:border-steel-400"}`}
          onClick={() => setGroupsOpen(!groupsOpen)}
          aria-pressed={groupsOpen}
        >
          {tr("☰ Lista delova")}
          {hiddenCount > 0 && <span className="ml-1 text-spark-300">{tr("({0} skriveno)", hiddenCount)}</span>}
        </button>
        {edit && (
          <button
            className="rounded-md border border-steel-600 px-2.5 py-1.5 text-xs font-semibold text-steel-300 hover:border-steel-400"
            onClick={() => setPartsOpen(true)}
            title={tr("Delovi koje si sačuvao, da ih ubaciš u ovaj projekat")}
          >
            {tr("⧉ Moji delovi")}
          </button>
        )}
        <label className="flex items-center gap-1.5 text-xs text-steel-400">
          {tr("Boja")}
          <select className="input w-auto py-1 text-xs" value={colorMode} onChange={(e) => setColorMode(e.target.value as ColorMode)}>
            <option value="steel">{tr("čelik")}</option>
            <option value="assembly">{tr("po sklopu")}</option>
            <option value="profile">{tr("po profilu")}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-steel-400" title={tr("Razmakni delove da se vidi kako se sklapaju")}>
          {tr("Rastavi")}
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(explode * 100)}
            onChange={(e) => {
              setExplode(Number(e.target.value) / 100);
              if (tool !== "select") void chooseTool("select");
            }}
            className="w-28 accent-spark-500"
          />
        </label>
        {hiddenCount > 0 && (
          <button
            className="rounded-md border border-spark-500/50 bg-spark-500/10 px-2.5 py-1.5 text-xs font-semibold text-spark-200 hover:bg-spark-500/20"
            onClick={showEverything}
            title={tr("Vrati delove i ploče sakrivene desnim klikom ili u listi")}
          >
            {tr("Prikaži skrivene delove ({0})", hiddenCount)}
          </button>
        )}
        {edit && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {edit.editing ? (
              <>
                <span className="rounded-full bg-spark-500/15 px-2.5 py-1 text-xs font-semibold text-spark-300">{tr("Režim uređivanja")}</span>
                {edit.saveStatus}
                <div className="flex">
                  <button
                    className="btn btn-ghost px-2.5 py-1.5 text-xs"
                    disabled={!edit.canUndo}
                    onClick={edit.onUndo}
                    title={tr("Poništi (Ctrl+Z)")}
                    aria-label={tr("Poništi")}
                  >
                    ↶
                  </button>
                  <button
                    className="btn btn-ghost px-2.5 py-1.5 text-xs"
                    disabled={!edit.canRedo}
                    onClick={edit.onRedo}
                    title={tr("Vrati (Ctrl+Y)")}
                    aria-label={tr("Vrati")}
                  >
                    ↷
                  </button>
                </div>
                <button className="btn btn-ghost" onClick={edit.onCancel} disabled={edit.saving}>
                  {tr("Otkaži")}
                </button>
                <button className="btn btn-primary" onClick={edit.onSave} disabled={edit.saving}>
                  {edit.saving ? tr("Čuvam…") : edit.saveLabel}
                </button>
              </>
            ) : (
              <button className="btn btn-ghost" onClick={() => void edit.onStartEdit()} title={edit.editHint}>
                {tr("✎ Uredi")}
              </button>
            )}
          </div>
        )}
      </div>

      <div
        ref={box}
        tabIndex={-1}
        className="drawing-area relative overflow-hidden rounded-lg bg-gradient-to-b from-steel-800 to-steel-950 ring-1 ring-sky-200/10 outline-none"
        onPointerDownCapture={(e) => {
          // With the frame tool, or Shift, a drag over the model selects instead of turning it.
          if (
            e.button === 0 &&
            e.pointerType !== "touch" &&
            (tool === "box" || (tool === "select" && e.shiftKey)) &&
            (e.target as HTMLElement).tagName === "CANVAS"
          ) {
            setMarquee({ x: e.clientX, y: e.clientY, additive: e.shiftKey || e.ctrlKey || e.metaKey });
            rig.current?.turning(false);
          }
          // A hole or a fitting pressed on is dragged along its bar instead of turning the model.
          else if (e.button === 0 && e.pointerType !== "touch" && tool === "select" && !e.shiftKey && (hoverFit || hoverHole) && !sliding.current) {
            startSlide(e, (hoverFit ?? hoverHole)!, hoverFit ? "fitting" : "hole");
          }
          // Runs before the pieces' handlers, which fill in the piece under the pointer.
          rightDown.current = e.button === 2 ? { x: e.clientX, y: e.clientY, index: null } : null;
        }}
        onPointerDown={(e) => {
          down.current = { x: e.clientX, y: e.clientY };
          box.current?.focus({ preventScroll: true });
        }}
        onPointerUp={(e) => {
          // A right click opens the menu; a right drag pans the view (on every system, the menu
          // waits for the button to come up).
          const r = rightDown.current;
          rightDown.current = null;
          if (e.button !== 2 || !r || Math.hypot(e.clientX - r.x, e.clientY - r.y) > 4) return;
          // Drawing or moving, a right click gives up the piece begun.
          if (tools.current?.cancel()) return;
          if (r.index !== null && isLocked(r.index)) r.index = null;
          if (r.index !== null && !selSet.has(r.index)) onSelect(whole([r.index]));
          if (r.index !== null) {
            setSelPlate(null);
            if (!sameFace(face?.face ?? null, r.face?.face ?? null)) setPickedFace(null);
          }
          if (r.index === null && r.plate !== undefined) {
            onSelect([]);
            setSelPlate(r.plate);
          }
          setMenu({
            x: e.clientX,
            y: e.clientY,
            index: r.index,
            hole: r.hole,
            fitting: r.fitting,
            plate: r.index === null ? r.plate : undefined,
            face: r.index !== null ? r.face : undefined,
          });
        }}
        onContextMenu={(e) => e.preventDefault()}
        onMouseDown={(e) => {
          // The middle button turns the model; the browser would start its own scrolling.
          if (e.button === 1) e.preventDefault();
        }}
        onKeyDown={(e) => {
          // Keys for the tools count in the view itself and in the measure box, not in a dialog or on a button over it.
          const inView = e.target === e.currentTarget;
          const inMeasure = (e.target as HTMLElement).dataset.measure !== undefined;
          if (modelling && (inView || inMeasure) && tools.current?.key(e)) {
            if (inMeasure) box.current?.focus({ preventScroll: true });
            e.preventDefault();
            return;
          }
          if ((modelling || tool === "erase" || tool === "paint" || tool === "box") && e.key === "Escape") {
            void chooseTool("select");
            return;
          }
          if (e.key === "Escape") {
            if (face) {
              setPickedFace(null);
              return;
            } else if (selected.length) onSelect([]);
            else if (open) assemblies.exit();
            setSelPlate(null);
            return;
          }
          if (inView && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
            // The menu of what is chosen, in the middle of the view.
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({
              x: r.left + r.width / 2,
              y: r.top + r.height / 3,
              index: selected[0] ?? null,
              plate: selected.length ? undefined : (selPlate ?? undefined),
            });
            return;
          }
          const mod = e.ctrlKey || e.metaKey;
          // In a field the keys belong to the text in it: Backspace takes a letter, not the chosen pieces.
          if (isTextField(e.target)) return;
          const typingHere = ["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement).tagName);
          const shortcut = mod || e.altKey || !inView ? undefined : TOOL_KEYS[e.key.toLowerCase()];
          if (shortcut && (edit || !EDIT_TOOLS.has(shortcut))) {
            e.preventDefault();
            takeTool(shortcut);
            return;
          }
          const axis =
            !typingHere &&
            (tool === "select" || tool === "box" || tool === "move") &&
            edit?.editing &&
            (selected.length || (selPlate !== null && panels[selPlate]?.cut))
              ? arrowAxis(e.key)
              : null;
          if (axis) {
            // With pieces chosen, the arrows move them instead of the camera: 10 mm, Shift 1 mm, Ctrl 100 mm.
            e.preventDefault();
            const step = e.shiftKey ? 1 : mod ? 100 : 10;
            moveSelection([axis[0] * step, axis[1] * step, axis[2] * step]);
          } else if (mod && e.key.toLowerCase() === "c" && selected.length) {
            e.preventDefault();
            copyPieces(selected);
          } else if (mod && e.key.toLowerCase() === "c" && selPlate !== null && panels[selPlate]) {
            e.preventDefault();
            setClipboard([], [panels[selPlate]]);
          } else if (edit?.editing && mod && e.key.toLowerCase() === "x" && selected.length) {
            e.preventDefault();
            cutPieces(selected);
          } else if (edit?.editing && mod && e.key.toLowerCase() === "x" && selPlate !== null && panels[selPlate]) {
            e.preventDefault();
            cutPlate(selPlate);
          } else if (edit?.editing && mod && e.key.toLowerCase() === "d" && !selected.length && selPlate !== null && panels[selPlate]) {
            e.preventDefault();
            duplicatePlate(selPlate);
          } else if (edit?.editing && mod && e.key.toLowerCase() === "v") {
            e.preventDefault();
            pasteCopies();
          } else if (edit?.editing && mod && e.key.toLowerCase() === "d" && selected.length) {
            e.preventDefault();
            duplicatePieces(selected);
          } else if (edit?.editing && (e.key === "Delete" || e.key === "Backspace") && !selected.length && selPlate !== null && panels[selPlate]) {
            e.preventDefault();
            removePlate(selPlate);
          } else if (edit?.editing && onOpenAssembly && mod && (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "g")) {
            // Ctrl+J joins the selection into an assembly, Ctrl+Shift+J splits it.
            e.preventDefault();
            if (e.shiftKey) assemblies.split();
            else assemblies.startJoin();
          } else if (mod && e.key.toLowerCase() === "a") {
            e.preventDefault();
            onSelect(everything());
          } else if (edit?.editing && (e.key === "Delete" || e.key === "Backspace") && selected.length) {
            e.preventDefault();
            removePieces(selected);
          } else if (edit?.editing && mod && e.key.toLowerCase() === "z") {
            e.preventDefault();
            if (e.shiftKey) edit.onRedo();
            else edit.onUndo();
          } else if (edit?.editing && mod && e.key.toLowerCase() === "y") {
            e.preventDefault();
            edit.onRedo();
          }
        }}
      >
        <Canvas
          frameloop="demand"
          dpr={[1, 2]}
          camera={{ fov: 35, near: 1, far: 1_000_000, position: [3000, 2500, 4000] }}
          onPointerMissed={(e) => {
            const d = down.current;
            // Clicking empty space clears the selection, but not at the end of an orbit drag.
            if ((tool === "select" || tool === "box") && d && !e.shiftKey && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4) {
              onSelect([]);
              setSelPlate(null);
            }
          }}
          style={{ cursor: tool !== "select" ? "crosshair" : undefined }}
        >
          <hemisphereLight args={["#eef4ff", "#3a3226", 1.1]} />
          <directionalLight position={[1, 2, 1.5]} intensity={1.6} />
          <directionalLight position={[-1.5, 0.5, -1]} intensity={0.5} />
          <gridHelper
            args={[Math.ceil((span * 2) / 1000) * 1000, Math.ceil((span * 2) / 100), "#3d4a57", "#26303a"]}
            position={[(min[0] + max[0]) / 2, floorY - 0.5, (min[2] + max[2]) / 2]}
          />

          {visible.map((p) => {
            const isSel = selSet.has(p.index);
            const faded = isLocked(p.index);
            const lit = !isSel && !faded && (hover === p.index || (highlight != null && highlight === p.pos));
            const base = colorOf(p);
            const color = doomed.pieces.has(p.index) ? COLORS.erase : isSel ? COLORS.selected : lit && colorMode === "steel" ? COLORS.highlight : base;
            return (
              <group key={p.index} userData={{ pieceGroup: p.index }} position={[p.spread.x * explode, p.spread.y * explode, p.spread.z * explode]}>
                <group matrix={p.matrix} matrixAutoUpdate={false}>
                  <mesh
                    geometry={p.geometry}
                    userData={{ piece: p.index }}
                    onClick={(e) => pick(e, p.index)}
                    onDoubleClick={(e) => enterFrom(e, p.index)}
                    onPointerDown={(e) => {
                      if (e.button !== 2 || seeThrough(p.index)) return;
                      // The nearest piece under the pointer is the one the menu is for.
                      e.stopPropagation();
                      if (rightDown.current) Object.assign(rightDown.current, { index: p.index, face: faceUnder(e, p.index) ?? undefined });
                    }}
                    onPointerOver={(e) => {
                      if (seeThrough(p.index)) return;
                      e.stopPropagation();
                      if (aiming()) return;
                      setHover(p.index);
                      onHighlight?.(p.pos);
                    }}
                    onPointerOut={() => {
                      setHover((h) => (h === p.index ? null : h));
                      onHighlight?.(null);
                    }}
                  >
                    <meshStandardMaterial
                      // A new material when fading in or out: three.js builds transparency into the shader.
                      key={faded ? "faded" : "solid"}
                      color={color}
                      metalness={colorMode === "steel" ? 0.55 : 0.2}
                      roughness={0.45}
                      emissive={isSel ? COLORS.selected : lit ? "#ffffff" : "#000000"}
                      emissiveIntensity={isSel ? 0.25 : lit && colorMode !== "steel" ? 0.25 : 0}
                      transparent={faded}
                      opacity={faded ? 0.18 : 1}
                      depthWrite={!faded}
                    />
                  </mesh>
                  <lineSegments geometry={p.edges}>
                    <lineBasicMaterial color={COLORS.edge} />
                  </lineSegments>
                </group>
                {p.holes.map((h, k) => {
                  const key = `${p.index}:${h.hole}`;
                  return (
                    <mesh
                      key={k}
                      geometry={bore}
                      matrix={h.matrix}
                      matrixAutoUpdate={false}
                      onClick={(e) => pick(e, p.index)}
                      onPointerDown={(e) => {
                        if (e.button !== 2 || seeThrough(p.index)) return;
                        // A right click on a hole opens the menu for that hole (and its piece).
                        e.stopPropagation();
                        if (rightDown.current) Object.assign(rightDown.current, { index: p.index, hole: h.hole });
                      }}
                      onPointerOver={(e) => {
                        if (seeThrough(p.index)) return;
                        e.stopPropagation();
                        if (aiming()) return;
                        setHoverHole(key);
                        setHover(p.index);
                      }}
                      onPointerOut={() => setHoverHole((x) => (x === key ? null : x))}
                    >
                      <meshBasicMaterial color={hoverHole === key ? COLORS.holeLit : COLORS.hole} />
                    </mesh>
                  );
                })}
                {p.fittings.map((h, k) => {
                  const key = `${p.index}:${h.fit}`;
                  const lit = hoverFit === key;
                  return (
                    <mesh
                      key={`f${k}`}
                      geometry={solids[h.shape]}
                      matrix={h.matrix}
                      matrixAutoUpdate={false}
                      onClick={(e) => pick(e, p.index)}
                      onPointerDown={(e) => {
                        if (e.button !== 2 || seeThrough(p.index)) return;
                        // A right click on a fitting opens the menu for that fitting (and its piece).
                        e.stopPropagation();
                        if (rightDown.current) Object.assign(rightDown.current, { index: p.index, fitting: h.fit });
                      }}
                      onPointerOver={(e) => {
                        if (seeThrough(p.index)) return;
                        e.stopPropagation();
                        if (aiming()) return;
                        setHoverFit(key);
                        setHover(p.index);
                      }}
                      onPointerOut={() => setHoverFit((x) => (x === key ? null : x))}
                    >
                      <meshStandardMaterial
                        color={lit ? COLORS.holeLit : FINISHES[h.finish].color}
                        metalness={FINISHES[h.finish].metalness}
                        roughness={FINISHES[h.finish].roughness}
                      />
                    </mesh>
                  );
                })}
              </group>
            );
          })}

          {plates.map((pl, k) => {
            if (hiddenPlates.has(k)) return null;
            const [min0, max0] = bounds;
            const still = plateLocked(pl.p, open);
            const plateOn = selPlate === k || extraPlates.includes(k) || wholeSel.some((path) => within(pl.p.assembly, path));
            const plateLit = !still && (plateOn || hoverPlate === k);
            // A piece under the pointer wins over the plate: bars behind a sheet stay easy to pick.
            const overPiece = (e: ThreeEvent<PointerEvent | MouseEvent>) =>
              e.intersections.some((i) => i.object.userData.piece !== undefined && !seeThrough(i.object.userData.piece));
            const centre = new Vector3((min0[0] + max0[0]) / 2, (min0[1] + max0[1]) / 2, (min0[2] + max0[2]) / 2);
            const d = pl.mid
              .clone()
              .sub(centre)
              .multiplyScalar(0.5 * explode);
            return (
              <group key={`plate${k}`} userData={{ plateGroup: k }} position={[d.x, d.y, d.z]}>
                <mesh
                  geometry={pl.geometry}
                  renderOrder={1}
                  // Set either way: react-three-fiber skips `undefined`, and the plate would stay out of reach after leaving the assembly.
                  raycast={still ? () => null : Mesh.prototype.raycast}
                  onClick={(e) => {
                    if (e.delta > 4 || (tool !== "select" && tool !== "box" && tool !== "erase") || overPiece(e)) return;
                    e.stopPropagation();
                    clickPlate(k, e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || e.nativeEvent.shiftKey);
                  }}
                  onDoubleClick={(e) => {
                    if (!onOpenAssembly || tool !== "select" || overPiece(e)) return;
                    if (assemblies.enterAt(null, k)) e.stopPropagation();
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 2 || !rightDown.current || overPiece(e)) return;
                    rightDown.current.plate = k;
                  }}
                  onPointerOver={(e) => {
                    if (!overPiece(e) && !aiming()) setHoverPlate(k);
                  }}
                  onPointerOut={() => setHoverPlate((x) => (x === k ? null : x))}
                >
                  <meshStandardMaterial
                    color={doomed.plates.has(k) ? COLORS.erase : plateLit ? (plateOn ? COLORS.selected : COLORS.highlight) : PANEL_COLORS[pl.kind].fill}
                    metalness={pl.kind === "drvo" ? 0 : 0.25}
                    roughness={0.7}
                    transparent
                    opacity={still ? 0.12 : pl.kind === "polikarbonat" ? 0.3 : 0.6}
                    depthWrite={false}
                  />
                </mesh>
                <lineSegments geometry={pl.edges} raycast={() => null}>
                  <lineBasicMaterial key={still ? "faded" : "solid"} color={PANEL_COLORS[pl.kind].stroke} transparent={still} opacity={still ? 0.18 : 1} />
                </lineSegments>
              </group>
            );
          })}

          {!explode &&
            guides.map((g, i) => (
              <GuideLine
                key={i}
                guide={g}
                onPick={
                  tool === "erase"
                    ? (e) => {
                        if (e.delta > 4) return;
                        e.stopPropagation();
                        setGuides(guides.filter((x) => x !== g));
                      }
                    : undefined
                }
              />
            ))}

          {faceOutline && !modelling && <FaceLight outline={faceOutline} />}

          {modelling && (
            <ModelTools
              // Taken with another side picked, the align tool starts over.
              key={alignFrom ? `${modelling}:${alignFrom.p.join()}` : modelling}
              ref={tools}
              tool={modelling}
              options={options}
              onOptions={setOptions}
              members={members}
              panels={panels}
              byCode={byCode}
              cuts={cuts}
              bars={visibleBars}
              plates={visiblePlates}
              guides={guides}
              onGuides={setGuides}
              open={open}
              selection={{ members: selected, plate: selected.length ? null : selPlate !== null && panels[selPlate] ? selPlate : null }}
              targetOf={targetOf}
              lockOf={pullLock}
              drillLock={drillLock}
              alignFrom={alignFrom}
              onSelect={(t) => {
                setSelPlate(t.plate);
                onSelect(t.members);
              }}
              onEdit={(next, nextPanels, key) => edit?.applyDrawing(next, nextPanels, key)}
              status={toolStatus}
            />
          )}

          <CameraRig fitBounds={viewBounds} fit={fit} initial={recalled?.camera ?? null} onCamera={rememberCamera} keyScope={box} rig={rig} />
        </Canvas>

        {slideView && (
          <div
            className="pointer-events-none absolute z-20 rounded-md bg-steel-950/90 px-2 py-1 text-xs whitespace-nowrap text-steel-100 shadow-lg ring-1 ring-sky-300/40"
            style={{ left: slideView.x + 16, top: slideView.y + 16 }}
          >
            <div className="font-mono">{slideView.text}</div>
            <div className="text-[11px] text-steel-400">
              {slideView.typed ? (
                <>
                  <span className="font-mono text-spark-300">{tr("{0} mm", slideView.typed)}</span> {tr("od bližeg kraja · Enter")}
                </>
              ) : (
                tr("kucaj meru od bližeg kraja · Esc vraća")
              )}
            </div>
          </div>
        )}

        {marquee && (
          <Marquee
            from={marquee}
            within={box}
            onDone={(r, inside) => {
              setMarquee(null);
              rig.current?.turning(true);
              if (r) frameSelect(r, inside, marquee.additive);
            }}
          />
        )}

        <ToolPalette tool={tool} canEdit={!!edit} onTool={takeTool} />
        <OptionsBar
          tool={tool}
          options={options}
          profiles={profiles}
          guides={guides.length}
          onOptions={(next) => {
            setOptions(next);
            box.current?.focus({ preventScroll: true });
          }}
          onClearGuides={() => {
            setGuides([]);
            box.current?.focus({ preventScroll: true });
          }}
        />
        {modelling && <MeasureBox store={toolStatus} onEnter={() => tools.current?.enter()} />}

        {groupsOpen && (
          <div className="absolute top-2 right-2 z-20 max-md:top-[3.75rem] flex max-h-[calc(100%-7rem)] md:max-h-[calc(100%-3.5rem)] w-64 flex-col rounded-md bg-steel-950/90 text-xs ring-1 ring-steel-700">
            <div className="flex items-center justify-between border-b border-steel-800 px-2.5 py-1.5">
              <span className="font-semibold text-steel-100">{tr("Delovi i sklopovi")}</span>
              <span className="flex gap-2">
                <button className="text-sky-300 hover:underline" title={tr("Prikaži sve skriveno")} onClick={showEverything}>
                  {tr("prikaži sve")}
                </button>
                <button className="text-steel-400 hover:text-steel-200" onClick={() => setGroupsOpen(false)} aria-label={tr("Zatvori")}>
                  ✕
                </button>
              </span>
            </div>
            <StructureTree
              members={members}
              panels={panels}
              byCode={byCode}
              selected={selSet}
              selPlate={selected.length ? null : selPlate}
              open={open}
              hidden={hiddenSet}
              hiddenPlates={hiddenOwnSet}
              onAssembly={assemblies.choose}
              onEnter={(path) => assemblies.enter(path)}
              onPiece={(i, additive) => {
                const parent = members[i].assembly ?? null;
                setSelPlate(null);
                if (additive && parent === open) onSelect(selSet.has(i) ? selected.filter((j) => j !== i) : [...selected, i]);
                else {
                  onOpenAssembly?.(parent);
                  onSelect([i]);
                }
              }}
              onPlate={(k) => {
                const parent = panels[k].assembly;
                onOpenAssembly?.(parent && members.some((m) => within(m.assembly, parent)) ? parent : null);
                onSelect([]);
                setSelPlate(k);
              }}
              onShow={(indices, show) => (show ? showPieces(indices) : hidePieces(indices))}
              onShowPlates={(ks, show) => (show ? showPlates(ks) : hidePlates(ks))}
              onMenu={(e, at) => setMenu({ x: e.clientX, y: e.clientY, index: null, ...at })}
              onHover={setHover}
            />
          </div>
        )}

        {(colorMode === "profile" || (colorMode === "assembly" && units.length > 0)) && (
          <div
            className={`pointer-events-none absolute left-[6.75rem] max-md:top-[6.75rem] max-md:left-2 max-h-[calc(100%-4rem)] space-y-0.5 overflow-hidden rounded bg-steel-950/80 px-2 py-1.5 text-[11px] text-steel-200 ${hasOptions(tool) ? "top-14" : "top-2"}`}
          >
            {(colorMode === "profile" ? profileOrder.map((code) => byCode.get(code)?.name ?? code) : units.map(titleOf)).map((name, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                {name}
              </div>
            ))}
          </div>
        )}

        {menu && (
          <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.index, menu.hole, menu.fitting, menu.plate, menu.face)} onClose={() => setMenu(null)} />
        )}
        {open && (
          <OpenAssemblyBar
            open={open}
            copies={assemblies.reach}
            onOpen={assemblies.enter}
            onExit={assemblies.exit}
            className={`absolute z-10 max-w-[calc(100%-8rem)] ${groupsOpen ? "right-[17rem] max-md:right-2" : "right-2"} ${hasOptions(tool) ? "top-14 max-md:top-[6.75rem]" : "top-2 max-md:top-[3.75rem]"}`}
          />
        )}
        {edit && assemblies.dialogs}
        {partsOpen && edit && (
          <PartsDialog
            view={VIEWS[0]}
            byCode={byCode}
            onClose={() => {
              setPartsOpen(false);
              box.current?.focus({ preventScroll: true });
            }}
            onInsert={(pieces, plates, name) => {
              setPartsOpen(false);
              insertPart(pieces, plates, name);
              box.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {edit && actions.dialogs}
        {edit && holesFor && (
          <HolesDialog
            members={members}
            indices={holesFor.indices}
            byCode={byCode}
            editHole={holesFor.hole}
            side={holesFor.side}
            beyond={beyond}
            onChange={edit.apply}
            onClose={() => setHolesFor(null)}
          />
        )}
        {edit && fitFor && (
          <FittingsDialog
            members={members}
            indices={fitFor.indices}
            catalog={catalog}
            profiles={byCode}
            editFitting={fitFor.fitting}
            side={fitFor.side}
            end={fitFor.end}
            onChange={edit.apply}
            onClose={() => setFitFor(null)}
          />
        )}
        {edit?.editing && (selected.length > 0 || (selPlate !== null && !!panels[selPlate]?.cut)) && tool === "select" && <MovePad onMove={moveSelection} />}
        {savePartFor && (
          <SavePartDialog
            pieces={savePartFor.filter((i) => i < members.length).map((i) => members[i])}
            plates={platesWith(members, panels, savePartFor).map((k) => panels[k])}
            onClose={() => {
              setSavePartFor(null);
              box.current?.focus({ preventScroll: true });
            }}
          />
        )}

        <div
          className={`pointer-events-none absolute left-2 rounded bg-steel-950/80 px-2 py-1 text-[11px] text-steel-300 max-md:right-2 ${modelling ? "bottom-2 max-md:bottom-14 md:max-w-[calc(100%-15rem)]" : "bottom-2"}`}
        >
          {modelling ? (
            <ToolHint store={toolStatus} />
          ) : tool === "erase" ? (
            tr("Klikni šta se briše: deo, ceo sklop, ploča ili pomoćna linija · Ctrl+Z vraća · Esc za kraj")
          ) : tool === "box" ? (
            tr(
              "Prevuci pravougaonik: bira sve što dodirne · Alt: samo ono što je celo unutra · Shift ili Ctrl dodaje na izbor · desnim tasterom pomeraš, točkićem okrećeš · Esc za kraj",
            )
          ) : tool === "paint" ? (
            tr(
              "Klikni deo koji dobija izabrani profil · Ctrl: svi takvi u njegovom sklopu · Shift: svi takvi u projektu · Alt uzima profil sa dela · Esc za kraj",
            )
          ) : tool === "select" &&
            edit?.editing &&
            (hoverFit || hoverHole) &&
            !slideView &&
            slidable((hoverFit ?? hoverHole)!, hoverFit ? "fitting" : "hole") ? (
            tr("Prevuci {0} duž šipke: lepi se za krajeve, sredinu i druge rupe i okove · desni klik za izmenu", hoverFit ? tr("okov") : tr("rupu"))
          ) : face && info && infoProfile ? (
            <>
              <b className="text-emerald-300">{faceTitle(info, face.face)}</b>{" "}
              {tr("· {0} · klik bira drugu stranu ove šipke · desni klik za radnje · Esc: cela šipka", faceSize(info, infoProfile, face.face))}
            </>
          ) : info && infoProfile ? (
            <>
              <b className="text-spark-300">{info.label || tr("Šipka")}</b> {tr("· {0} · {1} mm", infoProfile.name, toUnit(cuts[selected[0]].longMm))}
              {cutSummary(cuts[selected[0]]) && <> · {cutSummary(cuts[selected[0]])}</>}
              {tool === "select" && <> {tr("· dupli klik bira jednu stranu")}</>}
            </>
          ) : selPlate !== null && panels[selPlate] ? (
            <>
              <b className="text-spark-300">{panels[selPlate].label}</b> · {panelMaterial(panels[selPlate].material).label}
              {panels[selPlate].cut ? ` ${tr("· strelice pomeraju ploču")}` : ` ${tr("· ploča u ramu ide sa njegovim šipkama")}`}
            </>
          ) : selected.length > 1 ? (
            tr("Izabrano {0}", selected.length)
          ) : (
            tr(
              "Okreći levim tasterom ili točkićem, pomeraj desnim ili strelicama (PgUp/PgDn gore/dole, Shift brže), zumiraj okretanjem točkića · desni klik za meni · na telefonu sa dva prsta",
            )
          )}
        </div>
      </div>

      {edit && (
        <>
          <AssemblyStrip
            members={members}
            sel={selected}
            plates={extraPlates.length}
            open={open}
            editing={edit.editing}
            copies={assemblies.copies}
            onJoin={() => assemblies.startJoin()}
            onEnter={assemblies.enter}
            onExit={assemblies.exit}
            onRename={assemblies.rename}
            onSplit={() => assemblies.split()}
            onLeave={() => assemblies.takeOut()}
          />
          {face && info && infoProfile && (
            <FaceStrip
              title={faceTitle(info, face.face)}
              size={faceSize(info, infoProfile, face.face)}
              bar={info.label}
              actions={faceActions(face)}
              onClose={() => setPickedFace(null)}
            />
          )}
          {!selected.length && selPlate !== null && panels[selPlate] ? (
            <PanelPanel
              panel={panels[selPlate]}
              editing={edit.editing}
              onChange={(next) =>
                edit.applyDrawing(
                  members,
                  panels.map((q, j) => (j === selPlate ? next : q)),
                  `panel-${selPlate}`,
                )
              }
              onEdit={() => actions.editFill(selPlate)}
              onShape={() => actions.editShape(selPlate)}
              onDelete={() => removePlate(selPlate)}
            />
          ) : (
            <SelectionPanel
              members={members}
              selected={selected}
              profiles={profiles}
              byCode={byCode}
              editing={edit.editing}
              scope={everything()}
              onHoles={() => setHolesFor({ indices: selected, side: face && !face.face.end ? sideWord(members[face.face.index], face.face) : undefined })}
              onFittings={() =>
                setFitFor({ indices: selected, side: face && !face.face.end ? sideWord(members[face.face.index], face.face) : undefined, end: face?.face.end })
              }
              onChange={edit.apply}
              onDelete={() => removePieces(selected)}
              onMenu={(at) => setMenu({ ...at, index: selected[0] })}
              tools={
                edit.editing && selected.length > 0 && <CopyTools onDuplicate={() => duplicatePieces(selected)} onRow={() => actions.startRow(selected)} />
              }
            />
          )}
        </>
      )}
    </div>
  );
}
