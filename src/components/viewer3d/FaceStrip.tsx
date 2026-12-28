import { tr } from "@/lib/i18n";
import type { MenuItem } from "@/components/sketch/ContextMenu";

/** Under the view while one side of a bar is picked: which one, and everything that can be done with it. */
export function FaceStrip({ title, size, bar, actions, onClose }: { title: string; size: string; bar: string; actions: MenuItem[]; onClose: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-700/70 bg-emerald-950/40 px-3 py-2 text-xs">
      <span className="text-emerald-100">
        <b>{title}</b> · {size}
        {bar && <span className="text-steel-400"> · {bar}</span>}
      </span>
      {actions.map(
        (a) =>
          a !== "separator" &&
          "onClick" in a && (
            <button
              key={a.label}
              className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 font-semibold text-steel-200 hover:border-steel-400 disabled:opacity-40"
              title={a.title}
              disabled={a.disabled}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ),
      )}
      <button className="ml-auto text-steel-400 hover:text-steel-200" onClick={onClose} title={tr("Opet cela šipka (Esc)")}>
        {tr("✕ cela šipka")}
      </button>
    </div>
  );
}
