"use client";

import { Html, Line, OrbitControls } from "@react-three/drei";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { type ReactNode, type Ref, type RefObject, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { EdgesGeometry, type BufferGeometry, type Camera, type Matrix4, Mesh, MOUSE, TOUCH, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { number } from "@/lib/format";
import { PANEL_COLORS, PANEL_MATERIALS, panelCorners, panelMaterial } from "@/lib/panels";
import type { CatalogItemLite, MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { shareTouchWithPage } from "@/lib/touch";
import { cutSummary, isSlanted, resolveCuts } from "@/lib/joints";
import { cutGeometry, FINISH_LOOK as FINISHES, fittingGeometries, fittingMatrices, holeGeometry, holeMatrices, memberMatrix, modelBounds, panelGeometry, profileGeometry } from "@/lib/viewer3d/profile3d";
import { recall3D, remember3D } from "@/lib/sketch/viewState";
import { ContextMenu, type MenuItem } from "@/components/sketch/ContextMenu";
import { FittingsDialog } from "@/components/sketch/FittingsDialog";
import type { Finish, SolidShape } from "@/lib/fittings";
import { addCopies, platesWith } from "@/lib/parts";
import { assemblyIndices, expandPick, outOf, plateLocked, plateOwner, putIn, titleOf, unitOf, wholeAssemblies, within, withoutPieces } from "@/lib/assembly";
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
import { Marquee } from "@/components/viewer3d/Marquee";
import { useExtraPlates } from "@/components/sketch/useExtraPlates";
import { PanelPanel } from "@/components/sketch/PanelPanel";
import { SelectionPanel } from "@/components/sketch/SelectionPanel";
import { FaceLight } from "@/components/viewer3d/FaceLight";
import { FaceStrip } from "@/components/viewer3d/FaceStrip";
import { AssemblyStrip } from "@/components/viewer3d/AssemblyStrip";
import { useEditActions } from "@/components/viewer3d/useEditActions";
import { insideBox, type ScreenBox } from "@/lib/viewer3d/marquee";
import { countPaste, getClipboard, getClipboardPlates, nextPasteNumber, setClipboard } from "@/lib/sketch/clipboard";
import { HolesDialog } from "@/components/sketch/HolesDialog";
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

type Preset = "iso" | "front" | "top" | "side";

/** Camera direction (from the model towards the camera) and up vector of each preset view. */
const PRESETS: Record<Preset, { label: string; dir: Vec3; up: Vec3 }> = {
  iso: { label: "3D", dir: [0.9, 0.75, 1.25], up: [0, 1, 0] },
  // The 2D views: front looks along -Z, top looks down with -Z up the screen, side looks along +X.
  front: { label: "Spreda", dir: [0, 0, 1], up: [0, 1, 0] },
  top: { label: "Odozgo", dir: [0, 1, 0], up: [0, 0, -1] },
  side: { label: "Sa strane", dir: [-1, 0, 0], up: [0, 1, 0] },
};

const COLORS = { steel: "#9aa6b2", edge: "#1b232b", selected: "#ff8a3d", highlight: "#7cc4ff", measure: "#ffd166", hole: "#0a0d10", holeLit: "#7cc4ff", erase: "#ff5d5d" };

/** Distinct colours for "by group" and "by profile", readable on the dark background. */
const PALETTE = ["#5fb3f9", "#ffb86b", "#7ddc7d", "#f78fb3", "#c9a0ff", "#ffe066", "#4fd8c8", "#ff8f70", "#a3b8ff", "#d4e157", "#e0a96d", "#9ee6ff"];

type ColorMode = "steel" | "profile" | "group";

/** How far a measuring click looks for a corner to snap to, in screen pixels. */
const SNAP_PX = 14;

/** The tools that live inside the canvas and aim at points of the model (see ModelTools). */
const MODEL_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["draw", "rect", "move", "turn", "pull", "guide", "hole", "align"] satisfies ModelTool[]);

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
  group: string;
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
 * drawing and the tables. Groups can be hidden, the model coloured by group or profile, pulled
 * apart (exploded) and measured.
 */
export default function Viewer3D({ members, panels = NO_PANELS, profiles, catalog = NO_ITEMS, memberPos, highlight, onHighlight, selected: chosenPieces, onSelect, scene, edit, openAssembly = null, onOpenAssembly }: Viewer3DProps) {
  // What the user had set up the last time this project's 3D view was open.
  const [recalled] = useState(() => recall3D(scene));
  // An undo may take away a piece that is still selected.
  const selected = useMemo(() => (chosenPieces.every((i) => i < members.length) ? chosenPieces : chosenPieces.filter((i) => i < members.length)), [chosenPieces, members]);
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
  const bounds = useMemo(
    () =>
      modelBounds(
        [...members.flatMap((m) => [m.a, m.b]), ...plates.flatMap((p) => p.corners)],
        pad,
      ),
    [members, plates, pad],
  );

  const pieces = useMemo(() => {
    const mid = (m: MemberDraft) => new Vector3((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2);
    const [min, max] = bounds;
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const groupCenters = new Map<string, { sum: Vector3; n: number }>();
    for (const m of members) {
      const g = groupCenters.get(m.group) ?? { sum: new Vector3(), n: 0 };
      g.sum.add(mid(m));
      g.n++;
      groupCenters.set(m.group, g);
    }
    const out: Piece[] = [];
    members.forEach((m, index) => {
      const shape = mitered.get(index) ?? shapes.get(m.profileCode);
      const matrix = memberMatrix(m.a, m.b, m);
      if (!shape || !matrix) return;
      // Groups move away from the model's centre, and pieces away from their group's centre.
      const g = groupCenters.get(m.group)!;
      const gc = g.sum.clone().divideScalar(g.n);
      const spread = gc.clone().sub(center).multiplyScalar(0.5).add(mid(m).sub(gc).multiplyScalar(0.3));
      const p = byCode.get(m.profileCode);
      const holes = p ? holeMatrices(m, p) : [];
      const fittings = fittingMatrices(m, p, (code) => itemByCode.get(code));
      out.push({ index, matrix, ...shape, pos: memberPos[index], group: m.group, spread, holes, fittings });
    });
    return out;
  }, [members, shapes, mitered, memberPos, bounds, byCode, itemByCode]);
  const bore = useMemo(() => holeGeometry(), []);
  useEffect(() => () => bore.dispose(), [bore]);
  const solids = useMemo(() => fittingGeometries(), []);
  useEffect(() => () => Object.values(solids).forEach((g) => g.dispose()), [solids]);

  const groups = useMemo(() => {
    const out = new Map<string, number>();
    for (const m of members) out.set(m.group, (out.get(m.group) ?? 0) + 1);
    return [...out.entries()];
  }, [members]);
  const profileOrder = useMemo(() => [...new Set(members.map((m) => m.profileCode))], [members]);

  const [preset, setPreset] = useState<Preset>(() => (recalled?.preset as Preset) ?? "iso");
  // A request to move the camera: a preset fitted to the whole model, or the selection fitted
  // from where the camera looks now. Key 0 is the first placement, unless a camera is remembered.
  const [fit, setFit] = useState<{ key: number; preset: Preset | null; bounds: [Vec3, Vec3] | null; dir?: Vec3 }>(() => ({ key: 0, preset: (recalled?.preset as Preset) ?? "iso", bounds: null }));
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
  /** The fitting under the pointer, as "piece:fitting". */
  const [hoverFit, setHoverFit] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(recalled?.hidden ?? []));
  // Single hidden pieces, by index in the list of pieces they were hidden in (`of`).
  const [hiddenPieces, setHiddenPieces] = useState<{ of: MemberDraft[]; set: ReadonlySet<number> }>(() => ({
    of: members,
    set: recalled?.pieceCount === members.length ? new Set(recalled.hiddenPieces) : EMPTY,
  }));
  if (hiddenPieces.of !== members) {
    // The drawing changed: the hidden pieces are found again, so hiding outlives the edits.
    const at = new Map(hiddenPieces.set.size ? members.map((m, i) => [m, i]) : []);
    const same = hiddenPieces.of.length === members.length;
    setHiddenPieces({ of: members, set: hiddenPieces.set.size ? new Set([...hiddenPieces.set].flatMap((i) => at.get(hiddenPieces.of[i]) ?? (same ? i : []))) : EMPTY });
  }
  const hiddenSet = hiddenPieces.of === members ? hiddenPieces.set : EMPTY;
  const visible = useMemo(() => pieces.filter((p) => !hidden.has(p.group) && !hiddenSet.has(p.index)), [pieces, hidden, hiddenSet]);
  const visibleBars = useMemo(() => visible.map((p) => p.index), [visible]);
  const hidePieces = (indices: Iterable<number>) => setHiddenPieces({ of: members, set: new Set([...hiddenSet, ...indices]) });
  const showPieces = (indices?: Iterable<number>) => {
    const back = new Set(indices ?? hiddenSet);
    setHiddenPieces({ of: members, set: new Set([...hiddenSet].filter((i) => !back.has(i))) });
  };
  /** The list over the right edge: all the pieces by assembly, or the groups. */
  const [groupsOpen, setGroupsOpen] = useState(recalled?.groupsOpen ?? false);
  const [listTab, setListTab] = useState<"pieces" | "groups">("pieces");
  const [colorMode, setColorMode] = useState<ColorMode>(() => (recalled?.colorMode as ColorMode) ?? "steel");
  const [explode, setExplode] = useState(recalled?.explode ?? 0);
  const [guides, setGuides] = useState<Guide[]>(recalled?.guides ?? []);
  const [menu, setMenu] = useState<{ x: number; y: number; index: number | null; hole?: number; fitting?: number; plate?: number; face?: PickedFace } | null>(null);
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
  const [fittingsFor, setFittingsFor] = useState<{ indices: number[]; fitting?: number; side?: string; end?: "a" | "b" } | null>(null);
  const [holesFor, setHolesFor] = useState<{ indices: number[]; hole?: number; side?: string } | null>(null);
  const [savePartFor, setSavePartFor] = useState<number[] | null>(null);
  const [partsOpen, setPartsOpen] = useState(false);
  const rightDown = useRef<{ x: number; y: number; index: number | null; hole?: number; fitting?: number; plate?: number; face?: PickedFace } | null>(null);

  useEffect(() => {
    remember3D(scene, { preset, colorMode, hidden: [...hidden], hiddenPieces: [...hiddenSet], pieceCount: members.length, explode, groupsOpen, guides });
  }, [scene, preset, colorMode, hidden, hiddenSet, members.length, explode, groupsOpen, guides]);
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
    rect: "frame",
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
  const [points, setPoints] = useState<Vector3[]>([]);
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
    isLocked,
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
    if (colorMode === "group") return PALETTE[groups.findIndex(([g]) => g === p.group) % PALETTE.length];
    if (colorMode === "profile") return PALETTE[profileOrder.indexOf(members[p.index].profileCode) % PALETTE.length];
    return COLORS.steel;
  };

  /** While choosing, the pointer goes through the faded pieces outside the open assembly, to what is behind them. */
  const seeThrough = (index: number) => !modelling && tool !== "measure" && tool !== "angle" && isLocked(index);
  /** Drawing a bar or moving pieces, what the pointer passes over does not light up. */
  const aiming = () => tool === "draw" || tool === "rect" || tool === "guide" || !!tools.current?.busy();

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
   * Ctrl all of its profile in its group, with Shift all of its profile. Alt takes the profile from it.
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
          ? members.map((_, i) => i).filter((i) => alike(i) && members[i].group === m.group)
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
    if (tool === "measure" || tool === "angle") {
      const p = snapToCorner(e, box.current);
      const full = tool === "measure" ? 2 : 3;
      setPoints((prev) => (prev.length >= full ? [p] : [...prev, p]));
      return;
    }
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
    return [
      ...(edit
        ? ([
            ...(f.end
              ? []
              : [
                  {
                    label: "Rupe na ovoj strani…",
                    title: "Jedna ili više rupa odavde, na meru; po želji i kroz deo ispod",
                    onClick: () => (take(), setHolesFor({ indices: [f.index], side: sideWord(m, f) })),
                  },
                  { label: "Buši klikom", shortcut: "H", title: "Rupa ide baš tamo gde klikneš", onClick: () => void chooseTool("hole") },
                ]),
            {
              label: f.end ? "Okov na ovaj kraj…" : "Okov na ovu stranu…",
              title: "Šarka, reza, točak, kapa…",
              onClick: () => (take(), setFittingsFor({ indices: [f.index], ...(f.end ? { end: f.end } : { side: sideWord(m, f) }) })),
            },
            {
              label: f.end ? "Limeni deo na ovaj kraj…" : "Limeni deo na ovu stranu…",
              title: "Pločica koja leži na njoj: oblik i rupe po meri",
              onClick: () => (take(), actions.newPlate(places, m.group)),
            },
            { label: "Poravnaj sa drugom stranom…", shortcut: "A", title: "Pa klikni stranu uz koju treba da legne, ili sa kojom treba da bude u ravni", onClick: () => void chooseTool("align", f) },
          ] satisfies MenuItem[])
        : []),
      { label: "Pogledaj pravo na stranu", title: "Kamera staje tačno naspram ove strane", onClick: () => lookAt(f) },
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
    const anyHidden = hidden.size > 0 || hiddenSet.size > 0;
    const showAll = { label: "Prikaži sve", disabled: !anyHidden, onClick: () => (setHidden(new Set()), showPieces()) };
    const editing = !!edit?.editing;
    if (index === null && plate !== undefined && panels[plate]) {
      const p = panels[plate];
      return [
        ...(edit
          ? ([
              ...actions.plateMenu(plate),
              ...assemblies.plateMenu(plate),
              "separator",
              { label: "Kopiraj", shortcut: "Ctrl+C", onClick: () => setClipboard([], [p]) },
              { label: "Dupliraj", shortcut: "Ctrl+D", title: "Ista ploča pored ove", onClick: () => duplicatePlate(plate) },
              { label: "Iseci", shortcut: editing ? "Ctrl+X" : undefined, onClick: () => cutPlate(plate) },
              "separator",
              { label: "Ukloni ploču", shortcut: editing ? "Del" : undefined, danger: true, onClick: () => removePlate(plate) },
            ] satisfies MenuItem[])
          : []),
      ];
    }
    if (index === null) {
      return [
        ...(edit && (getClipboard().length || getClipboardPlates().length) ? ([{ label: "Nalepi", shortcut: "Ctrl+V", onClick: pasteCopies }, "separator"] satisfies MenuItem[]) : []),
        ...(edit ? [{ label: "Dodaj šipku po merama…", title: "Početak, dužina i ugao ukucani umesto crtanja", onClick: actions.addTyped }] : []),
        ...(edit ? [{ label: "Ubaci moj deo…", title: "Deo koji si sačuvao u Moje delove, po želji u ogledalu", onClick: () => setPartsOpen(true) }] : []),
        { label: "Izaberi sve", shortcut: "Ctrl+A", onClick: () => onSelect(everything()) },
        ...(selected.length ? [{ label: "Poništi izbor", shortcut: "Esc", onClick: () => onSelect([]) }] : []),
        ...(open ? assemblies.menu([]) : []),
        showAll,
        ...(guides.length ? [{ label: `Obriši pomoćne linije (${guides.length})`, onClick: () => setGuides([]) }] : []),
        "separator",
        { label: "Uklopi prikaz", onClick: () => fitPreset(preset) },
        ...(selected.length ? [{ label: "Približi izabrano", onClick: () => zoomTo(selected) }] : []),
        ...(edit && !editing ? (["separator", { label: "✎ Uredi", title: edit.editHint, onClick: () => void edit.onStartEdit() }] satisfies MenuItem[]) : []),
      ];
    }
    const n = sel.length;
    const group = members[index].group;
    const drilled = hole !== undefined ? members[index].holes?.[hole] : undefined;
    const holeItems: MenuItem[] =
      edit && drilled && hole !== undefined
        ? [
            {
              label: `Izmeni rupu Ø${number(drilled.d)}…`,
              title: "Prečnik, mesto, strana sa koje se buši",
              onClick: () => (onSelect([index]), setHolesFor({ indices: [index], hole })),
            },
            {
              label: "Ukloni rupu",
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
              label: `Izmeni okov „${fitName.length > 32 ? `${fitName.slice(0, 31)}…` : fitName}“…`,
              title: fitName,
              onClick: () => (onSelect([index]), setFittingsFor({ indices: [index], fitting })),
            },
            {
              label: "Skini ovaj okov",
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
    const groupName = group || "Bez grupe";
    return [
      ...fitItems,
      ...holeItems,
      ...(side
        ? [
            {
              label: `${faceTitle(members[index], side.face)} (${faceSize(members[index], byCode.get(members[index].profileCode)!, side.face)})`,
              title: "Ova strana šipke, baš ona na koju si kliknuo",
              items: faceActions(side),
            } satisfies MenuItem,
          ]
        : []),
      ...(edit
        ? jointMenuItems(members, sel, byCode, (r) => {
            if ("error" in r) void showMessage({ title: "Spoj nije moguć", message: jointError(members, r) });
            else edit.apply(r);
          })
        : []),
      ...assemblies.menu(sel),
      ...(edit ? actions.arrangeMenu(sel) : []),
      actions.groupMenu(sel, group, !!edit, duplicatePieces),
      {
        label: "Prikaz",
        items: [
          { label: n > 1 ? `Sakrij izabrane (${n})` : "Sakrij ovaj deo", onClick: () => (hidePieces(sel), onSelect([])) },
          { label: n > 1 ? `Prikaži samo izabrane (${n})` : "Prikaži samo ovaj deo", onClick: () => hidePieces(members.flatMap((_, i) => (sel.includes(i) ? [] : [i]))) },
          "separator",
          { label: `Sakrij grupu „${groupName}“`, onClick: () => (setHidden((h) => new Set([...h, group])), onSelect([])) },
          { label: `Prikaži samo grupu „${groupName}“`, onClick: () => setHidden(new Set(groups.map(([g]) => g).filter((g) => g !== group))) },
          "separator",
          showAll,
        ],
      },
      ...(edit ? [{ label: "Crtež sa merama", title: "Kotirani crtež sklopa ili dela iz krojne liste", onClick: () => edit.onOpenDrawing(sel) }] : []),
      { label: n > 1 ? `Približi izabrane (${n})` : "Približi ovaj deo", onClick: () => zoomTo(sel) },
      { label: "Kopiraj", shortcut: "Ctrl+C", title: "Sa pločama koje leže na izabranim delovima; nalepi se ovde ili u drugom projektu", onClick: () => copyPieces(sel) },
      ...(edit
        ? ([
            { label: "Dupliraj", shortcut: "Ctrl+D", title: "Kopija pored, sa pločama na njima", onClick: () => duplicatePieces(sel) },
            { label: "Iseci", shortcut: editing ? "Ctrl+X" : undefined, title: "Sa pločama koje leže na izabranim delovima", onClick: () => cutPieces(sel) },
          ] satisfies MenuItem[])
        : []),
      {
        label: n > 1 ? `Sačuvaj kao moj deo (${n})…` : "Sačuvaj kao moj deo…",
        title: "Izabrani delovi postaju tvoj deo, koji ubacuješ u bilo koji projekat (i u ogledalu)",
        onClick: () => (onSelect(sel), setSavePartFor(sel)),
      },
      ...(edit
        ? ([
            "separator",
            ...actions.barMenu(sel),
            {
              label: n > 1 ? `Nasloni na šipku ispod (${n})` : "Nasloni na šipku ispod",
              disabled: !canLean(members, sel, byCode),
              title: canLean(members, sel, byCode) ? LEAN_TITLE : LEAN_NONE,
              onClick: () => leanSelection(members, sel, byCode, edit.apply),
            },
            {
              label: n > 1 ? `Rupe… (${n})` : "Rupe…",
              title: "Bušenje rupa: prečnik, broj, strana sa koje se buši",
              onClick: () => (onSelect(sel), setHolesFor({ indices: sel })),
            },
            {
              label: n > 1 ? `Okov… (${n})` : "Okov…",
              title: "Šarke, reze, brave, točkovi, nožice, kape: postavljeni na šipku i uračunati u cenu",
              onClick: () => (onSelect(sel), setFittingsFor({ indices: sel })),
            },
            {
              label: n > 1 ? `Ukloni (${n})` : "Ukloni",
              shortcut: editing ? "Del" : undefined,
              danger: true,
              onClick: () => removePieces(sel),
            },
          ] satisfies MenuItem[])
        : []),
    ];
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
      outOf(indices.map((i) => members[i]), open),
      outOf(platesWith(members, panels, indices).map((k) => panels[k]), open),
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
    const v = key === "ArrowUp" ? fwd : key === "ArrowDown" ? [-fwd[0], -fwd[1]] : key === "ArrowRight" ? right : key === "ArrowLeft" ? [-right[0], -right[1]] : null;
    return v ? [v[0] || 0, 0, v[1] || 0] : null;
  }

  async function chooseTool(t: Tool, side: Face | null = face?.face ?? null) {
    if (EDIT_TOOLS.has(t) && !edit?.editing && !(await edit?.onStartEdit())) return;
    setAlignFrom(t === "align" && side ? alignStart(side) : null);
    setTool(t);
    setPoints([]);
    setHover(null);
    setOptions({ copy: false, facing: null });
    if (t === "draw" || t === "rect" || t === "guide" || t === "erase") {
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
      if (isLocked(g.bar)) return { error: `Ovaj deo nije u sklopu „${titleOf(open!)}“. Esc izlazi iz sklopa` };
      return { members: selSet.has(g.bar) ? selected : whole([g.bar]), plate: null };
    }
    const k = g.plate!;
    const owner = plateOwner(members, panels[k], open);
    if (owner) return { members: assemblyIndices(members, owner), plate: null };
    if (plateLocked(panels[k], open)) return { error: `Ova ploča nije u sklopu „${titleOf(open!)}“. Esc izlazi iz sklopa` };
    return panels[k].cut ? { members: [], plate: k } : { error: "Ploča u ramu se pomera zajedno sa svojim šipkama" };
  }

  /** Why a hole can't be drilled there. */
  function drillLock(spot: DrillSpot): string | null {
    const out = spot.kind === "bar" ? isLocked(spot.index) : plateLocked(panels[spot.index], open);
    return out ? `Ovaj deo nije u sklopu „${titleOf(open!)}“. Esc izlazi iz sklopa` : null;
  }

  /** Why the end or edge pointed at can't be pulled. In an assembly it takes opening it first, as in SketchUp. */
  function pullLock(spot: PullSpot): string | null {
    if (spot.kind === "bar") {
      if (isLocked(spot.index)) return `Ovaj deo nije u sklopu „${titleOf(open!)}“. Esc izlazi iz sklopa`;
      const name = unitOf(members[spot.index].assembly, open);
      return name && !options.whole ? `Šipka je u sklopu „${titleOf(name)}“. Uđi u njega duplim klikom (alat Izbor), pa je povuci` : null;
    }
    const p = panels[spot.index];
    const owner = plateOwner(members, p, open);
    if (owner) return `Ploča je u sklopu „${titleOf(owner)}“. Uđi u njega duplim klikom (alat Izbor), pa je povuci`;
    if (plateLocked(p, open)) return `Ova ploča nije u sklopu „${titleOf(open!)}“. Esc izlazi iz sklopa`;
    return p.cut ? null : "Ploča u ramu sama prati svoje šipke, pa povuci njih";
  }

  const toggleGroup = (g: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  const info = selected.length === 1 ? members[selected[0]] : null;
  const infoProfile = info ? byCode.get(info.profileCode) : undefined;
  const [min, max] = bounds;
  const floorY = min[1];
  const span = Math.max(max[0] - min[0], max[2] - min[2], 1000);
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 500);
  /** The plates not shown: those of hidden groups, and of assemblies hidden whole. */
  const hiddenPlates = useMemo(() => {
    const gone = new Set(wholeAssemblies(members, [...hiddenSet]));
    return new Set(panels.flatMap((p, k) => (hidden.has(p.group) || [...gone].some((path) => within(p.assembly, path)) ? [k] : [])));
  }, [members, panels, hidden, hiddenSet]);
  const visiblePlates = useMemo(() => panels.flatMap((_, k) => (hiddenPlates.has(k) ? [] : [k])), [panels, hiddenPlates]);
  const hiddenCount = groups.filter(([g]) => hidden.has(g)).length;
  const measured = tool === "measure" && points.length === 2 ? points[1].clone().sub(points[0]) : null;
  // The protractor: the vertex first, then a point on each arm; the angle is the true one in space.
  const angled =
    tool === "angle" && points.length === 3 && points[1].distanceTo(points[0]) > 0 && points[2].distanceTo(points[0]) > 0
      ? (points[1].clone().sub(points[0]).angleTo(points[2].clone().sub(points[0])) * 180) / Math.PI
      : null;
  // The label sits inside the angle, on its bisector, so it does not hide the vertex or run off the view.
  const angleLabelAt = (() => {
    if (angled === null) return null;
    const u = points[1].clone().sub(points[0]);
    const w = points[2].clone().sub(points[0]);
    const bis = u.clone().normalize().add(w.clone().normalize());
    const reach = Math.min(size * 0.06, u.length() * 0.6, w.length() * 0.6);
    return bis.lengthSq() < 1e-6 ? points[0] : points[0].clone().add(bis.normalize().multiplyScalar(reach));
  })();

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
        <button className="btn btn-ghost px-2.5 py-1.5 text-xs" onClick={() => fitPreset(preset)} title="Vrati ceo model u kadar">
          ⤢ Uklopi
        </button>
        <button
          className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${groupsOpen ? "border-sky-400/60 bg-sky-500/15 text-sky-200" : "border-steel-600 text-steel-300 hover:border-steel-400"}`}
          onClick={() => setGroupsOpen(!groupsOpen)}
          aria-pressed={groupsOpen}
        >
          ☰ Lista delova{hiddenCount > 0 && <span className="ml-1 text-spark-300">({hiddenCount} skriveno)</span>}
        </button>
        {edit && (
          <button className="rounded-md border border-steel-600 px-2.5 py-1.5 text-xs font-semibold text-steel-300 hover:border-steel-400" onClick={() => setPartsOpen(true)} title="Delovi koje si sačuvao, da ih ubaciš u ovaj projekat">
            ⧉ Moji delovi
          </button>
        )}
        <label className="flex items-center gap-1.5 text-xs text-steel-400">
          Boja
          <select className="input w-auto py-1 text-xs" value={colorMode} onChange={(e) => setColorMode(e.target.value as ColorMode)}>
            <option value="steel">čelik</option>
            <option value="group">po grupi</option>
            <option value="profile">po profilu</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-steel-400" title="Razmakni delove da se vidi kako se sklapaju">
          Rastavi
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
        {hiddenSet.size > 0 && (
          <button
            className="rounded-md border border-spark-500/50 bg-spark-500/10 px-2.5 py-1.5 text-xs font-semibold text-spark-200 hover:bg-spark-500/20"
            onClick={() => showPieces()}
            title="Vrati delove sakrivene desnim klikom"
          >
            Prikaži skrivene delove ({hiddenSet.size})
          </button>
        )}
        {edit && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {edit.editing ? (
              <>
                <span className="rounded-full bg-spark-500/15 px-2.5 py-1 text-xs font-semibold text-spark-300">Režim uređivanja</span>
                {edit.saveStatus}
                <div className="flex">
                  <button className="btn btn-ghost px-2.5 py-1.5 text-xs" disabled={!edit.canUndo} onClick={edit.onUndo} title="Poništi (Ctrl+Z)" aria-label="Poništi">
                    ↶
                  </button>
                  <button className="btn btn-ghost px-2.5 py-1.5 text-xs" disabled={!edit.canRedo} onClick={edit.onRedo} title="Vrati (Ctrl+Y)" aria-label="Vrati">
                    ↷
                  </button>
                </div>
                <button className="btn btn-ghost" onClick={edit.onCancel} disabled={edit.saving}>
                  Otkaži
                </button>
                <button className="btn btn-primary" onClick={edit.onSave} disabled={edit.saving}>
                  {edit.saving ? "Čuvam…" : edit.saveLabel}
                </button>
              </>
            ) : (
              <button className="btn btn-ghost" onClick={() => void edit.onStartEdit()} title={edit.editHint}>
                ✎ Uredi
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
          if (e.button === 0 && e.pointerType !== "touch" && (tool === "box" || (tool === "select" && e.shiftKey)) && (e.target as HTMLElement).tagName === "CANVAS") {
            setMarquee({ x: e.clientX, y: e.clientY, additive: e.shiftKey || e.ctrlKey || e.metaKey });
            rig.current?.turning(false);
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
          if (tool === "angle") {
            // Measuring an angle, a right click gives up the angle begun or clears the one shown.
            setPoints([]);
            return;
          }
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
          setMenu({ x: e.clientX, y: e.clientY, index: r.index, hole: r.hole, fitting: r.fitting, plate: r.index === null ? r.plate : undefined, face: r.index !== null ? r.face : undefined });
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
            if (points.length) setPoints([]);
            else if (face) {
              setPickedFace(null);
              return;
            }
            else if (selected.length) onSelect([]);
            else if (open) assemblies.exit();
            setSelPlate(null);
            return;
          }
          const mod = e.ctrlKey || e.metaKey;
          const typingHere = ["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement).tagName);
          const shortcut = mod || e.altKey || !inView ? undefined : TOOL_KEYS[e.key.toLowerCase()];
          if (shortcut && (edit || !EDIT_TOOLS.has(shortcut))) {
            e.preventDefault();
            takeTool(shortcut);
            return;
          }
          const axis = !typingHere && (tool === "select" || tool === "box" || tool === "move") && edit?.editing && (selected.length || (selPlate !== null && panels[selPlate]?.cut)) ? arrowAxis(e.key) : null;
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
                      <meshStandardMaterial color={lit ? COLORS.holeLit : FINISHES[h.finish].color} metalness={FINISHES[h.finish].metalness} roughness={FINISHES[h.finish].roughness} />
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
              const overPiece = (e: ThreeEvent<PointerEvent | MouseEvent>) => e.intersections.some((i) => i.object.userData.piece !== undefined && !seeThrough(i.object.userData.piece));
              const centre = new Vector3((min0[0] + max0[0]) / 2, (min0[1] + max0[1]) / 2, (min0[2] + max0[2]) / 2);
              const d = pl.mid.clone().sub(centre).multiplyScalar(0.5 * explode);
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

          {points.map((p, i) => (
            <mesh key={i} position={p} renderOrder={10}>
              <sphereGeometry args={[size * 0.006, 12, 8]} />
              <meshBasicMaterial color={COLORS.measure} depthTest={false} />
            </mesh>
          ))}
          {tool === "angle" &&
            points.length > 1 &&
            points.slice(1).map((p, i) => (
              <Line key={i} points={[points[0], p]} color={COLORS.measure} lineWidth={2} depthTest={false} renderOrder={10} />
            ))}
          {angled !== null && angleLabelAt && (
            <Html position={angleLabelAt} center zIndexRange={[20, 0]}>
              <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
                <div className="text-sm font-semibold">{number(Math.round(angled * 10) / 10, 1)}°</div>
                <div className="text-[10px] text-steel-300">dopuna {number(Math.round((180 - angled) * 10) / 10, 1)}°</div>
              </div>
            </Html>
          )}
          {measured && (
            <>
              <Line points={[points[0], points[1]]} color={COLORS.measure} lineWidth={2} depthTest={false} renderOrder={10} />
              <Html position={points[0].clone().add(points[1]).multiplyScalar(0.5)} center zIndexRange={[20, 0]}>
                <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
                  <div className="text-sm font-semibold">{number(Math.round(measured.length()))} mm</div>
                  <div className="text-[10px] text-steel-300">
                    ↔ {number(Math.abs(Math.round(measured.x)))} · ↕ {number(Math.abs(Math.round(measured.y)))} · ⤢ {number(Math.abs(Math.round(measured.z)))}
                  </div>
                </div>
              </Html>
            </>
          )}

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
              <span className="flex gap-2.5" role="tablist">
                {(["pieces", "groups"] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={listTab === t} className={`font-semibold ${listTab === t ? "text-steel-100" : "text-steel-500 hover:text-steel-300"}`} onClick={() => setListTab(t)}>
                    {t === "pieces" ? "Delovi" : "Grupe"}
                  </button>
                ))}
              </span>
              <span className="flex gap-2">
                <button className="text-sky-300 hover:underline" title="Prikaži sve skriveno" onClick={() => (listTab === "groups" ? setHidden(new Set()) : showPieces())}>
                  prikaži sve
                </button>
                <button className="text-steel-400 hover:text-steel-200" onClick={() => setGroupsOpen(false)} aria-label="Zatvori">
                  ✕
                </button>
              </span>
            </div>
            {listTab === "pieces" && (
              <StructureTree
                members={members}
                panels={panels}
                byCode={byCode}
                selected={selSet}
                selPlate={selected.length ? null : selPlate}
                open={open}
                hidden={hiddenSet}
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
                onMenu={(e, at) => setMenu({ x: e.clientX, y: e.clientY, index: null, ...at })}
                onHover={setHover}
              />
            )}
            <ul className={`overflow-y-auto py-1 ${listTab === "groups" ? "" : "hidden"}`}>
              {groups.map(([g, n], i) => (
                <li key={g} className="group/row flex items-center gap-2 px-2.5 py-1 hover:bg-steel-800/70">
                  <input type="checkbox" checked={!hidden.has(g)} onChange={() => toggleGroup(g)} className="accent-spark-500" id={`g3d-${i}`} />
                  {colorMode === "group" && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />}
                  <label htmlFor={`g3d-${i}`} className={`min-w-0 flex-1 truncate ${hidden.has(g) ? "text-steel-500" : "text-steel-200"}`} title={g}>
                    {g || "Bez grupe"} <span className="text-steel-500">{n}</span>
                  </label>
                  <button
                    className="text-[11px] text-steel-500 opacity-0 group-hover/row:opacity-100 hover:text-spark-300 max-md:opacity-100"
                    title="Prikaži samo ovu grupu"
                    onClick={() => setHidden(new Set(groups.map(([x]) => x).filter((x) => x !== g)))}
                  >
                    samo
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {colorMode === "profile" && (
          <div className={`pointer-events-none absolute left-[6.75rem] max-md:top-[6.75rem] max-md:left-2 space-y-0.5 rounded bg-steel-950/80 px-2 py-1.5 text-[11px] text-steel-200 ${hasOptions(tool) ? "top-14" : "top-2"}`}>
            {profileOrder.map((code, i) => (
              <div key={code} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                {byCode.get(code)?.name ?? code}
              </div>
            ))}
          </div>
        )}

        {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.index, menu.hole, menu.fitting, menu.plate, menu.face)} onClose={() => setMenu(null)} />}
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
        {edit?.editing && (selected.length > 0 || (selPlate !== null && !!panels[selPlate]?.cut)) && tool === "select" && (
          <MovePad onMove={moveSelection} />
        )}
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
        {fittingsFor && edit && (
          <FittingsDialog
            members={members}
            indices={fittingsFor.indices}
            editFitting={fittingsFor.fitting}
            side={fittingsFor.side}
            end={fittingsFor.end}
            catalog={catalog}
            onChange={edit.apply}
            onClose={() => {
              setFittingsFor(null);
              box.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {holesFor && edit && (
          <HolesDialog
            members={members}
            indices={holesFor.indices}
            editHole={holesFor.hole}
            side={holesFor.side}
            beyond={beyond}
            byCode={byCode}
            onChange={edit.apply}
            onClose={() => {
              setHolesFor(null);
              box.current?.focus({ preventScroll: true });
            }}
          />
        )}

        <div className={`pointer-events-none absolute left-2 rounded bg-steel-950/80 px-2 py-1 text-[11px] text-steel-300 max-md:right-2 ${modelling ? "bottom-2 max-md:bottom-14 md:max-w-[calc(100%-15rem)]" : "bottom-2"}`}>
          {modelling ? (
            <ToolHint store={toolStatus} />
          ) : tool === "erase" ? (
            `Klikni šta se briše: deo, ceo sklop, ploča ili pomoćna linija · Ctrl+Z vraća · Esc za kraj`
          ) : tool === "box" ? (
            "Prevuci pravougaonik: bira sve što dodirne · Alt: samo ono što je celo unutra · Shift ili Ctrl dodaje na izbor · desnim tasterom pomeraš, točkićem okrećeš · Esc za kraj"
          ) : tool === "paint" ? (
            "Klikni deo koji dobija izabrani profil · Ctrl: svi takvi u njegovoj grupi · Shift: svi takvi u projektu · Alt uzima profil sa dela · Esc za kraj"
          ) : tool === "angle" ? (
            points.length === 0 ? (
              "Klikni teme ugla (gde se šipke sastaju) – lepi se za uglove delova"
            ) : points.length === 1 ? (
              "Klikni tačku na prvom kraku · Esc ili desni klik poništava"
            ) : points.length === 2 ? (
              "Klikni tačku na drugom kraku · Esc ili desni klik poništava"
            ) : (
              "Pravi ugao u prostoru · novi klik počinje novo merenje · Esc ili desni klik briše"
            )
          ) : tool === "measure" ? (
            points.length === 0 ? (
              "Klikni prvu tačku – lepi se za uglove delova"
            ) : points.length === 1 ? (
              "Klikni drugu tačku · Esc poništava"
            ) : (
              "Novi klik počinje novo merenje · Esc briše"
            )
          ) : face && info && infoProfile ? (
            <>
              <b className="text-emerald-300">{faceTitle(info, face.face)}</b> · {faceSize(info, infoProfile, face.face)} · klik bira drugu stranu ove šipke · desni klik za radnje · Esc: cela šipka
            </>
          ) : info && infoProfile ? (
            <>
              <b className="text-spark-300">{info.label || info.group}</b> · {infoProfile.name} · {number(Math.round(cuts[selected[0]].longMm))} mm
              {cutSummary(cuts[selected[0]]) && <> · {cutSummary(cuts[selected[0]])}</>}
              {tool === "select" && <> · dupli klik bira jednu stranu</>}
            </>
          ) : selPlate !== null && panels[selPlate] ? (
            <>
              <b className="text-spark-300">{panels[selPlate].label}</b> · {panelMaterial(panels[selPlate].material).label}
              {panels[selPlate].cut ? " · strelice pomeraju ploču" : " · ploča u ramu ide sa njegovim šipkama"}
            </>
          ) : selected.length > 1 ? (
            `Izabrano ${selected.length}`
          ) : (
            "Okreći levim tasterom ili točkićem, pomeraj desnim ili strelicama (PgUp/PgDn gore/dole, Shift brže), zumiraj okretanjem točkića · desni klik za meni · na telefonu sa dva prsta"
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
            <FaceStrip title={faceTitle(info, face.face)} size={faceSize(info, infoProfile, face.face)} bar={info.label} actions={faceActions(face)} onClose={() => setPickedFace(null)} />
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
              catalog={catalog}
              editing={edit.editing}
              scope={everything()}
              beyond={beyond}
              side={face && !face.face.end ? sideWord(members[face.face.index], face.face) : undefined}
              onChange={edit.apply}
              onDelete={() => removePieces(selected)}
              onNewGroup={() => actions.newGroup(selected)}
              onMenu={(at) => setMenu({ ...at, index: selected[0] })}
            />
          )}
        </>
      )}
    </div>
  );
}

/** Buttons that move the selection along the model's axes, for the mouse (the arrow keys do the same). */
function MovePad({ onMove }: { onMove: (d: Vec3) => void }) {
  const [step, setStep] = useState(10);
  const btn = "rounded bg-steel-800 px-2 py-1 font-semibold text-steel-100 hover:bg-steel-700";
  const go = (axis: 0 | 1 | 2, sign: number) => {
    const d: Vec3 = [0, 0, 0];
    d[axis] = sign * step;
    onMove(d);
  };
  return (
    <div className="absolute right-2 bottom-2 rounded-md bg-steel-950/90 p-2 text-[11px] text-steel-300 ring-1 ring-steel-700">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-semibold text-steel-200">Pomeri izabrano</span>
        <select className="rounded bg-steel-800 px-1 py-0.5 text-steel-100" value={step} onChange={(e) => setStep(Number(e.target.value))} aria-label="Korak">
          {[1, 10, 50, 100].map((s) => (
            <option key={s} value={s}>
              {s} mm
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-[auto_auto_auto] items-center gap-1">
        <span>levo/desno</span>
        <button className={btn} onClick={() => go(0, -1)} title="Levo (−X)">
          ←
        </button>
        <button className={btn} onClick={() => go(0, 1)} title="Desno (+X)">
          →
        </button>
        <span>dole/gore</span>
        <button className={btn} onClick={() => go(1, -1)} title="Dole (−Y)">
          ↓
        </button>
        <button className={btn} onClick={() => go(1, 1)} title="Gore (+Y)">
          ↑
        </button>
        <span>nazad/napred</span>
        <button className={btn} onClick={() => go(2, -1)} title="Nazad (−Z)">
          ⤓
        </button>
        <button className={btn} onClick={() => go(2, 1)} title="Napred (+Z)">
          ⤒
        </button>
      </div>
      <div className="mt-1.5 text-steel-500">Strelice: po ekranu · PgUp/PgDn gore/dole</div>
    </div>
  );
}

/**
 * The clicked point, moved to the nearest corner of the clicked piece when one is within a few
 * pixels on screen, so a measurement can start and end exactly at an edge.
 */
function snapToCorner(e: ThreeEvent<MouseEvent>, el: HTMLElement | null): Vector3 {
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

/**
 * Orbit controls plus camera placement. The camera moves only when asked (`fit`): a preset looks at
 * the whole model (as drawn, pulled apart or not) from the preset's direction; a fit without a
 * preset brings the given bounds into view from the current direction. On mount a remembered
 * camera (`initial`) is put back instead. Every change is reported through `onCamera`.
 */
interface Rig {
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

function CameraRig({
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
      const right = fwd.clone().cross(new Vector3(0, 1, 0)).normalize();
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
      // The wheel zooms to what is under the pointer, as in SketchUp.
      zoomToCursor
      onEnd={report}
      mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN }}
      // One finger is left to the page; -1 matches no touch action.
      touches={{ ONE: -1 as TOUCH, TWO: TOUCH.DOLLY_ROTATE }}
    />
  );
}
