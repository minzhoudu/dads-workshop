"use client";

import { key, localName, tr, tx } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import { localPieces } from "@/lib/i18n/project";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { CurrencyContext } from "@/components/CurrencyContext";
import { deleteProject, saveProject, type SavePayload } from "@/app/actions";
import { BusyLabel, BusyOverlay } from "@/components/ui/Spinner";
import { DrawingTab } from "@/components/blueprint/DrawingTab";
import { PrintDialog, type PrintKind } from "@/components/print/PrintDialog";
import { askConfirm, showMessage } from "@/components/ui/dialogs";
import { moveViewState, recallTab, rememberTab } from "@/lib/sketch/viewState";
import { buildPositions, planStock } from "@/lib/cutlist";
import { tidyBars } from "@/lib/holes";
import { plural, statusLabels } from "@/lib/format";
import { CUSTOM, getGenerator, runGenerator, withDefaults } from "@/lib/generators";
import { generatedItems } from "@/lib/materialize";
import { computePrice, costSections, type PricingInput } from "@/lib/pricing";
import { IDLE, saverOf, type SaveState } from "@/lib/projectSaver";
import { reach } from "@/lib/reach";
import { fittingItems } from "@/lib/fittings";
import { assemblyRows, withoutPieces } from "@/lib/assembly";
import { WHOLE, scopeOf, type DrawingScope } from "@/lib/sketch/drawingScope";
import { syncLinked } from "@/lib/linked";
import { followPanels, panelItems } from "@/lib/panels";
import type { CatalogItemLite, ItemDraft, MemberDraft, PanelDraft, Params, ProfileLite, SettingsLite, SteelPricing, LaborMode } from "@/lib/types";
import { DRAG_KEY, useHistory } from "@/lib/useHistory";
import { MAX_FITTINGS, MAX_HOLES, MAX_NAME, MAX_NOTES, MAX_PANELS, MAX_PIECES, MAX_PLATE_HOLES } from "@/lib/limits";
import { CutList } from "./CutList";
import { ItemsEditor } from "./ItemsEditor";
import { MembersEditor } from "./MembersEditor";
import { ParamsForm } from "./ParamsForm";
import { PricePanel } from "./PricePanel";

// three.js is large; it loads only when the 3D tab is first opened, and only in the browser.
const Viewer3D = dynamic(() => import("@/components/viewer3d/Viewer3D"), {
  ssr: false,
  loading: () => <div className="drawing-area animate-pulse rounded-lg bg-steel-850" />,
});

const SketchEditor = dynamic(() => import("@/components/sketch/SketchEditor").then((m) => m.SketchEditor), {
  ssr: false,
  loading: () => <div className="drawing-area animate-pulse rounded-lg bg-steel-850" />,
});

/** The ways to see the project over its tables. */
const SKETCH_TABS = [
  ["3d", "3D"],
  ["2d", "2D"],
  ["drawing", key("Crtež sa merama")],
] as const;
type SketchTab = (typeof SKETCH_TABS)[number][0];

export interface WorkspaceProject {
  id: number;
  name: string;
  description: string;
  category: string;
  status: string;
  customerName: string;
  generator: string;
  params: Params;
  laborHours: number;
  laborRate: number | null;
  overheadPct: number | null;
  markupPct: number | null;
  extraFee: number;
  steelPricing: SteelPricing;
  laborMode: LaborMode;
  laborFixed: number | null;
  notes: string;
  /** The mark of the save this was loaded with (see lib/projectSaver). */
  saveId: string | null;
  members: MemberDraft[];
  panels: PanelDraft[];
  items: ItemDraft[];
}

/** The hand-built drawing: bars and the plates on them, kept together so one undo step covers both. */
interface Drawing {
  members: MemberDraft[];
  panels: PanelDraft[];
}

const NO_PANELS: PanelDraft[] = [];

type EditableStatus = SavePayload["status"];

/** Why a drawing has more on one piece or plate than can be saved, or null. */
function overLimit({ members, panels }: Drawing): string | null {
  const name = (x: { label: string }) => (x.label ? ` ${tr("(„{0}“)", x.label)}` : "");
  const bar = members.find((m) => (m.holes?.length ?? 0) > MAX_HOLES || (m.fittings?.length ?? 0) > MAX_FITTINGS);
  if (bar) return tr("Na jednoj šipci{0} može biti najviše {1} rupa i {2} komada okova.", name(bar), MAX_HOLES, MAX_FITTINGS);
  const plate = panels.find((p) => (p.cut?.holes.length ?? 0) > MAX_PLATE_HOLES);
  if (plate) return tr("U jednoj ploči{0} može biti najviše {1} rupa.", name(plate), MAX_PLATE_HOLES);
  return panels.length > MAX_PANELS ? tr("Projekat može imati najviše {0} ploča.", MAX_PANELS) : null;
}

/** The project as it was left here unsaved (the connection was down), in place of the older one from the server. */
function withUnsaved(project: WorkspaceProject, p: SavePayload | null): WorkspaceProject {
  if (!p) return project;
  const { name, customerName, status, notes, generator, params, members, panels, laborHours, laborRate, overheadPct, markupPct, extraFee, steelPricing } = p;
  // Saves kept from before the fixed work price have neither field.
  const laborMode = p.laborMode ?? project.laborMode;
  const laborFixed = p.laborFixed === undefined ? project.laborFixed : p.laborFixed;
  const items = p.manualItems.map((i) => ({ ...i, generated: false }));
  return {
    ...project,
    name,
    customerName,
    status,
    notes,
    generator,
    params,
    members,
    panels,
    items,
    laborHours,
    laborRate,
    overheadPct,
    markupPct,
    extraFee,
    steelPricing,
    laborMode,
    laborFixed,
  };
}

/** State before "Uredi", restored by "Otkaži". */
interface EditSnapshot {
  generator: string;
  drawing: Drawing;
  manualItems: ItemDraft[];
  dirty: boolean;
}

export function ProjectWorkspace({
  project: loaded,
  profiles,
  catalog,
  settings,
  demo,
}: {
  project: WorkspaceProject;
  profiles: ProfileLite[];
  catalog: CatalogItemLite[];
  settings: SettingsLite;
  /** On the start page: where changes are kept, by project, instead of being saved. */
  demo?: Map<number, SavePayload>;
}) {
  usePrefs();
  const router = useRouter();
  const saver = saverOf(loaded.id);
  const [project] = useState(() => withUnsaved(loaded, demo ? (demo.get(loaded.id) ?? null) : saver.pending));
  const isTemplate = project.status === "template";
  const [generator, setGenerator] = useState(project.generator);
  const gen = getGenerator(generator);
  const [params, setParams] = useState<Params>(() => (gen ? withDefaults(gen, project.params) : {}));
  const history = useHistory<Drawing>({ members: project.members, panels: project.panels });
  const customMembers = history.value.members;
  const customPanels = history.value.panels;
  const [editing, setEditing] = useState<EditSnapshot | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  /** The assembly opened (in 3D or 2D) to work on its single pieces ("Uđi u sklop"). */
  const [openAssembly, setOpenAssembly] = useState<string | null>(null);
  const [sketchTab, setSketchTab] = useState<SketchTab>(() => {
    const last = recallTab(String(project.id));
    return SKETCH_TABS.find(([key]) => key === last)?.[0] ?? "3d";
  });
  /** What the dimensioned drawing shows: everything, one assembly, or one piece of the cut list. */
  const [drawingScope, setDrawingScope] = useState<DrawingScope>(WHOLE);
  useEffect(() => rememberTab(String(project.id), sketchTab), [project.id, sketchTab]);
  /** Cut list, parts table and hardware share one tabbed area under the drawing, so none of them needs long scrolling. */
  const [detailTab, setDetailTab] = useState<"cut" | "members" | "items">("cut");
  const detailsRef = useRef<HTMLDivElement>(null);
  /** Where the tables were on screen when the user clicked or pressed a key in them, and until when to hold them there. */
  const detailsPin = useRef<{ top: number; until: number } | null>(null);
  const [manualItems, setManualItems] = useState<ItemDraft[]>(project.items.filter((i) => !i.generated));
  const [name, setName] = useState(project.name);
  const [customerName, setCustomerName] = useState(project.customerName);
  const [status, setStatus] = useState<EditableStatus>(isTemplate ? "draft" : (project.status as EditableStatus));
  const [notes, setNotes] = useState(project.notes);
  const [laborHours, setLaborHours] = useState(project.laborHours);
  const [laborRate, setLaborRate] = useState<number | null>(project.laborRate);
  const [overheadPct, setOverheadPct] = useState<number | null>(project.overheadPct);
  const [markupPct, setMarkupPct] = useState<number | null>(project.markupPct);
  const [extraFee, setExtraFee] = useState(project.extraFee);
  const [steelPricing, setSteelPricing] = useState<SteelPricing>(project.steelPricing);
  const [laborMode, setLaborMode] = useState<LaborMode>(project.laborMode);
  const [laborFixed, setLaborFixed] = useState<number | null>(project.laborFixed);
  const [highlight, setHighlight] = useState<number | null>(null);
  /** Which printed sheet the print dialog is preparing, or null when it is closed. */
  const [printing, setPrinting] = useState<PrintKind | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Something the program did by itself that the user should know of. */
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  // Deleting ends on the list of projects; until it gets there the page is covered.
  const [deleting, startDeleting] = useTransition();
  // Own projects save themselves; templates keep the explicit "Sačuvaj kao moj projekat".
  const autosave = !isTemplate && !demo;
  const autoState = useSyncExternalStore(saver.subscribe, saver.snapshot, () => IDLE);

  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
      setSaved(false);
    };

  const generated = useMemo(() => {
    if (generator === CUSTOM) return { members: customMembers, items: [] as ItemDraft[], laborHours: null, notes: [], error: null };
    try {
      const out = runGenerator(generator, params, profiles);
      return {
        members: localPieces(out.members),
        items: generatedItems(out.items, catalog),
        laborHours: out.laborHours,
        notes: out.notes.map(tx),
        error: null,
      };
    } catch (e) {
      return { members: [], items: [], laborHours: null, notes: [], error: tx(e instanceof Error ? e.message : String(e)) };
    }
  }, [generator, params, profiles, catalog, customMembers]);

  const byCode = useMemo(() => new Map(profiles.map((p) => [p.code, p])), [profiles]);
  const { positions, memberPos } = useMemo(() => buildPositions(generated.members, profiles), [generated.members, profiles]);
  const panels = generator === CUSTOM ? customPanels : NO_PANELS;
  const assemblies = useMemo(() => {
    const kg = new Map(positions.map((p) => [p.no, p.weightKg / p.quantity]));
    return assemblyRows(generated.members, panels, memberPos, (no) => kg.get(no) ?? 0);
  }, [generated.members, panels, memberPos, positions]);
  const stock = useMemo(() => planStock(positions, settings.kerfMm), [positions, settings.kerfMm]);
  const plateItems = useMemo(() => panelItems(panels, catalog), [panels, catalog]);
  const fitItems = useMemo(() => fittingItems(generated.members, catalog), [generated.members, catalog]);
  const allItems = useMemo(() => [...generated.items, ...plateItems, ...fitItems, ...manualItems], [generated.items, plateItems, fitItems, manualItems]);
  const effective = {
    laborRate: laborRate ?? settings.laborRate,
    overheadPct: overheadPct ?? settings.overheadPct,
    markupPct: markupPct ?? settings.markupPct,
  };
  const pricingInput: PricingInput = {
    stock,
    items: allItems,
    steelPricing,
    laborMode,
    laborHours,
    laborFixed,
    extraFee,
    ...effective,
  };
  const price = computePrice(pricingInput);
  const costing = costSections(pricingInput, settings.currency);

  // An emptied name does not hold up saving the rest: the last one stands until a new one is typed.
  const [lastName, setLastName] = useState(project.name);
  if (name.trim() && name !== lastName) setLastName(name);
  const savedName = name.trim() ? name : lastName;
  const payload = useMemo<SavePayload>(
    () => ({
      id: project.id,
      asNew: false,
      name: savedName,
      customerName,
      status,
      notes,
      generator,
      params,
      members: generator === CUSTOM ? customMembers : [],
      panels: generator === CUSTOM ? customPanels : [],
      manualItems: manualItems.map(({ catalogCode, name, quantity, unit, unitPrice }) => ({
        catalogCode,
        name: name.trim() ? name : tr("Stavka"),
        quantity,
        unit,
        unitPrice,
      })),
      laborHours,
      laborRate,
      overheadPct,
      markupPct,
      extraFee,
      steelPricing,
      laborMode,
      laborFixed,
    }),
    [
      project.id,
      savedName,
      customerName,
      status,
      notes,
      generator,
      params,
      customMembers,
      customPanels,
      manualItems,
      laborHours,
      laborRate,
      overheadPct,
      markupPct,
      extraFee,
      steelPricing,
      laborMode,
      laborFixed,
    ],
  );

  // Selecting a row changes the selection panel above the drawing, which would push the tables down
  // under the pointer (and the next click would land on another row). While working in the tables,
  // scroll by the same amount so they stay where they were on screen.
  useLayoutEffect(() => {
    const el = detailsRef.current;
    const pin = detailsPin.current;
    if (!el || !pin) return;
    if (performance.now() > pin.until) {
      detailsPin.current = null;
      return;
    }
    const shift = el.getBoundingClientRect().top - pin.top;
    if (Math.abs(shift) > 0.5) window.scrollBy(0, shift);
  });

  /** Remember where the tables are at the moment of a click or key press in them (see the effect above). */
  function pinDetailsIfInside(target: EventTarget) {
    const el = detailsRef.current;
    detailsPin.current = el?.contains(target as Node) ? { top: el.getBoundingClientRect().top, until: performance.now() + 700 } : null;
  }

  // Warn before closing or reloading the page while a template's changes are not saved; an own
  // project is watched over by its saver, also after the page is left.
  useEffect(() => {
    if (autosave || demo || (!editing && !dirty)) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [autosave, demo, editing, dirty]);

  // Every change (pieces added, moved, resized or deleted, and every form field) goes to the saver,
  // which saves it a moment after the last one.
  useEffect(() => {
    if (!dirty) return;
    if (autosave) saver.change(payload);
    demo?.set(payload.id, payload);
  }, [autosave, demo, dirty, saver, payload]);

  // Leaving the page inside the app saves what still waits. Coming back to a copy of the page that the
  // browser kept from before the last save loads the project again.
  const { saveId } = loaded;
  useEffect(() => {
    if (!autosave) return;
    if (saver.attach(saveId)) router.refresh();
    return () => saver.detach();
  }, [autosave, saver, saveId, router]);

  const markDirty = () => {
    setDirty(true);
    setSaved(false);
  };
  /** What is to be said when the dragging in the 2D drawing is over. */
  const dragNotice = useRef<{ text: string | null } | null>(null);
  const endDrag = () => {
    if (dragNotice.current) setNotice(dragNotice.current.text);
    dragNotice.current = null;
  };
  /**
   * Puts a changed drawing in place: every change goes through here, so one made to a linked assembly
   * is made to all its copies. Null (and a message) when the project would get too big to save. `from`
   * is the drawing `next` was made of, when that is not the one on screen.
   */
  const commit = (next: Drawing, mergeKey?: string, from: Drawing = { members: generated.members, panels }): Drawing | null => {
    const linked = syncLinked(from, next, byCode, openAssembly);
    const { members: onBars, dropped } = tidyBars(linked.members);
    const synced = onBars === linked.members ? linked : { ...linked, members: onBars };
    if (synced.members.length > MAX_PIECES && synced.members.length > generated.members.length) {
      setError(tr("Projekat može imati najviše {0} delova, a ovom izmenom bi ih bilo {1}. Izmena nije urađena.", MAX_PIECES, synced.members.length));
      return null;
    }
    const full = overLimit(synced);
    if (full) {
      void showMessage({ title: tr("Izmena nije urađena"), message: full });
      return null;
    }
    setError(null);
    const text = dropped
      ? tr(
          "{0} {1} {2} van šipke. Ako ti {3}, klikni „Poništi“.",
          plural(dropped, "Uklonjena je", "Uklonjene su", "Uklonjeno je"),
          dropped,
          plural(dropped, "rupa koja je ostala", "rupe koje su ostale", "rupa koje su ostale"),
          dropped === 1 ? tr("treba") : tr("trebaju"),
        )
      : null;
    // Said once the dragging is over: the message takes space, and would push the drawing from under the pointer.
    dragNotice.current = mergeKey?.startsWith(DRAG_KEY) ? { text } : null;
    if (!dragNotice.current) setNotice(text);
    history.set(synced, mergeKey);
    markDirty();
    return synced;
  };
  /**
   * A run of changes under one merge key (a drag, repeated nudges) and the drawing before it: plates
   * follow the bars from where they were when the run began, so bars passing over another plate on
   * the way never pick it up.
   */
  const followRun = useRef<{ key: string; before: Drawing; made: WeakSet<object> } | null>(null);
  /** New bars; plates on them move along with the bar ends they sit at (see followPanels). False when refused. */
  const setMembers = (members: MemberDraft[], mergeKey?: string): boolean => {
    const run = followRun.current;
    // Still the same run while the drawing is one this run made (a render may lag behind a fast drag).
    const goingOn =
      !!mergeKey && !!run && run.key === mergeKey && run.made.has(customMembers) && run.made.has(customPanels) && run.before.members.length === members.length;
    const before = goingOn ? run!.before : { members: customMembers, panels: customPanels };
    // Every step of a drag starts from the drawing as it was when the drag began, and so do the linked copies.
    const from = goingOn && mergeKey.startsWith(DRAG_KEY) ? before : undefined;
    const next = commit({ members, panels: followPanels(before.members, members, before.panels) }, mergeKey, from);
    if (!next) return false;
    if (mergeKey) {
      const made = goingOn ? run!.made : new WeakSet<object>([before.members, before.panels]);
      made.add(next.members);
      made.add(next.panels);
      followRun.current = { key: mergeKey, before, made };
    } else followRun.current = null;
    return true;
  };

  /** A custom project may have fewer pieces than a generated one, and a bigger one could not be saved. */
  function tooBigToConvert(): boolean {
    if (generated.members.length <= MAX_PIECES) return false;
    void showMessage({
      title: tr("Projekat je prevelik"),
      message: tr(
        "Ima {0} delova, a ručno može da se uređuje najviše {1}. Povećaj razmake ili smanji mere, pa probaj ponovo.",
        generated.members.length,
        MAX_PIECES,
      ),
    });
    return true;
  }

  /** The generated pieces and items become ones drawn by hand. */
  function takeApart() {
    history.reset({ members: generated.members, panels: [] });
    setManualItems([...generated.items.map((i) => ({ ...i, unit: localName(i.unit), generated: false })), ...manualItems]);
    setGenerator(CUSTOM);
  }

  /** Starts edit mode; false when the user declined. */
  async function startEditing(): Promise<boolean> {
    const snapshot: EditSnapshot = { generator, drawing: history.value, manualItems, dirty };
    if (generator !== CUSTOM && tooBigToConvert()) return false;
    if (generator !== CUSTOM) {
      const ok = await askConfirm({
        title: tr("Pretvoriti u ručni projekat?"),
        message: tr(
          "Za slobodno uređivanje svaki deo postaje nezavisan, a mere iz „Mere i opcije“ se više ne primenjuju.\n\nAko klikneš Otkaži, sve se vraća kako je bilo.",
        ),
        confirmLabel: tr("Nastavi"),
      });
      if (!ok) return false;
      takeApart();
    } else {
      history.reset(history.value);
    }
    setEditing(snapshot);
    return true;
  }

  /** A change made in the 3D view (a joint, removing pieces): edit mode starts first when needed. */
  async function applyFrom3D(next: MemberDraft[], mergeKey?: string) {
    if (!editing && !(await startEditing())) return;
    setMembers(next, mergeKey);
  }

  /** Pieces and plates changed together in the 3D view (copies with their plates, a changed plate). `onDone` runs only if the user agreed. */
  async function drawingFrom3D(members: MemberDraft[], panels: PanelDraft[], mergeKey?: string, onDone?: () => void) {
    if (!editing && !(await startEditing())) return;
    if (commit({ members, panels }, mergeKey)) onDone?.();
  }

  function cancelEditing() {
    if (!editing) return;
    setGenerator(editing.generator);
    history.reset(editing.drawing);
    setManualItems(editing.manualItems);
    // Autosave may already have stored the edits, so the restored drawing has to be saved again.
    setDirty(autosave || !!demo || editing.dirty);
    setSelected([]);
    setEditing(null);
  }

  function finishEditing() {
    if (demo) {
      setEditing(null);
      return;
    }
    if (autosave) {
      saver.flush();
      setEditing(null);
      return;
    }
    save(true, () => setEditing(null));
  }

  function save(asNew: boolean, onSaved?: () => void) {
    setError(null);
    if (autosave) saver.flush();
    startTransition(async () => {
      const res = await reach(() => saveProject({ ...payload, asNew }));
      if ("error" in res) {
        const signedOut = "reason" in res && res.reason === "signedOut";
        setError(signedOut ? tr("{0} Prijavi se u novoj kartici, pa ovde pokušaj ponovo.", res.error) : res.error);
        return;
      }
      setDirty(false);
      setSaved(true);
      onSaved?.();
      if (res.id !== project.id) {
        moveViewState(String(project.id), String(res.id));
        router.push(`/projekti/${res.id}`);
      }
    });
  }

  /** Backspace/Delete in the cut list or the parts table: only while the drawing is being edited. */
  function deleteSelectedPieces() {
    if (!editing || generator !== CUSTOM || !selected.length) return;
    commit(withoutPieces(customMembers, customPanels, selected));
    setSelected([]);
  }

  async function convertToCustom() {
    if (tooBigToConvert()) return;
    const ok = await askConfirm({
      title: tr("Pretvoriti u ručni projekat?"),
      message: tr("Svaki deo postaje nezavisan, a „Mere i opcije“ nestaju i ne mogu da se vrate. Ako ti trebaju i posle, prvo napravi kopiju projekta."),
      confirmLabel: tr("Pretvori"),
    });
    if (!ok) return;
    takeApart();
    markDirty();
  }

  // The parts table exists only for custom projects; a generated project shows the cut list instead.
  const shownDetail = detailTab === "members" && generator !== CUSTOM ? "cut" : detailTab;

  const saveStatus = autosave ? <AutosaveStatus state={autoState} nameMissing={!name.trim()} /> : null;

  /** What the 3D view and the 2D drawing have in common around editing. */
  const editBar = {
    onSave: finishEditing,
    onCancel: cancelEditing,
    onUndo: () => {
      history.undo();
      setNotice(null);
      markDirty();
    },
    onRedo: () => {
      history.redo();
      markDirty();
    },
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    saving: pending,
    saveLabel: isTemplate ? tr("Sačuvaj kao moj projekat") : tr("Gotovo"),
    saveStatus,
    editHint: generator !== CUSTOM ? tr("Pretvara projekat u ručni; Otkaži vraća sve nazad.") : undefined,
    onOpenDrawing: (indices: number[]) => {
      setDrawingScope(scopeOf(generated.members, memberPos, indices));
      setSketchTab("drawing");
    },
  };

  return (
    <CurrencyContext value={settings.currency}>
      <div className="space-y-5" onPointerDownCapture={(e) => pinDetailsIfInside(e.target)} onKeyDownCapture={(e) => pinDetailsIfInside(e.target)}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-steel-400">
              <span className="rounded-full bg-steel-800 px-2 py-0.5">{localName(project.category)}</span>
              <span className="rounded-full bg-steel-800 px-2 py-0.5">{generator === CUSTOM ? tr("Ručni projekat") : tr(gen?.name ?? "")}</span>
              {isTemplate && <span className="rounded-full bg-spark-500/15 px-2 py-0.5 text-spark-300">{tr("Gotov projekat")}</span>}
            </div>
            {isTemplate ? (
              <h1 className="text-2xl font-semibold">{project.name}</h1>
            ) : (
              <input
                className="w-full max-w-xl rounded-md border border-transparent bg-transparent px-1 text-2xl font-semibold outline-none hover:border-steel-700 focus:border-spark-500"
                value={name}
                maxLength={MAX_NAME}
                aria-label={tr("Naziv projekta")}
                onChange={(e) => touch(setName)(e.target.value)}
              />
            )}
            <p className="mt-1 max-w-3xl text-sm text-steel-400">{project.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="btn btn-ghost"
              disabled={!positions.length && !panels.length}
              onClick={() => setPrinting("shop")}
              title={tr("Radionički list ili ponuda za kupca, za štampu ili kao PDF")}
            >
              {tr("🖨 Štampa / PDF")}
            </button>
            {isTemplate ? (
              <>
                {saved && !dirty && <span className="text-xs text-emerald-400">{tr("Sačuvano ✓")}</span>}
                {editing && <span className="text-xs text-spark-300">{tr("Završi uređivanje (Sačuvaj ili Otkaži)")}</span>}
                <button className="btn btn-primary" disabled={pending || !!editing} onClick={() => save(true)}>
                  <BusyLabel busy={pending} label={tr("Čuvam…")}>
                    {tr("Sačuvaj kao moj projekat")}
                  </BusyLabel>
                </button>
              </>
            ) : demo ? null : (
              <>
                {saveStatus}
                <button className="btn btn-ghost" disabled={pending || !!editing || !name.trim()} onClick={() => save(true)}>
                  <BusyLabel busy={pending} label={tr("Pravim kopiju…")}>
                    {tr("Napravi kopiju")}
                  </BusyLabel>
                </button>
              </>
            )}
          </div>
        </div>

        {printing && (
          <PrintDialog
            initialKind={printing}
            onClose={() => setPrinting(null)}
            scene={String(project.id)}
            quoteNo={isTemplate || demo ? null : `${project.id}/${new Date().getFullYear() % 100}`}
            description={project.description}
            business={{ name: settings.businessName, details: settings.businessDetails }}
            data={{
              name,
              customerName,
              notes,
              members: generated.members,
              panels,
              profiles,
              memberPos,
              positions,
              stock,
              items: allItems,
              kerfMm: settings.kerfMm,
              price,
              costing,
              extraFee,
              overheadPct: effective.overheadPct,
              markupPct: effective.markupPct,
              currency: settings.currency,
              today: new Date(),
            }}
          />
        )}

        {isTemplate && (
          <div className="rounded-lg border border-spark-500/30 bg-spark-500/5 px-4 py-2.5 text-sm text-spark-200">
            {tr("Ovo je gotov projekat. Menjajte mere slobodno – sve se odmah preračunava. Kada ste zadovoljni, kliknite")}{" "}
            <b>{tr("Sačuvaj kao moj projekat")}</b>.
          </div>
        )}
        {autosave && autoState.kind === "error" && (
          <SaveProblem
            state={autoState}
            onRetry={() => saver.flush()}
            onKeepMine={() => saver.keepMine()}
            onLoadTheirs={() => {
              saver.discard();
              router.refresh();
            }}
          />
        )}
        {error && (
          <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 px-4 py-2.5 text-sm text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-lg border border-amber-700/60 bg-amber-950/30 px-4 py-2.5 text-sm text-amber-200"
          >
            {notice}
            <button className="text-amber-200/70 hover:text-amber-100" onClick={() => setNotice(null)} aria-label={tr("Zatvori poruku")}>
              ✕
            </button>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
          <aside className="space-y-5">
            <section className="card">
              <h2 className="card-title">{tr("Projekat")}</h2>
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="project-customer">
                    {tr("Kupac")}
                  </label>
                  <input
                    id="project-customer"
                    maxLength={MAX_NAME}
                    className="input"
                    value={customerName}
                    placeholder={tr("Ime kupca / adresa")}
                    onChange={(e) => touch(setCustomerName)(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="project-status">
                    {tr("Status")}
                  </label>
                  <select id="project-status" className="input" value={status} onChange={(e) => touch(setStatus)(e.target.value as EditableStatus)}>
                    {(["draft", "quoted", "in_progress", "done"] as const).map((s) => (
                      <option key={s} value={s}>
                        {statusLabels[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            {gen && generator !== CUSTOM && (
              <section className="card">
                <h2 className="card-title">{tr("Mere i opcije")}</h2>
                <ParamsForm fields={gen.fields} params={params} profiles={profiles} onChange={touch(setParams)} />
                {generated.notes.length > 0 && (
                  <ul className="mt-4 space-y-1 rounded-md bg-steel-850 p-3 text-xs text-steel-300">
                    {generated.notes.map((n) => (
                      <li key={n}>• {n}</li>
                    ))}
                  </ul>
                )}
                <button className="mt-4 w-full text-xs text-steel-400 underline hover:text-spark-300" onClick={convertToCustom}>
                  {tr("Pretvori u ručni projekat (slobodno menjanje svakog dela)")}
                </button>
              </section>
            )}

            <PricePanel
              price={price}
              currency={settings.currency}
              laborHours={laborHours}
              laborEstimate={generated.laborHours}
              onLaborHours={touch(setLaborHours)}
              laborMode={laborMode}
              onLaborMode={touch(setLaborMode)}
              laborFixed={laborFixed}
              onLaborFixed={touch(setLaborFixed)}
              laborRate={laborRate}
              overheadPct={overheadPct}
              markupPct={markupPct}
              defaults={settings}
              onLaborRate={touch(setLaborRate)}
              onOverheadPct={touch(setOverheadPct)}
              onMarkupPct={touch(setMarkupPct)}
              extraFee={extraFee}
              onExtraFee={touch(setExtraFee)}
              steelPricing={steelPricing}
              onSteelPricing={touch(setSteelPricing)}
              quoteTitle={customerName ? `${name} – ${customerName}` : name}
              positions={positions}
              items={allItems}
              onPrintQuote={() => setPrinting("quote")}
              costing={costing}
              onPrintCosting={() => setPrinting("costing")}
            />
          </aside>

          <div className="min-w-0 space-y-5">
            {generated.error ? (
              <div className="rounded-lg border border-red-800 bg-red-950/40 p-4 text-sm text-red-300">{generated.error}</div>
            ) : (
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold tracking-[0.14em] text-spark-400 uppercase">{tr("Model i crtež")}</h2>
                  <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
                    {SKETCH_TABS.map(([key, label]) => (
                      <button
                        key={key}
                        className={`px-3 py-1.5 text-xs font-semibold ${sketchTab === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
                        aria-pressed={sketchTab === key}
                        onClick={() => setSketchTab(key)}
                      >
                        {tr(label)}
                      </button>
                    ))}
                  </div>
                </div>
                {sketchTab === "3d" ? (
                  <Viewer3D
                    members={generated.members}
                    panels={panels}
                    profiles={profiles}
                    catalog={catalog}
                    memberPos={memberPos}
                    highlight={highlight}
                    onHighlight={setHighlight}
                    selected={selected}
                    onSelect={setSelected}
                    openAssembly={openAssembly}
                    onOpenAssembly={setOpenAssembly}
                    scene={String(project.id)}
                    edit={{
                      editing: !!editing,
                      apply: applyFrom3D,
                      applyDrawing: drawingFrom3D,
                      onStartEdit: () => startEditing(),
                      ...editBar,
                    }}
                  />
                ) : sketchTab === "2d" ? (
                  <SketchEditor
                    members={generated.members}
                    panels={panels}
                    profiles={profiles}
                    catalog={catalog}
                    memberPos={memberPos}
                    highlight={highlight}
                    onHighlight={setHighlight}
                    selected={selected}
                    onSelect={setSelected}
                    openAssembly={openAssembly}
                    onOpenAssembly={setOpenAssembly}
                    scene={String(project.id)}
                    editing={!!editing}
                    onStartEdit={() => void startEditing()}
                    onChange={setMembers}
                    onDrawingChange={(members, panels, mergeKey) => !!commit({ members, panels }, mergeKey)}
                    onDragEnd={endDrag}
                    {...editBar}
                  />
                ) : (
                  <DrawingTab
                    members={generated.members}
                    panels={panels}
                    profiles={profiles}
                    catalog={catalog}
                    memberPos={memberPos}
                    positions={positions}
                    rows={assemblies}
                    scope={drawingScope}
                    onScope={setDrawingScope}
                    highlight={highlight}
                    onHighlight={setHighlight}
                    selected={selected}
                    onSelect={setSelected}
                  />
                )}
              </section>
            )}

            <div ref={detailsRef}>
              <div className="mb-3 inline-flex flex-wrap overflow-hidden rounded-md border border-steel-600" role="tablist">
                {(
                  [
                    ["cut", tr("Krojna lista"), tr("{0} poz.", positions.length)],
                    ...(generator === CUSTOM ? ([["members", tr("Tabela delova"), `${customMembers.length}`]] as const) : []),
                    ["items", tr("Oprema i materijal"), `${allItems.length}`],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={shownDetail === key}
                    className={`px-3.5 py-2 text-xs font-semibold ${shownDetail === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
                    onClick={() => setDetailTab(key)}
                  >
                    {label} <span className="font-normal text-steel-400">· {count}</span>
                  </button>
                ))}
              </div>

              {shownDetail === "members" && (
                <MembersEditor
                  members={customMembers}
                  profiles={profiles}
                  onChange={setMembers}
                  onDelete={(indices) => commit(withoutPieces(customMembers, customPanels, indices))}
                  readOnly={!editing}
                  selected={selected}
                  onSelect={setSelected}
                />
              )}

              {shownDetail === "cut" && (
                <CutList
                  positions={positions}
                  panels={panels}
                  stock={stock}
                  highlight={highlight}
                  onHighlight={setHighlight}
                  currency={settings.currency}
                  memberPos={memberPos}
                  selected={selected}
                  onSelect={setSelected}
                  canDelete={!!editing && generator === CUSTOM}
                  onDelete={deleteSelectedPieces}
                  members={generated.members}
                />
              )}

              {shownDetail === "items" && (
                <ItemsEditor
                  generated={[...generated.items, ...plateItems, ...fitItems]}
                  manual={manualItems}
                  catalog={catalog}
                  onChange={touch(setManualItems)}
                  currency={settings.currency}
                />
              )}
            </div>

            <section className="card">
              <h2 className="card-title">{tr("Napomene")}</h2>
              <textarea
                className="input min-h-24"
                aria-label={tr("Napomene")}
                maxLength={MAX_NOTES}
                value={notes}
                placeholder={tr("Napomene za izradu, dogovor sa kupcem…")}
                onChange={(e) => touch(setNotes)(e.target.value)}
              />
            </section>

            {!isTemplate && !demo && (
              <div className="flex justify-end">
                {deleting && <BusyOverlay label={tr("Brišem projekat…")} />}
                <button
                  className="btn btn-danger"
                  disabled={deleting}
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: tr("Obrisati projekat?"),
                      message: tr("„{0}“ se briše zajedno sa crtežom, krojnom listom i cenom. Brisanje ne može da se poništi.", name),
                      confirmLabel: tr("Obriši"),
                      danger: true,
                    });
                    if (!ok) return;
                    saver.discard();
                    startDeleting(async () => {
                      const res = await reach(() => deleteProject(project.id));
                      if (res && "error" in res) setError(tr("Projekat nije obrisan. {0}", res.error));
                    });
                  }}
                >
                  <BusyLabel busy={deleting} label={tr("Brišem…")}>
                    {tr("Obriši projekat")}
                  </BusyLabel>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </CurrencyContext>
  );
}

function AutosaveStatus({ state, nameMissing }: { state: SaveState; nameMissing: boolean }) {
  if (state.kind === "error") return <span className="text-xs font-semibold text-red-300">{tr("⚠ Nije sačuvano")}</span>;
  if (nameMissing) return <span className="text-xs text-amber-300">{tr("Upiši naziv projekta")}</span>;
  if (state.kind === "saving") return <span className="text-xs text-steel-400">{tr("Čuvam…")}</span>;
  if (state.kind === "saved") {
    const time = state.at.toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" });
    return <span className="text-xs text-emerald-400">{tr("Sačuvano ✓ {0}", time)}</span>;
  }
  return (
    <span className="text-xs text-steel-400" title={tr("Svaka izmena se čuva sama, dve sekunde posle poslednje promene.")}>
      {tr("Automatsko čuvanje")}
    </span>
  );
}

/** Why the project is not saved, in plain sight, with what can be done about it. */
function SaveProblem({
  state,
  onRetry,
  onKeepMine,
  onLoadTheirs,
}: {
  state: Extract<SaveState, { kind: "error" }>;
  onRetry: () => void;
  onKeepMine: () => void;
  onLoadTheirs: () => void;
}) {
  const small = "btn px-3 py-1.5 text-xs";
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-red-800 bg-red-950/40 px-4 py-2.5 text-sm text-red-200">
      <span className="min-w-0 flex-1 basis-60">
        <b>{tr("Nije sačuvano.")}</b> {state.message}
        {state.reason === "signedOut" && ` ${tr("Prijavi se u novoj kartici, pa se vrati ovde. Sve izmene su i dalje na ekranu.")}`}
      </span>
      <span className="flex flex-wrap gap-2">
        {state.reason === "signedOut" && (
          <a className={`${small} btn-primary`} href="/prijava" target="_blank" rel="noreferrer">
            {tr("Prijavi se ↗")}
          </a>
        )}
        {state.reason === "conflict" ? (
          <>
            <button className={`${small} btn-ghost`} onClick={onLoadTheirs} title={tr("Izmene sa ove stranice koje nisu sačuvane se gube")}>
              {tr("Učitaj tu verziju")}
            </button>
            <button className={`${small} btn-ghost`} onClick={onKeepMine} title={tr("Verzija sa drugog mesta se zamenjuje ovom")}>
              {tr("Sačuvaj ovu preko nje")}
            </button>
          </>
        ) : (
          <button className={`${small} btn-ghost`} onClick={onRetry}>
            {tr("Pokušaj ponovo")}
          </button>
        )}
      </span>
    </div>
  );
}
