"use client";

import { number } from "@/lib/format";
import { PANEL_MATERIALS, panelArea, panelMaterial, panelSize } from "@/lib/panels";
import { holesSummary } from "@/lib/plates";
import type { PanelDraft } from "@/lib/types";

/** The selected plate: name, material and size; while editing it can be renamed, changed or removed. */
export function PanelPanel({
  panel,
  editing,
  onChange,
  onEdit,
  onShape,
  onDelete,
}: {
  panel: PanelDraft;
  editing: boolean;
  onChange: (next: PanelDraft) => void;
  /** Opens the fill dialog for this plate: where it goes, inset, material. */
  onEdit: () => void;
  /** Opens the sheet-metal part editor: shape, corners, holes. */
  onShape: () => void;
  onDelete: () => void;
}) {
  const size = panelSize(panel);
  const real = panelArea(panel);
  const cut = panel.cut;
  const mat = panelMaterial(panel.material);
  const known = PANEL_MATERIALS.some((m) => m.code === panel.material);
  return (
    <div className="mt-3 rounded-lg border border-steel-700 bg-steel-900/80 p-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40 flex-1">
          <label className="label" htmlFor="panel-label">
            Ploča
          </label>
          <input
            id="panel-label"
            className="input"
            value={panel.label}
            disabled={!editing}
            onChange={(e) => onChange({ ...panel, label: e.target.value })}
          />
        </div>
        <div className="min-w-52 flex-1">
          <label className="label" htmlFor="panel-material">
            Materijal
          </label>
          <select
            id="panel-material"
            className="input"
            value={panel.material}
            disabled={!editing}
            onChange={(e) => onChange({ ...panel, material: e.target.value })}
          >
            {!known && <option value={panel.material}>{mat.label}</option>}
            {PANEL_MATERIALS.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-1.5 text-steel-300">
          <span className="font-mono font-semibold text-steel-100">
            {number(Math.round(Math.max(size.w, size.h)))} × {number(Math.round(Math.min(size.w, size.h)))} mm
          </span>{" "}
          · {number(real.areaM2, 2)} m² · {number(real.kg, 1)} kg
          {cut && ` · ${[cut.shape === "circle" ? "krug" : "sečeno po meri", holesSummary(cut.holes)].filter(Boolean).join(", ")}`}
        </div>
        {editing && (
          <div className="flex gap-2">
            {!cut && (
              <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={onEdit} title="Gde stoji (preko šipki ili u otvoru), sa koje strane, uvlačenje ivica i materijal">
                Izmeni…
              </button>
            )}
            <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={onShape} title="Iseci ploču po meri: oblik, zaobljeni ili zarubljeni uglovi, rupe">
              Oblik i rupe…
            </button>
            <button className="btn btn-danger px-3 py-1.5 text-xs" onClick={onDelete}>
              Ukloni ploču
            </button>
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-steel-400">
        {cut
          ? "Isečena ploča zadržava meru: pomera se sa šipkom uz koju stoji, a samu je pomeraš strelicama (u 3D i alatom Pomeri, u 2D i mišem)."
          : "Ploča prati ram: kad pomeriš ili razvučeš šipke na kojima leži, i ona se pomeri ili promeni meru."}
        {!editing && " Za izmene uključi ✎ Uredi."}
      </p>
    </div>
  );
}
