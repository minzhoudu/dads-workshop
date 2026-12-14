"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { measure } from "@/lib/format";
import type { ToolStatusStore } from "@/lib/viewer3d/toolStatus";

export type Tool = "select" | "draw" | "move" | "measure" | "angle";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

/** The tools of the 3D view, with SketchUp's keys. */
const TOOLS: { tool: Tool; label: string; shortcut?: string; title: string; edits?: boolean; icon: ReactNode }[] = [
  { tool: "select", label: "Izbor", shortcut: "Razmaknica", title: "Biranje delova", icon: icon(<path d="M6 3l12 9-5.5 1L16 20l-2.5 1-3.5-7L6 18z" />) },
  {
    tool: "draw",
    label: "Šipka",
    shortcut: "L",
    title: "Crtanje šipke od tačke do tačke",
    edits: true,
    icon: icon(
      <>
        <path d="M4 17L17 4l3 3L7 20z" />
        <path d="M4 17l3 3" />
      </>,
    ),
  },
  { tool: "move", label: "Pomeri", shortcut: "M", title: "Pomeranje od tačke do tačke", edits: true, icon: icon(<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />) },
  { tool: "measure", label: "Meri", shortcut: "T", title: "Merenje rastojanja između dve tačke", icon: icon(<path d="M3 15L15 3l6 6L9 21zM7 11l2 2M10 8l3 3M13 5l2 2" />) },
  { tool: "angle", label: "Ugao", title: "Merenje ugla: teme, pa tačka na svakom kraku", icon: icon(<path d="M4 20h16M4 20L15 5M11 20a7 7 0 0 0-2.8-5.6" />) },
];

/** The column of tools over the left edge of the view. */
export function ToolPalette({ tool, canEdit, onTool }: { tool: Tool; canEdit: boolean; onTool: (t: Tool) => void }) {
  return (
    <div role="toolbar" aria-label="Alati" aria-orientation="vertical" className="absolute top-2 left-2 z-10 flex flex-col overflow-hidden rounded-md bg-steel-950/90 ring-1 ring-steel-700">
      {TOOLS.filter((t) => canEdit || !t.edits).map((t) => (
        <button
          key={t.tool}
          className={`flex w-14 flex-col items-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold ${tool === t.tool ? "bg-spark-500 text-steel-950" : "text-steel-300 hover:bg-steel-800 hover:text-steel-100"}`}
          aria-pressed={tool === t.tool}
          title={`${t.title}${t.shortcut ? ` (${t.shortcut})` : ""}`}
          onClick={() => onTool(t.tool)}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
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
          className="w-24 rounded bg-steel-800 px-2 py-1 text-right font-mono text-sm text-steel-100 outline-none placeholder:text-steel-200 disabled:opacity-60"
          style={s.color && !s.typed ? { boxShadow: `inset 0 -2px 0 ${s.color}` } : undefined}
          data-measure=""
          inputMode="decimal"
          enterKeyHint="done"
          value={s.typed}
          placeholder={s.value === null ? "" : measure(s.value)}
          disabled={!s.ready}
          aria-label={`${s.measure} u mm`}
          onChange={(e) => store.set({ typed: e.target.value })}
        />
        <span className="text-steel-400">mm</span>
        {s.typed && (
          <button className="rounded bg-spark-500 px-2 py-1 font-semibold text-steel-950 hover:bg-spark-400" onClick={onEnter}>
            Enter
          </button>
        )}
      </label>
    </div>
  );
}
