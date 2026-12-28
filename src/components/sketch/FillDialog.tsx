"use client";

import { tr } from "@/lib/i18n";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { exampleLength, inputLength, number, parseLength, plural, toUnit } from "@/lib/format";
import { MAX_LABEL } from "@/lib/limits";
import { PANEL_MATERIALS, panelMaterial, panelPurchases, panelSize, sideWord, type FillPlan, type PanelPlace } from "@/lib/panels";
import type { PanelDraft } from "@/lib/types";

/** "širina 940 × visina 1.000 mm" for a standing plate, "1.200 × 600 mm" for one lying flat. */
function sizeText(p: PanelDraft): string {
  const w = Math.hypot(...p.u);
  const h = Math.hypot(...p.v);
  const uUp = Math.abs(p.u[1]) / (w || 1);
  const vUp = Math.abs(p.v[1]) / (h || 1);
  if (Math.max(uUp, vUp) < 0.7) return tr("{0} × {1} mm", toUnit(Math.max(w, h)), toUnit(Math.min(w, h)));
  const [across, up] = vUp >= uUp ? [w, h] : [h, w];
  return tr("širina {0} × visina {1} mm", toUnit(across), toUnit(up));
}

/** One of the fields a clicked point may mean. */
export interface FillField {
  label: string;
  note: string;
  plan: FillPlan;
  count: number;
}

/** The material and placement last used, offered again for the next panel. */
let lastMaterial = "LIM_2_1000x2000";
let lastPlace: { lying: PanelPlace; standing: PanelPlace } = { lying: "over+", standing: "inside0" };

function rememberFill(material: string, lying: boolean, place: PanelPlace) {
  lastMaterial = material;
  lastPlace = lying ? { ...lastPlace, lying: place } : { ...lastPlace, standing: place };
}

/**
 * A plate filling a frame: over the bars (a floor, a shelf) or into the opening between them
 * (a sheet in a gate), in a chosen material. Shows the plate's size and the sheets it takes. With
 * `editing` it changes an existing plate, starting from its own settings.
 */
export function FillDialog({
  plan: firstPlan,
  count: firstCount,
  fields,
  fromClick,
  initialLabel,
  editing,
  onClose,
  onSubmit,
}: {
  plan: FillPlan;
  /** How many bars the field is taken from. */
  count: number;
  /** Other fields to choose from around a clicked point (the whole frame opening, the gap between bars); the first is the default. */
  fields?: FillField[];
  /** The field was found around a clicked point, not from selected bars. */
  fromClick?: boolean;
  initialLabel: string;
  /** The plate being changed, or none for a new one. */
  editing?: { place: PanelPlace; material: string; inset: number };
  onClose: () => void;
  onSubmit: (panel: PanelDraft) => void;
}) {
  const [field, setField] = useState(0);
  const { plan, count } = fields?.[field] ?? { plan: firstPlan, count: firstCount };
  // A plate lying flat (floor, shelf) usually goes on top; a standing one (gate, side) into the opening.
  const lying = Math.abs(plan.n[1]) > 0.7;
  const [place, setPlace] = useState<PanelPlace>(editing?.place ?? (lying ? lastPlace.lying : lastPlace.standing));
  const [material, setMaterial] = useState(editing?.material ?? lastMaterial);
  const [insetText, setInsetText] = useState(inputLength(editing?.inset ?? 0));
  const [label, setLabel] = useState(initialLabel);

  const plus = sideWord(plan.n);
  const minus = sideWord([-plan.n[0], -plan.n[1], -plan.n[2]]);
  const places: { key: PanelPlace; label: string; note: string }[] = [
    {
      key: "over+",
      label: tr("Preko šipki, sa strane: {0}", plus),
      note: lying ? tr("Pod ili polica: ploča leži na šipkama do spoljnih ivica.") : tr("Obloga preko rama, do spoljnih ivica."),
    },
    { key: "over-", label: tr("Preko šipki, sa strane: {0}", minus), note: tr("Ploča je sa druge strane rama, do spoljnih ivica.") },
    { key: "inside0", label: tr("U otvoru, u sredini"), note: tr("Ispuna između šipki, na sredini njihove debljine.") },
    { key: "inside+", label: tr("U otvoru, uz stranu: {0}", plus), note: tr("Ispuna između šipki, poravnata sa njihovom ivicom.") },
    { key: "inside-", label: tr("U otvoru, uz stranu: {0}", minus), note: tr("Ispuna između šipki, poravnata sa njihovom ivicom.") },
  ];

  const inset = insetText.trim() ? (parseLength(insetText) ?? NaN) : 0;
  const insetOk = Number.isFinite(inset) && Math.abs(inset) <= 500;
  const result = insetOk ? plan.build(place, material, inset) : { error: tr("Upiši odstojanje u milimetrima.") };
  const panel = "error" in result ? null : { ...result, label: label.trim() || initialLabel };
  const size = panel && panelSize(panel);
  const mat = panelMaterial(material);
  const buy = panel ? panelPurchases([panel])[0] : null;

  function submit() {
    if (!panel) return;
    rememberFill(material, lying, place);
    onSubmit(panel);
  }

  return (
    <Modal label={editing ? tr("Izmeni ploču") : tr("Ispuni polje")} className="max-w-lg" onClose={onClose} onSubmit={submit}>
      <h2 className="card-title">{editing ? tr("Izmeni ploču") : tr("Ispuni polje pločom")}</h2>
      <p className="-mt-2 mb-3 text-xs text-steel-400">
        {editing
          ? tr("Ploča leži na {0} {1}; mera se računa ponovo od njih.", count, plural(count, "šipki", "šipke", "šipki"))
          : fromClick
            ? tr("Polje oko kliknute tačke, između {0} {1}.", count, plural(count, "šipke", "šipke", "šipki"))
            : tr("Polje je uzeto od {0} {1}.", count, plural(count, "izabrane šipke", "izabrane šipke", "izabranih šipki"))}
      </p>

      {fields && fields.length > 1 && (
        <div className="mb-3">
          <div className="label">{tr("Koje polje")}</div>
          <div className="grid gap-1.5">
            {fields.map((f, k) => (
              <label
                key={k}
                className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm ${k === field ? "border-spark-500 bg-spark-500/10" : "border-steel-700 hover:border-steel-500"}`}
              >
                <input type="radio" name="fill-field" className="mt-1 accent-spark-500" checked={k === field} onChange={() => setField(k)} />
                <span>
                  <span className="text-steel-100">{f.label}</span>
                  <span className="block text-xs text-steel-400">{f.note}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="fill-material">
            {tr("Materijal")}
          </label>
          <select id="fill-material" className="input" value={material} onChange={(e) => setMaterial(e.target.value)}>
            {PANEL_MATERIALS.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="fill-label">
            {tr("Naziv")}
          </label>
          <input id="fill-label" className="input" maxLength={MAX_LABEL} value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
      </div>

      <div className="mt-3 label">{tr("Gde ide ploča")}</div>
      <div className="space-y-1">
        {places.map((o) => (
          <label
            key={o.key}
            className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
              place === o.key ? "border-spark-500 bg-spark-500/10" : "border-steel-700 hover:border-steel-500"
            }`}
          >
            <input type="radio" name="fill-place" className="mt-1 accent-spark-500" checked={place === o.key} onChange={() => setPlace(o.key)} />
            <span>
              <span className="text-steel-100">{o.label}</span>
              <span className="block text-xs text-steel-400">{o.note}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="mt-3 flex items-end gap-3">
        <div className="w-36">
          <label className="label" htmlFor="fill-inset" title={tr("Pozitivno uvlači ivice ploče, negativno ih izvlači preko šipki")}>
            {tr("Uvuci ivice za")}
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="fill-inset"
              className="input text-right font-mono"
              inputMode="decimal"
              value={insetText}
              onChange={(e) => setInsetText(e.target.value)}
            />
            <span className="text-xs text-steel-400">{tr("mm")}</span>
          </div>
        </div>
        <p className="pb-1.5 text-xs text-steel-400">{tr("Npr. 2 mm zazora za ispunu, ili −{0} da ploča viri preko rama.", exampleLength(20))}</p>
      </div>

      <div className={`mt-3 rounded-md px-3 py-2 text-sm ${panel ? "bg-steel-850 text-steel-200" : "bg-red-950/40 text-red-300"}`}>
        {"error" in result ? (
          result.error
        ) : size && buy ? (
          <>
            {tr("Ploča")} <b className="font-mono">{sizeText(panel!)}</b>
            {tr(
              ", {0} m², oko {1} kg. {2}",
              number(size.areaM2, 2),
              number(size.areaM2 * mat.kgPerM2, 1),
              mat.sheet
                ? buy.quantity > 0
                  ? tr(
                      "Treba {0} {1} {2}×{3}{4}.",
                      buy.quantity,
                      plural(buy.quantity, "tabla", "table", "tabli"),
                      toUnit(mat.sheet[0]),
                      toUnit(mat.sheet[1]),
                      buy.cutM2 > 0 ? ` ${tr("i komad od {0} m²", number(buy.cutM2, 2))}` : "",
                    )
                  : tr("Manje od pola table: računa se {0} m² (iz ostatka ili kupljenog komada).", number(buy.cutM2, 2))
                : tr("Kupuje se {0} m².", number(buy.quantity, 1)),
            )}
          </>
        ) : null}
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!panel}>
          {editing ? tr("Primeni") : tr("Ispuni")}
        </button>
      </div>
    </Modal>
  );
}
