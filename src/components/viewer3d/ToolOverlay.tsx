"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { PANEL_MATERIALS } from "@/lib/panels";
import type { ProfileLite } from "@/lib/types";
import type { ToolOptions } from "./ModelTools";
import type { DrillDepth } from "@/lib/viewer3d/drill";
import type { ToolStatusStore } from "@/lib/viewer3d/toolStatus";

export type Tool =
  "select" | "box" | "draw" | "rect" | "plate" | "move" | "turn" | "pull" | "align" | "hole" | "paint" | "erase" | "guide" | "measure" | "angle";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

/** The tools of the 3D view, with the keys modellers usually give the same tool. `edits` ones change the drawing. */
const TOOLS: { tool: Tool; label: string; shortcut?: string; title: string; edits?: boolean; icon: ReactNode }[] = [
  { tool: "select", label: "Izbor", shortcut: " ", title: "Biranje delova", icon: icon(<path d="M6 3l12 9-5.5 1L16 20l-2.5 1-3.5-7L6 18z" />) },
  {
    tool: "box",
    label: "Okvir",
    shortcut: "O",
    title: "Biranje više delova pravougaonikom (isto i Shift + prevlačenje)",
    icon: icon(<path d="M4 5h16v14H4z" strokeDasharray="3.5 3" />),
  },
  {
    tool: "erase",
    label: "Gumica",
    shortcut: "E",
    title: "Brisanje klikom: deo, sklop, ploča ili pomoćna linija",
    edits: true,
    icon: icon(<path d="M9 20l-5-5 10-10 6 6-9 9zM8.5 10.5l6 6M9 20h11" />),
  },
  {
    tool: "draw",
    label: "Šipka",
    shortcut: "L",
    title: "Crtanje šipke od tačke do tačke",
    edits: true,
    icon: icon(<path d="M4 17L17 4l3 3L7 20zM4 17l3 3" />),
  },
  {
    tool: "rect",
    label: "Ram",
    shortcut: "R",
    title: "Ram od četiri šipke sa gerung uglovima, od ugla do ugla",
    edits: true,
    icon: icon(<path d="M3 6h18v13H3zM7 10h10v5H7zM3 6l4 4M21 6l-4 4M21 19l-4-4M3 19l4-4" />),
  },
  {
    tool: "plate",
    label: "Ploča",
    shortcut: "K",
    title: "Ploča (lim, drvo, polikarbonat) od ugla do ugla; oblik i rupe joj daješ desnim klikom",
    edits: true,
    icon: icon(<path d="M2.5 10L12 5l9.5 5-9.5 5zM2.5 10v3l9.5 5 9.5-5v-3" />),
  },
  {
    tool: "move",
    label: "Pomeri",
    shortcut: "M",
    title: "Pomeranje od tačke do tačke; Ctrl pravi kopiju",
    edits: true,
    icon: icon(<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />),
  },
  {
    tool: "turn",
    label: "Okreni",
    shortcut: "Q",
    title: "Okretanje oko tačke; Ctrl pravi kopiju",
    edits: true,
    icon: icon(<path d="M19.5 9A8 8 0 1 0 20 13M20 4v5h-5M12 12h.01" />),
  },
  {
    tool: "pull",
    label: "Povuci",
    shortcut: "P",
    title: "Produžavanje i skraćivanje šipki i ploča povlačenjem kraja",
    edits: true,
    icon: icon(<path d="M3 9h9v6H3zM12 12h8M20 12l-3-3M20 12l-3 3" />),
  },
  {
    tool: "align",
    label: "Poravnaj",
    shortcut: "A",
    title: "Strana jednog dela dolazi u ravan sa stranom drugog, ili se nasloni na nju",
    edits: true,
    icon: icon(<path d="M12 3v18M4 7h8v4H4zM12 14h7v4h-7z" />),
  },
  {
    tool: "hole",
    label: "Rupa",
    shortcut: "H",
    title: "Bušenje rupa klikom na stranu šipke ili ploču",
    edits: true,
    icon: icon(<path d="M3 8h18v8H3zM12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 1 0 0-4.4M12 3v3.5M10.5 5L12 6.5 13.5 5" />),
  },
  {
    tool: "paint",
    label: "Profil",
    shortcut: "B",
    title: "Promena profila klikom na deo",
    edits: true,
    icon: icon(<path d="M4 12l8-8 8 8-8 8zM4 12h16M12 4L9 1.5M21 16c1.2 1.8 1.6 2.6 1.6 3.4a1.6 1.6 0 0 1-3.2 0c0-.8.4-1.6 1.6-3.4z" />),
  },
  {
    tool: "measure",
    label: "Meri",
    shortcut: "T",
    title: "Merenje rastojanja: lepi se za uglove, ivice, sredine i centre rupa",
    icon: icon(<path d="M3 15L15 3l6 6L9 21zM7 11l2 2M10 8l3 3M13 5l2 2" />),
  },
  {
    tool: "angle",
    label: "Ugao",
    title: "Merenje ugla između dve ivice ili šipke, ili od temena po tačkama",
    icon: icon(<path d="M4 20h16M4 20L15 5M11 20a7 7 0 0 0-2.8-5.6" />),
  },
  {
    tool: "guide",
    label: "Linija",
    shortcut: "N",
    title: "Pomoćna linija na meri od ivice; za nju se lepi crtanje, a ne ulazi u projekat",
    icon: icon(<path d="M4 20L20 4M4 14V8M4 8h6" strokeDasharray="3.5 3" />),
  },
];

export const EDIT_TOOLS: ReadonlySet<Tool> = new Set(TOOLS.filter((t) => t.edits).map((t) => t.tool));
export const TOOL_KEYS: Record<string, Tool | undefined> = Object.fromEntries(TOOLS.flatMap((t) => (t.shortcut ? [[t.shortcut.toLowerCase(), t.tool]] : [])));

/** The tools over the left edge of the view in two columns, or on a phone in a strip along its top. */
export function ToolPalette({ tool, canEdit, onTool }: { tool: Tool; canEdit: boolean; onTool: (t: Tool) => void }) {
  return (
    <div
      role="toolbar"
      aria-label="Alati"
      className="absolute top-2 left-2 z-10 grid grid-cols-2 overflow-hidden rounded-md bg-steel-950/90 ring-1 ring-steel-700 max-md:right-2 max-md:flex max-md:overflow-x-auto"
    >
      {TOOLS.filter((t) => canEdit || !t.edits).map((t) => (
        <button
          key={t.tool}
          className={`flex w-12 shrink-0 flex-col items-center gap-0.5 px-0.5 py-1.5 text-[10px] font-semibold ${tool === t.tool ? "bg-spark-500 text-steel-950" : "text-steel-300 hover:bg-steel-800 hover:text-steel-100"}`}
          aria-pressed={tool === t.tool}
          title={`${t.title}${t.shortcut ? ` (${t.shortcut === " " ? "Razmaknica" : t.shortcut})` : ""}`}
          onClick={() => onTool(t.tool)}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A row of choices of which one is on. */
export function Choice<T>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded border border-steel-600">
      {options.map((o) => (
        <button
          key={o.label}
          className={`px-2 py-1 font-semibold ${o.value === value ? "bg-steel-600 text-steel-100" : "text-steel-400 hover:text-steel-200"}`}
          aria-pressed={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, title, onChange, children }: { on: boolean; title: string; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <button
      className={`rounded border px-2 py-1 font-semibold ${on ? "border-spark-500 bg-spark-500/15 text-spark-200" : "border-steel-600 text-steel-300 hover:border-steel-400"}`}
      aria-pressed={on}
      title={title}
      onClick={() => onChange(!on)}
    >
      {children}
    </button>
  );
}

const PLANES = [
  { value: null, label: "Auto", title: "Ravan po modelu: po tačkama koje klikneš, inače po podu" },
  { value: 2, label: "Spreda", title: "Uspravno, gledano spreda (strelica ←)" },
  { value: 0, label: "Sa strane", title: "Uspravno, gledano sa strane (strelica →)" },
  { value: 1, label: "Leži", title: "Položeno, gledano odozgo (strelica ↑)" },
];
const TURNS = [
  { value: null, label: "Auto", title: "Osa kroz stranu koju klikneš" },
  { value: 1, label: "Visina", title: "Oko uspravne ose (strelica ↑)" },
  { value: 0, label: "Širina", title: "Oko ose levo-desno (strelica →)" },
  { value: 2, label: "Dubina", title: "Oko ose napred-nazad (strelica ←)" },
];

const WITH_OPTIONS: ReadonlySet<Tool> = new Set(["draw", "rect", "plate", "move", "turn", "pull", "hole", "paint", "guide"]);
/** Whether the tool has anything to set in the bar over the view. */
export const hasOptions = (tool: Tool) => WITH_OPTIONS.has(tool);

/** What can be set for the tool at work: its profile, plane, whether it copies. */
export function OptionsBar({
  tool,
  options: o,
  profiles,
  guides,
  onOptions,
  onClearGuides,
}: {
  tool: Tool;
  options: ToolOptions;
  profiles: ProfileLite[];
  guides: number;
  onOptions: (next: Partial<ToolOptions>) => void;
  onClearGuides: () => void;
}) {
  if (!hasOptions(tool)) return null;
  const frame = tool === "rect";
  return (
    <div className="absolute top-2 left-[6.75rem] z-10 flex max-w-[calc(100%-7.25rem)] flex-wrap items-center gap-2 rounded-md bg-steel-950/90 px-2 py-1.5 text-xs whitespace-nowrap text-steel-300 ring-1 ring-steel-700 max-md:top-[3.75rem] max-md:left-2 max-md:max-w-[calc(100%-1rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:*:shrink-0">
      {(tool === "draw" || tool === "paint" || frame) && (
        <ProfileSelect profiles={profiles} value={o.profileCode} onChange={(profileCode) => onOptions({ profileCode })} className="input w-44 py-1 text-xs" />
      )}
      {(tool === "draw" || frame) && (
        <Toggle
          on={o.turned}
          title="Profil okrenut za četvrtinu oko svoje ose (pravougaona cev na nož ili na pljoštimice)"
          onChange={(turned) => onOptions({ turned })}
        >
          ⟳ 90°
        </Toggle>
      )}
      {tool === "plate" && (
        <select className="input w-44 py-1 text-xs" aria-label="Materijal ploče" value={o.material} onChange={(e) => onOptions({ material: e.target.value })}>
          {PANEL_MATERIALS.map((m) => (
            <option key={m.code} value={m.code}>
              {m.label}
            </option>
          ))}
        </select>
      )}
      {(tool === "move" || tool === "turn") && (
        <Toggle on={o.copy} title="Original ostaje, a pomera se kopija (Ctrl). Posle toga ukucaj x5 ili /5 za niz" onChange={(copy) => onOptions({ copy })}>
          ⧉ Kopija
        </Toggle>
      )}
      {(tool === "rect" || tool === "plate") && <Choice label="Ravan" value={o.facing} options={PLANES} onChange={(facing) => onOptions({ facing })} />}
      {tool === "turn" && <Choice label="Osa okretanja" value={o.facing} options={TURNS} onChange={(facing) => onOptions({ facing })} />}
      {tool === "pull" && (
        <Toggle on={o.whole} title="Sve iza povučenog kraja ide zajedno, pa se ceo model razvlači (Ctrl)" onChange={(whole) => onOptions({ whole })}>
          ↔ Ceo model
        </Toggle>
      )}
      {tool === "hole" && (
        <>
          <label className="flex items-center gap-1.5">
            Prečnik
            <span className="w-24">
              <NumberField value={o.holeD} min={1} max={100} unit="Ø" onChange={(holeD) => onOptions({ holeD })} className="[&_input]:py-1 [&_input]:text-xs" />
            </span>
          </label>
          <Choice<DrillDepth>
            label="Dubina"
            value={o.depth}
            options={[
              { value: "wall", label: "Jedan zid", title: "Samo zid cevi na koji klikneš" },
              { value: "bar", label: "Cela šipka", title: "Burgija prolazi kroz oba zida cevi" },
              {
                value: "all",
                label: "I deo ispod",
                title: "Rupa ide dalje kroz šipke i ploče koje leže uz ovaj deo, u istoj liniji, npr. za zavrtanj kroz dva dela",
              },
            ]}
            onChange={(depth) => onOptions({ depth })}
          />
        </>
      )}
      {tool === "guide" && (
        <button
          className="rounded border border-steel-600 px-2 py-1 font-semibold text-steel-300 hover:border-steel-400 disabled:opacity-50"
          disabled={!guides}
          onClick={onClearGuides}
        >
          Obriši sve linije{guides > 0 && ` (${guides})`}
        </button>
      )}
    </div>
  );
}

const useStatus = (store: ToolStatusStore) => useSyncExternalStore(store.subscribe, store.get, store.get);

/** What to do next with the tool at work. */
export function ToolHint({ store }: { store: ToolStatusStore }) {
  return <>{useStatus(store).hint}</>;
}

/**
 * The measure of what is being drawn or moved. Numbers typed anywhere over the view land here (the
 * view passes them on); on a phone, a tap on it brings up the keyboard.
 */
export function MeasureBox({ store, onEnter }: { store: ToolStatusStore; onEnter: () => void }) {
  const s = useStatus(store);
  return (
    <div className={`absolute right-2 bottom-2 rounded-md bg-steel-950/90 p-2 text-xs ring-1 ${s.typed ? "ring-spark-500" : "ring-steel-700"}`}>
      <label className="flex items-center gap-2">
        <span className="text-steel-300">
          {s.locked && <span title="Pravac je zaključan">🔒 </span>}
          {s.measure}
        </span>
        <input
          className="w-24 rounded bg-steel-800 px-2 py-1 text-right font-mono text-sm text-steel-100 outline-none placeholder:text-steel-200"
          style={s.color && !s.typed ? { boxShadow: `inset 0 -2px 0 ${s.color}` } : undefined}
          data-measure=""
          inputMode="decimal"
          enterKeyHint="done"
          value={s.typed}
          placeholder={s.value ?? ""}
          disabled={!s.ready}
          aria-label={`${s.measure}${s.unit ? ` (${s.unit})` : ""}`}
          onChange={(e) => store.set({ typed: e.target.value })}
        />
        {s.unit && <span className="text-steel-400">{s.unit}</span>}
        {s.typed && (
          <button className="rounded bg-spark-500 px-2 py-1 font-semibold text-steel-950 hover:bg-spark-400" onClick={onEnter}>
            Enter
          </button>
        )}
      </label>
    </div>
  );
}
