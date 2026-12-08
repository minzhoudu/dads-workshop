"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { deleteProject, saveProject, type SavePayload } from "@/app/actions";
import { Blueprint } from "@/components/blueprint/Blueprint";
import { SketchEditor } from "@/components/sketch/SketchEditor";
import { buildPositions, planStock } from "@/lib/cutlist";
import { statusLabels } from "@/lib/format";
import { CUSTOM, getGenerator, runGenerator, withDefaults } from "@/lib/generators";
import { generatedItems } from "@/lib/materialize";
import { computePrice, type SteelPricing } from "@/lib/pricing";
import type { CatalogItemLite, ItemDraft, MemberDraft, Params, ProfileLite, SettingsLite } from "@/lib/types";
import { useHistory } from "@/lib/useHistory";
import { CutList } from "./CutList";
import { ItemsEditor } from "./ItemsEditor";
import { MembersEditor } from "./MembersEditor";
import { ParamsForm } from "./ParamsForm";
import { PricePanel } from "./PricePanel";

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
  items: ItemDraft[];
}

type EditableStatus = SavePayload["status"];

/** State before "Uredi crtež", restored by "Otkaži". */
interface EditSnapshot {
  generator: string;
  members: MemberDraft[];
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
  const history = useHistory<MemberDraft[]>(project.members);
  const customMembers = history.value;
  const [editing, setEditing] = useState<EditSnapshot | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [sketchTab, setSketchTab] = useState<"editor" | "drawing">("editor");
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
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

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

  const { positions, memberPos } = useMemo(() => buildPositions(generated.members, profiles), [generated.members, profiles]);
  const stock = useMemo(() => planStock(positions, settings.kerfMm), [positions, settings.kerfMm]);
  const allItems = useMemo(() => [...generated.items, ...manualItems], [generated.items, manualItems]);
  const effective = {
    laborRate: laborRate ?? settings.laborRate,
    overheadPct: overheadPct ?? settings.overheadPct,
    markupPct: markupPct ?? settings.markupPct,
  };
  const price = computePrice({
    stock,
    items: allItems,
    steelPricing,
    laborHours,
    extraFee,
    ...effective,
  });

  // Warn before closing or reloading the page in the middle of editing, so changes are not lost by accident.
  useEffect(() => {
    if (!editing && !dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editing, dirty]);

  const markDirty = () => {
    setDirty(true);
    setSaved(false);
  };
  const setMembers = (members: MemberDraft[], mergeKey?: string) => {
    history.set(members, mergeKey);
    markDirty();
  };

  function startEditing() {
    const snapshot: EditSnapshot = { generator, members: customMembers, manualItems, dirty };
    if (generator !== CUSTOM) {
      const ok = window.confirm(
        "Za slobodno uređivanje crteža projekat se pretvara u ručni: svaki deo postaje nezavisan, a mere iz forme „Mere i opcije“ se više ne primenjuju.\n\nAko klikneš Otkaži u editoru, sve se vraća kako je bilo. Nastaviti?",
      );
      if (!ok) return;
      history.reset(generated.members);
      setManualItems([...generated.items.map((i) => ({ ...i, generated: false })), ...manualItems]);
      setGenerator(CUSTOM);
    } else {
      history.reset(customMembers);
    }
    setEditing(snapshot);
    setSketchTab("editor");
  }

  function cancelEditing() {
    if (!editing) return;
    setGenerator(editing.generator);
    history.reset(editing.members);
    setManualItems(editing.manualItems);
    setDirty(editing.dirty);
    setSelected([]);
    setEditing(null);
  }

  function finishEditing() {
    save(isTemplate, () => setEditing(null));
  }

  function save(asNew: boolean, onSaved?: () => void) {
    setError(null);
    const payload: SavePayload = {
      id: project.id,
      asNew,
      name,
      customerName,
      status,
      notes,
      generator,
      params,
      members: generator === CUSTOM ? customMembers : [],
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
    };
    startTransition(async () => {
      const res = await saveProject(payload);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setDirty(false);
      setSaved(true);
      onSaved?.();
      if (res.id !== project.id) router.push(`/projekti/${res.id}`);
    });
  }

  function convertToCustom() {
    history.reset(generated.members);
    setManualItems([...generated.items.map((i) => ({ ...i, generated: false })), ...manualItems]);
    setGenerator(CUSTOM);
    setDirty(true);
  }

  return (
    <div className="space-y-5">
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
          {saved && !dirty && <span className="text-xs text-emerald-400">Sačuvano ✓</span>}
          {editing && <span className="text-xs text-spark-300">Završi uređivanje crteža (Sačuvaj ili Otkaži)</span>}
          {isTemplate ? (
            <button className="btn btn-primary" disabled={pending || !!editing} onClick={() => save(true)}>
              {pending ? "Čuvam…" : "Sačuvaj kao moj projekat"}
            </button>
          ) : (
            <>
              <button className="btn btn-ghost" disabled={pending || !!editing} onClick={() => save(true)}>
                Napravi kopiju
              </button>
              <button className="btn btn-primary" disabled={pending || !dirty || !!editing} onClick={() => save(false)}>
                {pending ? "Čuvam…" : "Sačuvaj"}
              </button>
            </>
          )}
        </div>
      </div>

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
                  members={generated.members}
                  profiles={profiles}
                  memberPos={memberPos}
                  highlight={highlight}
                  onHighlight={setHighlight}
                  selected={selected}
                  onSelect={setSelected}
                  editing={!!editing}
                  onChange={setMembers}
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
                  onStartEdit={startEditing}
                  onSave={finishEditing}
                  onCancel={cancelEditing}
                  saving={pending}
                  saveLabel={isTemplate ? "Sačuvaj kao moj projekat" : "Sačuvaj"}
                  editHint={generator !== CUSTOM ? "Pretvara projekat u ručni; Otkaži vraća sve nazad." : undefined}
                />
              ) : (
                <Blueprint
                  members={generated.members}
                  profiles={profiles}
                  memberPos={memberPos}
                  highlight={highlight}
                  onHighlight={setHighlight}
                />
              )}
            </section>
          )}

          {generator === CUSTOM && (
            <MembersEditor
              members={customMembers}
              profiles={profiles}
              onChange={setMembers}
              readOnly={!editing}
              selected={selected}
              onSelect={setSelected}
            />
          )}

          <CutList positions={positions} stock={stock} highlight={highlight} onHighlight={setHighlight} currency={settings.currency} />

          <ItemsEditor
            generated={generated.items}
            manual={manualItems}
            catalog={catalog}
            onChange={touch(setManualItems)}
            currency={settings.currency}
          />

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
              <button
                className="btn btn-danger"
                onClick={() => {
                  if (window.confirm("Obrisati ovaj projekat?")) startTransition(() => deleteProject(project.id));
                }}
              >
                Obriši projekat
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
