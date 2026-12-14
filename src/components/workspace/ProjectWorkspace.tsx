"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { deleteProject, revalidateProject, saveProject, type SavePayload } from "@/app/actions";
import { BusyLabel, BusyOverlay } from "@/components/ui/Spinner";
import { Blueprint } from "@/components/blueprint/Blueprint";
import { PrintDialog, type PrintKind } from "@/components/print/PrintDialog";
import { SketchEditor } from "@/components/sketch/SketchEditor";
import { askConfirm } from "@/components/ui/dialogs";

import { moveViewState, recallTab, rememberTab } from "@/lib/sketch/viewState";
import { buildPositions, planStock } from "@/lib/cutlist";
import { statusLabels } from "@/lib/format";
import { CUSTOM, getGenerator, runGenerator, withDefaults } from "@/lib/generators";
import { generatedItems } from "@/lib/materialize";
import { computePrice, costSections, type PricingInput, type SteelPricing } from "@/lib/pricing";
import { fittingItems } from "@/lib/fittings";
import { withoutPieces } from "@/lib/assembly";
import { syncLinked } from "@/lib/linked";
import { followPanels, panelItems } from "@/lib/panels";
import type { CatalogItemLite, ItemDraft, MemberDraft, PanelDraft, Params, ProfileLite, SettingsLite } from "@/lib/types";
import { useHistory } from "@/lib/useHistory";
import { MAX_PIECES } from "@/lib/viewer3d/change";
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
  notes: string;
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

/** Wait after the last change before autosaving, so a drag or typing saves once. */
const AUTOSAVE_DELAY_MS = 1000;

type AutosaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "error"; message: string };

/** State before "Uredi crtež", restored by "Otkaži". */
interface EditSnapshot {
  generator: string;
  drawing: Drawing;
  manualItems: ItemDraft[];
  dirty: boolean;
}

export function ProjectWorkspace({
  project,
  profiles,
  catalog,
  settings,
}: {
  project: WorkspaceProject;
  profiles: ProfileLite[];
  catalog: CatalogItemLite[];
  settings: SettingsLite;
}) {
  const router = useRouter();
  const isTemplate = project.status === "template";
  const [generator, setGenerator] = useState(project.generator);
  const gen = getGenerator(generator);
  const [params, setParams] = useState<Params>(() => (gen ? withDefaults(gen, project.params) : {}));
  const history = useHistory<Drawing>({ members: project.members, panels: project.panels });
  const customMembers = history.value.members;
  const customPanels = history.value.panels;
  const [editing, setEditing] = useState<EditSnapshot | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  /** The assembly opened in the drawing or 3D to work on its single pieces ("Uđi u sklop"). */
  const [openAssembly, setOpenAssembly] = useState<string | null>(null);
  const [sketchTab, setSketchTab] = useState<"editor" | "drawing" | "3d">(() => (recallTab(String(project.id)) as "editor" | "drawing" | "3d" | null) ?? "editor");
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
  const [steelPricing, setSteelPricing] = useState<SteelPricing>("bars");
  const [highlight, setHighlight] = useState<number | null>(null);
  /** Which printed sheet the print dialog is preparing, or null when it is closed. */
  const [printing, setPrinting] = useState<PrintKind | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  // Deleting ends on the list of projects; until it gets there the page is covered.
  const [deleting, startDeleting] = useTransition();
  // Own projects save themselves; templates keep the explicit "Sačuvaj kao moj projekat".
  const autosave = !isTemplate;
  const [autoState, setAutoState] = useState<AutosaveState>({ kind: "idle" });
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Payload waiting for the timer; saved on unmount so leaving the page right after a change keeps it. */
  const autoWaiting = useRef<SavePayload | null>(null);
  const autoInFlight = useRef(false);
  const autoQueued = useRef<SavePayload | null>(null);
  const latestPayload = useRef<SavePayload | null>(null);
  const autoSavedQuietly = useRef(false);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
    setSaved(false);
  };

  const generated = useMemo(() => {
    if (generator === CUSTOM) return { members: customMembers, items: [] as ItemDraft[], laborHours: null, notes: [], error: null };
    try {
      const out = runGenerator(generator, params, profiles);
      return {
        members: out.members,
        items: generatedItems(out.items, catalog),
        laborHours: out.laborHours,
        notes: out.notes,
        error: null,
      };
    } catch (e) {
      return { members: [], items: [], laborHours: null, notes: [], error: e instanceof Error ? e.message : String(e) };
    }
  }, [generator, params, profiles, catalog, customMembers]);

  const byCode = useMemo(() => new Map(profiles.map((p) => [p.code, p])), [profiles]);
  const { positions, memberPos } = useMemo(() => buildPositions(generated.members, profiles), [generated.members, profiles]);
  const stock = useMemo(() => planStock(positions, settings.kerfMm), [positions, settings.kerfMm]);
  const panels = generator === CUSTOM ? customPanels : NO_PANELS;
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
    laborHours,
    extraFee,
    ...effective,
  };
  const price = computePrice(pricingInput);
  const costing = costSections(pricingInput, settings.currency);

  const payload = useMemo<SavePayload>(
    () => ({
      id: project.id,
      asNew: false,
      name,
      customerName,
      status,
      notes,
      generator,
      params,
      members: generator === CUSTOM ? customMembers : [],
      panels: generator === CUSTOM ? customPanels : [],
      manualItems: manualItems.map(({ catalogCode, name, quantity, unit, unitPrice }) => ({
        catalogCode,
        name,
        quantity,
        unit,
        unitPrice,
      })),
      laborHours,
      laborRate,
      overheadPct,
      markupPct,
      extraFee,
    }),
    [project.id, name, customerName, status, notes, generator, params, customMembers, customPanels, manualItems, laborHours, laborRate, overheadPct, markupPct, extraFee],
  );
  const nameMissing = !name.trim();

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

  // Warn before closing or reloading the page while something is not saved yet. With autosave
  // that is only the second or so between a change and its save.
  useEffect(() => {
    if (autosave ? !dirty : !editing && !dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [autosave, editing, dirty]);

  useEffect(() => {
    latestPayload.current = payload;
  }, [payload]);

  /** Saves without revalidating, so the editor keeps its state. One save at a time; the newest waiting payload goes next. */
  function runAutosave(p: SavePayload) {
    if (autoInFlight.current) {
      autoQueued.current = p;
      return;
    }
    autoInFlight.current = true;
    setAutoState({ kind: "saving" });
    saveProject(p, { quiet: true })
      .then((res) => {
        autoInFlight.current = false;
        if (!("error" in res)) autoSavedQuietly.current = true;
        const next = autoQueued.current;
        autoQueued.current = null;
        if ("error" in res) {
          setAutoState({ kind: "error", message: res.error });
          if (next) runAutosave(next);
          return;
        }
        if (next) {
          runAutosave(next);
          return;
        }
        // Changes made while this save was running schedule their own save; stay dirty for them.
        if (latestPayload.current === p) {
          setDirty(false);
          setSaved(true);
        }
        setAutoState({ kind: "saved", at: new Date() });
      })
      .catch(() => {
        autoInFlight.current = false;
        setAutoState({ kind: "error", message: "Server nije dostupan. Izmene nisu sačuvane." });
      });
  }

  function flushAutosave() {
    if (!autosave) return;
    if (autoTimer.current) clearTimeout(autoTimer.current);
    autoTimer.current = null;
    autoWaiting.current = null;
    if (dirty && !nameMissing) runAutosave(payload);
  }

  // Autosave every change (pieces added, moved, resized or deleted, and every form field) a moment after the last one.
  useEffect(() => {
    autoWaiting.current = null;
    if (!autosave || !dirty || nameMissing) return;
    autoWaiting.current = payload;
    const timer = setTimeout(() => {
      autoTimer.current = null;
      autoWaiting.current = null;
      runAutosave(payload);
    }, AUTOSAVE_DELAY_MS);
    autoTimer.current = timer;
    return () => clearTimeout(timer);
    // runAutosave only reads refs and setters; the payload carries everything that is saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosave, dirty, nameMissing, payload]);

  // Leaving the page inside the app: save what is still waiting for the timer, and drop the
  // router's cached copy of this page (quiet saves did not), so Back shows the saved drawing.
  const projectId = project.id;
  useEffect(
    () => () => {
      const waiting = autoWaiting.current;
      if (waiting) void saveProject(waiting);
      else if (autoSavedQuietly.current) void revalidateProject(projectId);
    },
    [projectId],
  );

  const markDirty = () => {
    setDirty(true);
    setSaved(false);
  };
  /**
   * Puts a changed drawing in place: every change goes through here, so one made to a linked assembly
   * is made to all its copies. False (and a message) when the project would get too big to save.
   */
  const commit = (next: Drawing, mergeKey?: string): Drawing | null => {
    const synced = syncLinked({ members: generated.members, panels }, next, byCode, openAssembly);
    if (synced.members.length > MAX_PIECES && synced.members.length > generated.members.length) {
      setError(`Projekat može imati najviše ${MAX_PIECES} delova, a ovom izmenom bi ih bilo ${synced.members.length}. Izmena nije urađena.`);
      return null;
    }
    setError(null);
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
  /** New bars; plates on them move along with the bar ends they sit at (see followPanels). */
  const setMembers = (members: MemberDraft[], mergeKey?: string) => {
    const run = followRun.current;
    // Still the same run while the drawing is one this run made (a render may lag behind a fast drag).
    const goingOn =
      !!mergeKey && !!run && run.key === mergeKey && run.made.has(customMembers) && run.made.has(customPanels) && run.before.members.length === members.length;
    const before = goingOn ? run!.before : { members: customMembers, panels: customPanels };
    const next = commit({ members, panels: followPanels(before.members, members, before.panels) }, mergeKey);
    if (!next) return;
    if (mergeKey) {
      const made = goingOn ? run!.made : new WeakSet<object>([before.members, before.panels]);
      made.add(next.members);
      made.add(next.panels);
      followRun.current = { key: mergeKey, before, made };
    } else followRun.current = null;
  };
  const setPanels = (next: PanelDraft[], mergeKey?: string) => void commit({ members: customMembers, panels: next }, mergeKey);

  /** Starts edit mode; it opens the interactive drawing unless `stay` (the 3D view edits too). False when the user declined. */
  async function startEditing(opts: { stay?: boolean } = {}): Promise<boolean> {
    const snapshot: EditSnapshot = { generator, drawing: history.value, manualItems, dirty };
    if (generator !== CUSTOM) {
      const ok = await askConfirm({
        title: "Pretvoriti u ručni projekat?",
        message:
          "Za slobodno uređivanje crteža svaki deo postaje nezavisan, a mere iz „Mere i opcije“ se više ne primenjuju.\n\nAko klikneš Otkaži u editoru, sve se vraća kako je bilo.",
        confirmLabel: "Nastavi",
      });
      if (!ok) return false;
      history.reset({ members: generated.members, panels: [] });
      setManualItems([...generated.items.map((i) => ({ ...i, generated: false })), ...manualItems]);
      setGenerator(CUSTOM);
    } else {
      history.reset(history.value);
    }
    setEditing(snapshot);
    if (!opts.stay) setSketchTab("editor");
    return true;
  }

  /** A change made in the 3D view (a joint, removing pieces): edit mode starts first when needed. */
  async function applyFrom3D(next: MemberDraft[], mergeKey?: string) {
    if (!editing && !(await startEditing({ stay: true }))) return;
    setMembers(next, mergeKey);
  }

  /** Pieces and plates changed together in the 3D view (copies with their plates, a changed plate). `onDone` runs only if the user agreed. */
  async function drawingFrom3D(members: MemberDraft[], panels: PanelDraft[], mergeKey?: string, onDone?: () => void) {
    if (!editing && !(await startEditing({ stay: true }))) return;
    if (commit({ members, panels }, mergeKey)) onDone?.();
  }

  function cancelEditing() {
    if (!editing) return;
    setGenerator(editing.generator);
    history.reset(editing.drawing);
    setManualItems(editing.manualItems);
    // Autosave may already have stored the edits, so the restored drawing has to be saved again.
    setDirty(autosave || editing.dirty);
    setSelected([]);
    setEditing(null);
  }

  function finishEditing() {
    if (autosave) {
      flushAutosave();
      setEditing(null);
      return;
    }
    save(true, () => setEditing(null));
  }

  function save(asNew: boolean, onSaved?: () => void) {
    setError(null);
    flushAutosave();
    startTransition(async () => {
      const res = await saveProject({ ...payload, asNew });
      if ("error" in res) {
        setError(res.error);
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

  function convertToCustom() {
    history.reset({ members: generated.members, panels: [] });
    setManualItems([...generated.items.map((i) => ({ ...i, generated: false })), ...manualItems]);
    setGenerator(CUSTOM);
    setDirty(true);
  }

  // The parts table exists only for custom projects; a generated project shows the cut list instead.
  const shownDetail = detailTab === "members" && generator !== CUSTOM ? "cut" : detailTab;

  const saveStatus = autosave ? (
    <AutosaveStatus state={autoState} dirty={dirty} nameMissing={nameMissing} onRetry={flushAutosave} />
  ) : null;

  return (
    <div
      className="space-y-5"
      onPointerDownCapture={(e) => pinDetailsIfInside(e.target)}
      onKeyDownCapture={(e) => pinDetailsIfInside(e.target)}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-steel-400">
            <span className="rounded-full bg-steel-800 px-2 py-0.5">{project.category}</span>
            <span className="rounded-full bg-steel-800 px-2 py-0.5">
              {generator === CUSTOM ? "Ručni projekat" : gen?.name}
            </span>
            {isTemplate && <span className="rounded-full bg-spark-500/15 px-2 py-0.5 text-spark-300">Gotov projekat</span>}
          </div>
          {isTemplate ? (
            <h1 className="text-2xl font-semibold">{project.name}</h1>
          ) : (
            <input
              className="w-full max-w-xl rounded-md border border-transparent bg-transparent px-1 text-2xl font-semibold outline-none hover:border-steel-700 focus:border-spark-500"
              value={name}
              onChange={(e) => touch(setName)(e.target.value)}
            />
          )}
          <p className="mt-1 max-w-3xl text-sm text-steel-400">{project.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-ghost" disabled={!positions.length} onClick={() => setPrinting("shop")} title="Radionički list ili ponuda za kupca, za štampu ili kao PDF">
            🖨 Štampa / PDF
          </button>
          {isTemplate ? (
            <>
              {saved && !dirty && <span className="text-xs text-emerald-400">Sačuvano ✓</span>}
              {editing && <span className="text-xs text-spark-300">Završi uređivanje crteža (Sačuvaj ili Otkaži)</span>}
              <button className="btn btn-primary" disabled={pending || !!editing} onClick={() => save(true)}>
                <BusyLabel busy={pending} label="Čuvam…">
                  Sačuvaj kao moj projekat
                </BusyLabel>
              </button>
            </>
          ) : (
            <>
              {saveStatus}
              <button className="btn btn-ghost" disabled={pending || !!editing || nameMissing} onClick={() => save(true)}>
                <BusyLabel busy={pending} label="Pravim kopiju…">
                  Napravi kopiju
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
          quoteNo={isTemplate ? null : `${project.id}/${new Date().getFullYear() % 100}`}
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
          Ovo je gotov projekat. Menjajte mere slobodno – sve se odmah preračunava. Kada ste zadovoljni, kliknite{" "}
          <b>Sačuvaj kao moj projekat</b>.
        </div>
      )}
      {error && <div className="rounded-lg border border-red-800 bg-red-950/40 px-4 py-2.5 text-sm text-red-300">{error}</div>}

      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <section className="card">
            <h2 className="card-title">Projekat</h2>
            <div className="space-y-3">
              <div>
                <label className="label">Kupac</label>
                <input className="input" value={customerName} placeholder="Ime kupca / adresa" onChange={(e) => touch(setCustomerName)(e.target.value)} />
              </div>
              <div>
                <label className="label">Status</label>
                <select className="input" value={status} onChange={(e) => touch(setStatus)(e.target.value as EditableStatus)}>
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
              <h2 className="card-title">Mere i opcije</h2>
              <ParamsForm fields={gen.fields} params={params} profiles={profiles} onChange={touch(setParams)} />
              {generated.notes.length > 0 && (
                <ul className="mt-4 space-y-1 rounded-md bg-steel-850 p-3 text-xs text-steel-300">
                  {generated.notes.map((n) => (
                    <li key={n}>• {n}</li>
                  ))}
                </ul>
              )}
              <button className="mt-4 w-full text-xs text-steel-400 underline hover:text-spark-300" onClick={convertToCustom}>
                Pretvori u ručni projekat (slobodno menjanje svakog dela)
              </button>
            </section>
          )}

          <PricePanel
            price={price}
            currency={settings.currency}
            laborHours={laborHours}
            laborEstimate={generated.laborHours}
            onLaborHours={touch(setLaborHours)}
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
            onSteelPricing={setSteelPricing}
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
                <h2 className="text-xs font-semibold tracking-[0.14em] text-spark-400 uppercase">Skica (blueprint)</h2>
                <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
                  {(
                    [
                      ["editor", "Interaktivni crtež"],
                      ["drawing", "Crtež sa merama"],
                      ["3d", "3D"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      className={`px-3 py-1.5 text-xs font-semibold ${sketchTab === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
                      onClick={() => setSketchTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {sketchTab === "editor" ? (
                <SketchEditor
                  scene={String(project.id)}
                  members={generated.members}
                  profiles={profiles}
                  catalog={catalog}
                  memberPos={memberPos}
                  highlight={highlight}
                  onHighlight={setHighlight}
                  selected={selected}
                  onSelect={setSelected}
                  editing={!!editing}
                  onChange={setMembers}
                  panels={panels}
                  onPanelsChange={setPanels}
                  onDrawingChange={(members, panels) => void commit({ members, panels })}
                  onUndo={() => {
                    history.undo();
                    markDirty();
                  }}
                  onRedo={() => {
                    history.redo();
                    markDirty();
                  }}
                  canUndo={history.canUndo}
                  canRedo={history.canRedo}
                  onStartEdit={() => startEditing()}
                  onSave={finishEditing}
                  onCancel={cancelEditing}
                  saving={pending}
                  saveLabel={isTemplate ? "Sačuvaj kao moj projekat" : "Gotovo"}
                  saveStatus={saveStatus}
                  editHint={generator !== CUSTOM ? "Pretvara projekat u ručni; Otkaži vraća sve nazad." : undefined}
                  openAssembly={openAssembly}
                  onOpenAssembly={setOpenAssembly}
                />
              ) : sketchTab === "3d" ? (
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
                    onStartEdit: () => startEditing({ stay: true }),
                    onSave: finishEditing,
                    onCancel: cancelEditing,
                    onUndo: () => {
                      history.undo();
                      markDirty();
                    },
                    onRedo: () => {
                      history.redo();
                      markDirty();
                    },
                    canUndo: history.canUndo,
                    canRedo: history.canRedo,
                    saving: pending,
                    saveLabel: isTemplate ? "Sačuvaj kao moj projekat" : "Gotovo",
                    saveStatus,
                    editHint: generator !== CUSTOM ? "Pretvara projekat u ručni; Otkaži vraća sve nazad." : undefined,
                    onOpenDrawing: () => setSketchTab("editor"),
                  }}
                />
              ) : (
                <Blueprint
                  members={generated.members}
                  panels={panels}
                  profiles={profiles}
                  memberPos={memberPos}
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
                  ["cut", "Krojna lista", `${positions.length} poz.`],
                  ...(generator === CUSTOM ? ([["members", "Tabela delova", `${customMembers.length}`]] as const) : []),
                  ["items", "Oprema i materijal", `${allItems.length}`],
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
            <h2 className="card-title">Napomene</h2>
            <textarea
              className="input min-h-24"
              value={notes}
              placeholder="Napomene za izradu, dogovor sa kupcem…"
              onChange={(e) => touch(setNotes)(e.target.value)}
            />
          </section>

          {!isTemplate && (
            <div className="flex justify-end">
              {deleting && <BusyOverlay label="Brišem projekat…" />}
              <button
                className="btn btn-danger"
                disabled={deleting}
                onClick={async () => {
                  const ok = await askConfirm({
                    title: "Obrisati projekat?",
                    message: `„${name}“ se briše zajedno sa crtežom, krojnom listom i cenom. Brisanje ne može da se poništi.`,
                    confirmLabel: "Obriši",
                    danger: true,
                  });
                  if (ok) startDeleting(() => deleteProject(project.id));
                }}
              >
                <BusyLabel busy={deleting} label="Brišem…">
                  Obriši projekat
                </BusyLabel>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AutosaveStatus({
  state,
  dirty,
  nameMissing,
  onRetry,
}: {
  state: AutosaveState;
  dirty: boolean;
  nameMissing: boolean;
  onRetry: () => void;
}) {
  if (nameMissing) return <span className="text-xs text-amber-300">Upiši naziv projekta da bi se čuvalo</span>;
  if (state.kind === "error") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-red-300" title={state.message}>
        ⚠ Nije sačuvano
        <button className="underline hover:text-red-200" onClick={onRetry}>
          Pokušaj ponovo
        </button>
      </span>
    );
  }
  if (state.kind === "saving" || dirty) return <span className="text-xs text-steel-400">Čuvam…</span>;
  if (state.kind === "saved") {
    const time = state.at.toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" });
    return <span className="text-xs text-emerald-400">Sačuvano ✓ {time}</span>;
  }
  return <span className="text-xs text-steel-500" title="Svaka izmena se čuva sama, sekund posle poslednje promene.">Automatsko čuvanje</span>;
}
