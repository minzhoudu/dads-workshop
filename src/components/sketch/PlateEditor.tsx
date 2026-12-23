"use client";

import { tr } from "@/lib/i18n";
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { number, plural, toUnit } from "@/lib/format";
import { MAX_LABEL, MAX_PLATE_HOLES } from "@/lib/limits";
import { PANEL_MATERIALS, panelMaterial } from "@/lib/panels";
import { cutArea, cutPoints, fitCut, holesSummary, patternHoles, rectCut, resizeCut, type HolePattern, type HolePatternInput } from "@/lib/plates";
import type { PlatePlace } from "@/lib/sketch/platePlaces";
import type { PanelDraft, PlateCut, PlatePoint, Vec3 } from "@/lib/types";
import { PlateDrawing } from "./PlateDrawing";

type Corner = "sharp" | "bevel" | "round";

const PATTERNS: { key: HolePattern; label: string }[] = [
  {
    key: "corners",
    get label() {
      return tr("4 u uglovima");
    },
  },
  {
    key: "centre",
    get label() {
      return tr("Jedna u sredini");
    },
  },
  {
    key: "row",
    get label() {
      return tr("Red rupa");
    },
  },
  {
    key: "circle",
    get label() {
      return tr("Na krugu");
    },
  },
];

const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:opacity-40";
const tab = (on: boolean) =>
  `rounded-md px-3 py-1.5 text-xs font-semibold ${on ? "bg-spark-500 text-steel-950" : "bg-steel-800 text-steel-300 hover:text-steel-100"}`;
const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const cornerKind = (p: PlatePoint): Corner => (p.r ? "round" : p.c ? "bevel" : "sharp");
const withCorner = (p: PlatePoint, kind: Corner, size: number): PlatePoint => {
  const rest: PlatePoint = { x: p.x, y: p.y };
  return kind === "round" ? { ...rest, r: size } : kind === "bevel" ? { ...rest, c: size } : rest;
};

/** Whether the cut is just the full rectangle: no holes, no rounded or moved corners. */
function isPlain(cut: PlateCut, w: number, h: number): boolean {
  if (cut.shape !== "poly" || cut.holes.length) return false;
  const pts = cutPoints(cut, w, h);
  const box = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  return pts.length === 4 && pts.every((p, i) => !p.r && !p.c && Math.abs(p.x - box[i][0]) < 0.05 && Math.abs(p.y - box[i][1]) < 0.05);
}

/**
 * The sheet-metal part editor: a plate cut to a shape (rectangle or circle, corners rounded or
 * bevelled, corners dragged anywhere) with holes, drawn flat with its dimensions. "Gotovo" puts it
 * into the drawing: a new one at the chosen place, a changed one centred where it was.
 */
export function PlateEditor({
  initial,
  places,
  onSubmit,
  onClose,
}: {
  initial: PanelDraft;
  /** For a new plate: where it can go (the first is chosen at the start). */
  places?: PlatePlace[];
  onSubmit: (panel: PanelDraft) => void;
  onClose: () => void;
}) {
  const w0 = r1(len(initial.u));
  const h0 = r1(len(initial.v));
  const [label, setLabel] = useState(initial.label);
  const [material, setMaterial] = useState(initial.material);
  const [size, setSize] = useState({ w: w0, h: h0 });
  const [cut, setCut] = useState<PlateCut>(initial.cut ?? rectCut(w0, h0));
  const [selCorner, setSelCorner] = useState<number | null>(null);
  const [selHole, setSelHole] = useState<number | null>(null);
  const [place, setPlace] = useState(places?.[0]?.key ?? "");
  const [cornerSize, setCornerSize] = useState(10);
  const [holes, setHoles] = useState<HolePatternInput>({
    pattern: "corners",
    d: 13,
    margin: 25,
    count: 3,
    along: "x",
    at: Math.round(h0 / 2),
    pcd: Math.round(Math.min(w0, h0) * 0.6),
  });
  const [drag, setDrag] = useState<{ kind: "corner" | "hole"; i: number; frame: { w: number; h: number } } | null>(null);
  const [live, setLive] = useState<{ x: number; y: number; text: string } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const { w, h } = size;
  const mat = panelMaterial(material);
  const known = PANEL_MATERIALS.some((m) => m.code === material);
  const areaM2 = cutArea(cut, w, h) / 1e6;
  const poly = cut.shape === "poly";
  const points = poly ? cutPoints(cut, w, h) : [];
  const corner = selCorner !== null && points[selCorner] ? points[selCorner] : null;
  const shownKind: Corner = corner
    ? cornerKind(corner)
    : points.length && points.every((p) => cornerKind(p) === cornerKind(points[0]))
      ? cornerKind(points[0])
      : "sharp";
  const fit = mat.sheet
    ? Math.max(Math.floor(mat.sheet[0] / w) * Math.floor(mat.sheet[1] / h), Math.floor(mat.sheet[0] / h) * Math.floor(mat.sheet[1] / w))
    : 0;

  /** The plate point under the pointer, mm (y up). */
  function toPlate(e: { clientX: number; clientY: number }): [number, number] {
    const ctm = svg.current?.getScreenCTM();
    if (!ctm) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return [p.x, -p.y];
  }

  function setPoints(next: PlatePoint[]) {
    setCut((c) => ({ ...c, points: next }));
  }

  /** After corners moved: the box back at 0, the plate's size from it, holes kept with the outline. */
  function refit(c: PlateCut) {
    const f = fitCut(c, w, h);
    setCut(f.cut);
    setSize({ w: f.w, h: f.h });
  }

  function setW(v: number) {
    if (v < 1) return;
    if (cut.shape === "circle") {
      setCut(resizeCut(cut, w, h, v, v));
      setSize({ w: v, h: v });
    } else {
      setCut(resizeCut(cut, w, h, v, h));
      setSize({ w: v, h });
    }
  }
  function setH(v: number) {
    if (v < 1 || cut.shape === "circle") return;
    setCut(resizeCut(cut, w, h, w, v));
    setSize({ w, h: v });
  }

  function makeShape(shape: "rect" | "circle") {
    setSelCorner(null);
    if (shape === "circle") {
      const d = Math.max(w, h);
      setSize({ w: d, h: d });
      setCut({ shape: "circle", holes: cut.holes });
    } else {
      setCut(rectCut(w, h, {}, cut.holes));
    }
  }

  /** The corner treatment for the selected corner, or every corner when none is selected. */
  function applyCorner(kind: Corner, s: number) {
    if (!poly) return;
    setPoints(points.map((p, i) => (selCorner === null || selCorner === i ? withCorner(p, kind, s) : p)));
  }

  function removeCorner() {
    if (selCorner === null || points.length <= 3) return;
    refit({ ...cut, points: points.filter((_, i) => i !== selCorner) });
    setSelCorner(null);
  }

  function addHoles() {
    setCut((c) => ({ ...c, holes: [...c.holes, ...patternHoles(w, h, holes)] }));
  }

  function changeHole(k: number, patch: Partial<{ x: number; y: number; d: number }>) {
    setCut((c) => ({ ...c, holes: c.holes.map((x, j) => (j === k ? { ...x, ...patch } : x)) }));
  }

  function removeHole(k: number) {
    setCut((c) => ({ ...c, holes: c.holes.filter((_, j) => j !== k) }));
    setSelHole(null);
  }

  // ---- dragging corners and holes on the drawing ----
  function start(kind: "corner" | "hole", i: number, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (kind === "corner") {
      setSelCorner(i);
      setSelHole(null);
    } else {
      setSelHole(i);
      setSelCorner(null);
    }
    setDrag({ kind, i, frame: { w, h } });
  }

  function move(e: ReactPointerEvent) {
    if (!drag) return;
    const step = e.altKey ? 1 : 5;
    const [x0, y0] = toPlate(e);
    const x = Math.round(x0 / step) * step;
    const y = Math.round(y0 / step) * step;
    setLive({ x, y, text: `${toUnit(x)} ; ${toUnit(y)}` });
    if (drag.kind === "corner") setPoints(points.map((p, i) => (i === drag.i ? { ...p, x, y } : p)));
    else changeHole(drag.i, { x: Math.min(Math.max(x, 0), w), y: Math.min(Math.max(y, 0), h) });
  }

  function end() {
    if (!drag) return;
    if (drag.kind === "corner") refit(cut);
    setDrag(null);
    setLive(null);
  }

  function addCorner(i: number, x: number, y: number) {
    if (!poly) return;
    const next = [...points.slice(0, i + 1), { x: r1(x), y: r1(y) }, ...points.slice(i + 1)];
    setPoints(next);
    setSelCorner(i + 1);
  }

  function submit() {
    const plain = isPlain(cut, w, h);
    const base: PanelDraft = { ...initial, label: label.trim() || initial.label, material };
    const chosen = places?.find((p) => p.key === place);
    let frame: Pick<PanelDraft, "origin" | "u" | "v" | "side">;
    if (chosen) frame = chosen.frame(w, h);
    else {
      // A changed plate stays centred where it was.
      const e1 = unit(initial.u);
      const e2 = unit(initial.v);
      const c: Vec3 = [0, 1, 2].map((k) => initial.origin[k] + (initial.u[k] + initial.v[k]) / 2) as Vec3;
      frame = {
        origin: [0, 1, 2].map((k) => r1(c[k] - (e1[k] * w) / 2 - (e2[k] * h) / 2)) as Vec3,
        u: e1.map((x) => r1(x * w)) as Vec3,
        v: e2.map((x) => r1(x * h)) as Vec3,
        side: initial.side,
      };
    }
    const out: PanelDraft = { ...base, ...frame };
    // A plate placed here keeps its shape (it is moved, not stretched with bars); only a plate made
    // in a frame (a click in an opening with the plate tool) and left a plain rectangle goes on stretching with its frame.
    if (plain && !places && !initial.cut) delete out.cut;
    else out.cut = cut;
    onSubmit(out);
  }

  return (
    <Modal
      label={tr("Limeni deo")}
      className="max-w-6xl"
      onClose={onClose}
      onKeyDown={(e) => {
        const field = (e.target as Element).closest("input, select, textarea");
        if (!field && (e.key === "Delete" || e.key === "Backspace")) {
          if (selHole !== null) removeHole(selHole);
          else if (selCorner !== null) removeCorner();
        }
      }}
    >
      <h2 className="card-title">{tr("Limeni deo{0}", label ? ` · ${label}` : "")}</h2>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* the drawing */}
        <div>
          <div className="rounded-lg border border-steel-700 bg-[#0d1b2a]" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
            <PlateDrawing
              cut={cut}
              w={w}
              h={h}
              mode="edit"
              svgRef={svg}
              frame={drag?.frame}
              className="h-[46vh] w-full select-none lg:h-[60vh]"
              selCorner={selCorner}
              selHole={selHole}
              onCornerDown={poly ? (i, e) => start("corner", i, e) : undefined}
              onHoleDown={(k, e) => start("hole", k, e)}
              onEdgeDouble={poly ? addCorner : undefined}
              live={live}
            />
          </div>
          <p className="mt-1.5 text-xs text-steel-400">
            {tr(
              "Vuci temena i rupe mišem (lepi se na 5 mm, sa Alt na 1 mm). Dupli klik na ivicu dodaje teme, klik na teme ga bira, Delete briše izabrano teme ili rupu.",
            )}
          </p>
        </div>

        {/* the form */}
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1 lg:col-span-2">
              <label className="label" htmlFor="plate-label">
                {tr("Naziv")}
              </label>
              <input
                id="plate-label"
                className="input"
                maxLength={MAX_LABEL}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={tr("npr. Ankerska ploča")}
              />
            </div>
            <div className="col-span-2 sm:col-span-1 lg:col-span-2">
              <label className="label" htmlFor="plate-material">
                {tr("Materijal")}
              </label>
              <select id="plate-material" className="input" value={material} onChange={(e) => setMaterial(e.target.value)}>
                {!known && <option value={material}>{mat.label}</option>}
                {PANEL_MATERIALS.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <section>
            <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-spark-400">{tr("Oblik")}</div>
            <div className="mb-2 flex gap-2">
              <button className={tab(poly)} onClick={() => makeShape("rect")}>
                {tr("▭ Pravougaonik")}
              </button>
              <button className={tab(!poly)} onClick={() => makeShape("circle")}>
                {tr("◯ Krug")}
              </button>
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="block w-28">
                <span className="label">{poly ? tr("Širina") : tr("Prečnik")}</span>
                <NumberField late label={poly ? tr("Širina") : tr("Prečnik")} value={w} min={1} max={6000} unit="mm" onChange={setW} />
              </label>
              {poly && (
                <label className="block w-28">
                  <span className="label">{tr("Visina")}</span>
                  <NumberField late label={tr("Visina")} value={h} min={1} max={6000} unit="mm" onChange={setH} />
                </label>
              )}
            </div>
            {poly && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="label">{corner ? tr("Izabrano teme ({0})", (selCorner ?? 0) + 1) : tr("Svi uglovi")}</span>
                  <select className="input" value={shownKind} onChange={(e) => applyCorner(e.target.value as Corner, cornerSize)}>
                    <option value="sharp">{tr("Oštri")}</option>
                    <option value="bevel">{tr("Zarubljeni (45°)")}</option>
                    <option value="round">{tr("Zaobljeni")}</option>
                  </select>
                </label>
                {shownKind !== "sharp" && (
                  <label className="block w-24">
                    <span className="label">{shownKind === "round" ? tr("Poluprečnik") : tr("Zarub")}</span>
                    <NumberField
                      value={corner ? (corner.r ?? corner.c ?? cornerSize) : (points[0]?.r ?? points[0]?.c ?? cornerSize)}
                      min={0.5}
                      max={2000}
                      unit="mm"
                      onChange={(v) => {
                        setCornerSize(v);
                        applyCorner(shownKind, v);
                      }}
                    />
                  </label>
                )}
                {corner && (
                  <>
                    <button className={btn} onClick={removeCorner} disabled={points.length <= 3}>
                      {tr("Ukloni teme")}
                    </button>
                    <button className={btn} onClick={() => setSelCorner(null)}>
                      {tr("Svi uglovi")}
                    </button>
                  </>
                )}
              </div>
            )}
          </section>

          <section>
            <div className="mb-1.5 flex items-baseline gap-2">
              <div className="text-xs font-bold uppercase tracking-wide text-spark-400">{tr("Rupe")}</div>
              <div className="text-xs text-steel-400">{cut.holes.length ? holesSummary(cut.holes) : tr("nema")}</div>
              {cut.holes.length > 0 && (
                <button className="ml-auto text-xs text-red-300 hover:underline" onClick={() => (setCut({ ...cut, holes: [] }), setSelHole(null))}>
                  {tr("Ukloni sve")}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="label">{tr("Raspored")}</span>
                <select className="input" value={holes.pattern} onChange={(e) => setHoles({ ...holes, pattern: e.target.value as HolePattern })}>
                  {PATTERNS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block w-20">
                <span className="label">{tr("Prečnik")}</span>
                <NumberField value={holes.d} min={1} max={500} unit="Ø" onChange={(d) => setHoles({ ...holes, d })} />
              </label>
              {(holes.pattern === "corners" || holes.pattern === "row") && (
                <label className="block w-24">
                  <span className="label">{tr("Od ivice")}</span>
                  <NumberField value={holes.margin} min={0} max={3000} unit="mm" onChange={(margin) => setHoles({ ...holes, margin })} />
                </label>
              )}
              {(holes.pattern === "row" || holes.pattern === "circle") && (
                <label className="block w-20">
                  <span className="label">{tr("Broj")}</span>
                  <NumberField value={holes.count} min={1} max={100} onChange={(v) => setHoles({ ...holes, count: Math.round(v) })} />
                </label>
              )}
              {holes.pattern === "row" && (
                <>
                  <label className="block">
                    <span className="label">{tr("Pravac")}</span>
                    <select className="input" value={holes.along} onChange={(e) => setHoles({ ...holes, along: e.target.value as "x" | "y" })}>
                      <option value="x">{tr("po širini")}</option>
                      <option value="y">{tr("po visini")}</option>
                    </select>
                  </label>
                  <label className="block w-24">
                    <span className="label">{holes.along === "x" ? tr("Od donje ivice") : tr("Od leve ivice")}</span>
                    <NumberField value={holes.at} min={0} max={6000} unit="mm" onChange={(at) => setHoles({ ...holes, at })} />
                  </label>
                </>
              )}
              {holes.pattern === "circle" && (
                <label className="block w-24">
                  <span className="label">{tr("Krug rupa")}</span>
                  <NumberField value={holes.pcd} min={1} max={6000} unit="Ø" onChange={(pcd) => setHoles({ ...holes, pcd })} />
                </label>
              )}
              <button
                className={btn}
                onClick={addHoles}
                disabled={cut.holes.length + patternHoles(w, h, holes).length > MAX_PLATE_HOLES}
                title={tr("Najviše {0} rupa u ploči", MAX_PLATE_HOLES)}
              >
                {tr("+ Dodaj")}
              </button>
            </div>
            {cut.holes.length > 0 && (
              <div className="mt-2 max-h-44 overflow-y-auto rounded-md border border-steel-800">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-steel-900 text-steel-400">
                    <tr>
                      <th className="px-2 py-1 text-left font-normal">#</th>
                      <th className="px-1 py-1 text-left font-normal">{tr("Od leve")}</th>
                      <th className="px-1 py-1 text-left font-normal">{tr("Od dole")}</th>
                      <th className="px-1 py-1 text-left font-normal">{tr("Ø")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cut.holes.map((x, k) => (
                      <tr key={k} className={selHole === k ? "bg-spark-500/15" : ""} onClick={() => (setSelHole(k), setSelCorner(null))}>
                        <td className="px-2 text-steel-400">{k + 1}</td>
                        <td className="w-24 px-1 py-0.5">
                          <NumberField label={tr("Rupa {0}, od leve", k + 1)} value={x.x} min={0} max={w} onChange={(v) => changeHole(k, { x: v })} />
                        </td>
                        <td className="w-24 px-1 py-0.5">
                          <NumberField label={tr("Rupa {0}, od dole", k + 1)} value={x.y} min={0} max={h} onChange={(v) => changeHole(k, { y: v })} />
                        </td>
                        <td className="w-20 px-1 py-0.5">
                          <NumberField label={tr("Rupa {0}, prečnik", k + 1)} value={x.d} min={1} max={500} onChange={(v) => changeHole(k, { d: v })} />
                        </td>
                        <td className="px-1">
                          <button
                            className="rounded px-1.5 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                            title={tr("Ukloni rupu")}
                            onClick={() => removeHole(k)}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {places && places.length > 0 && (
            <label className="block">
              <span className="label">{tr("Postavi")}</span>
              <select className="input" value={place} onChange={(e) => setPlace(e.target.value)}>
                {places.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="rounded-md bg-steel-950/60 px-3 py-2 text-xs leading-relaxed text-steel-300">
            <b className="text-steel-100">{tr("{0} × {1} mm", toUnit(w), toUnit(h))}</b> {tr("· {0} · {1} m² ·", mat.label, number(areaM2, 3))}{" "}
            <b className="text-steel-100">{tr("{0} kg", number(areaM2 * mat.kgPerM2, 2))}</b>
            {mat.sheet && fit > 0 && (
              <div>{tr("Iz table {0}×{1} izlazi do {2} {3}.", toUnit(mat.sheet[0]), toUnit(mat.sheet[1]), fit, plural(fit, "komad", "komada", "komada"))}</div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button className="btn btn-primary" onClick={submit}>
          {places ? tr("Postavi") : tr("Gotovo")}
        </button>
      </div>
    </Modal>
  );
}
