"use client";

import { useState } from "react";
import { number, plural } from "@/lib/format";
import { PANEL_MATERIALS, panelMaterial, panelPurchases, panelSize, sideWord, type FillPlan, type PanelPlace } from "@/lib/panels";
import type { PanelDraft } from "@/lib/types";

/** "širina 940 × visina 1.000 mm" for a standing plate, "1.200 × 600 mm" for one lying flat. */
function sizeText(p: PanelDraft): string {
  const w = Math.hypot(...p.u);
  const h = Math.hypot(...p.v);
  const uUp = Math.abs(p.u[1]) / (w || 1);
  const vUp = Math.abs(p.v[1]) / (h || 1);
  if (Math.max(uUp, vUp) < 0.7) return `${number(Math.round(Math.max(w, h)))} × ${number(Math.round(Math.min(w, h)))} mm`;
  const [across, up] = vUp >= uUp ? [w, h] : [h, w];
  return `širina ${number(Math.round(across))} × visina ${number(Math.round(up))} mm`;
}

/** The material and placement last used, offered again for the next panel. */
let lastMaterial = "LIM_2_1000x2000";
let lastPlace: { lying: PanelPlace; standing: PanelPlace } = { lying: "over+", standing: "inside0" };

function rememberFill(material: string, lying: boolean, place: PanelPlace) {
  lastMaterial = material;
  lastPlace = lying ? { ...lastPlace, lying: place } : { ...lastPlace, standing: place };
}

/**
 * "Ispuni polje": a plate over the selected bars (a floor, a shelf) or into the opening between them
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
  /** Other fields to choose from around the clicked point (the whole frame opening, the gap between bars); the first is the default. */
  fields?: { label: string; note: string; plan: FillPlan; count: number }[];
  /** The field was found around a clicked point, not from selected bars. */
  fromClick?: boolean;
  initialLabel: string;
  /** The plate being changed, or none for a new one. */
  editing?: { place: PanelPlace; material: string; inset: number };
  onClose: () => void;
  onSubmit: (panel: PanelDraft) => void;
}) {
  const [field, setField] = useState(0);
  const plan = fields?.[field]?.plan ?? firstPlan;
  const count = fields?.[field]?.count ?? firstCount;
  // A plate lying flat (floor, shelf) usually goes on top; a standing one (gate, side) into the opening.
  const lying = Math.abs(plan.n[1]) > 0.7;
  const [place, setPlace] = useState<PanelPlace>(editing?.place ?? (lying ? lastPlace.lying : lastPlace.standing));
  const [material, setMaterial] = useState(editing?.material ?? lastMaterial);
  const [insetText, setInsetText] = useState(String(editing?.inset ?? 0));
  const [label, setLabel] = useState(initialLabel);

  const plus = sideWord(plan.n);
  const minus = sideWord([-plan.n[0], -plan.n[1], -plan.n[2]]);
  const places: { key: PanelPlace; label: string; note: string }[] = [
    { key: "over+", label: `Preko šipki, sa strane: ${plus}`, note: lying ? "Pod ili polica: ploča leži na šipkama do spoljnih ivica." : "Obloga preko rama, do spoljnih ivica." },
    { key: "over-", label: `Preko šipki, sa strane: ${minus}`, note: "Ploča je sa druge strane rama, do spoljnih ivica." },
    { key: "inside0", label: "U otvoru, u sredini", note: "Ispuna između šipki, na sredini njihove debljine." },
    { key: "inside+", label: `U otvoru, uz stranu: ${plus}`, note: "Ispuna između šipki, poravnata sa njihovom ivicom." },
    { key: "inside-", label: `U otvoru, uz stranu: ${minus}`, note: "Ispuna između šipki, poravnata sa njihovom ivicom." },
  ];

  const inset = Number(insetText.replace(",", ".").trim() || "0");
  const insetOk = Number.isFinite(inset) && Math.abs(inset) <= 500;
  const result = insetOk ? plan.build(place, material, inset) : { error: "Upiši odstojanje u milimetrima." };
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "SELECT") submit();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={editing ? "Izmeni ploču" : "Ispuni polje"} className="card max-h-[90vh] w-full max-w-lg overflow-y-auto shadow-2xl">
        <h2 className="card-title">{editing ? "Izmeni ploču" : "Ispuni polje pločom"}</h2>
        <p className="-mt-2 mb-3 text-xs text-steel-400">
          {editing
            ? `Ploča leži na ${count} ${plural(count, "šipki", "šipke", "šipki")}; mera se računa ponovo od njih.`
            : fromClick
              ? `Polje oko kliknute tačke, između ${count} ${plural(count, "šipke", "šipke", "šipki")}.`
              : `Polje je uzeto od ${count} ${plural(count, "izabrane šipke", "izabrane šipke", "izabranih šipki")}.`}
        </p>

        {fields && fields.length > 1 && (
          <div className="mb-3">
            <div className="label">Koje polje</div>
            <div className="grid gap-1.5">
              {fields.map((f, k) => (
                <label
                  key={k}
                  className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${k === field ? "border-spark-500 bg-spark-500/10" : "border-steel-700 hover:border-steel-500"}`}
                >
                  <input type="radio" name="fill-field" className="mt-1" checked={k === field} onChange={() => setField(k)} />
                  <span>
                    <span className="font-semibold text-steel-100">{f.label}</span>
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
              Materijal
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
              Naziv
            </label>
            <input id="fill-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
        </div>

        <div className="mt-3 label">Gde ide ploča</div>
        <div className="space-y-1">
          {places.map((o) => (
            <label
              key={o.key}
              className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                place === o.key ? "border-spark-500 bg-spark-500/10" : "border-steel-700 hover:border-steel-500"
              }`}
            >
              <input type="radio" className="mt-1 accent-spark-500" checked={place === o.key} onChange={() => setPlace(o.key)} />
              <span>
                <span className="text-steel-100">{o.label}</span>
                <span className="block text-xs text-steel-400">{o.note}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="mt-3 flex items-end gap-3">
          <div className="w-36">
            <label className="label" htmlFor="fill-inset" title="Pozitivno uvlači ivice ploče, negativno ih izvlači preko šipki">
              Uvuci ivice za
            </label>
            <div className="flex items-center gap-1.5">
              <input id="fill-inset" className="input text-right font-mono" inputMode="decimal" value={insetText} onChange={(e) => setInsetText(e.target.value)} />
              <span className="text-xs text-steel-400">mm</span>
            </div>
          </div>
          <p className="pb-1.5 text-xs text-steel-400">Npr. 2 mm zazora za ispunu, ili −20 da ploča viri preko rama.</p>
        </div>

        <div className={`mt-3 rounded-md px-3 py-2 text-sm ${panel ? "bg-steel-850 text-steel-200" : "bg-red-950/40 text-red-300"}`}>
          {"error" in result ? (
            result.error
          ) : size && buy ? (
            <>
              Ploča <b className="font-mono">{sizeText(panel!)}</b>, {number(size.areaM2, 2)} m², oko {number(size.areaM2 * mat.kgPerM2, 1)} kg.{" "}
              {mat.sheet
                ? buy.quantity > 0
                  ? `Treba ${buy.quantity} ${plural(buy.quantity, "tabla", "table", "tabli")} ${number(mat.sheet[0])}×${number(mat.sheet[1])}${buy.cutM2 > 0 ? ` i komad od ${number(buy.cutM2, 2)} m²` : ""}.`
                  : `Manje od pola table: računa se ${number(buy.cutM2, 2)} m² (iz ostatka ili kupljenog komada).`
                : `Kupuje se ${number(buy.quantity, 1)} m².`}
            </>
          ) : null}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>
            Otkaži
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={!panel}>
            {editing ? "Primeni" : "Ispuni"}
          </button>
        </div>
      </div>
    </div>
  );
}
