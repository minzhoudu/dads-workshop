"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useWorkspaceServer } from "@/components/workspace/server";
import { useModal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { reach } from "@/lib/reach";
import { recall3D } from "@/lib/sketch/viewState";
import type { Vec3 } from "@/lib/types";
import { renderModelImage } from "@/lib/viewer3d/snapshot";
import { CostingSheet, QuoteSheet, ShopSheet, type Business, type ModelImage, type QuoteOptions, type SheetData, type ShopOptions } from "./sheets";

export type PrintKind = "shop" | "quote" | "costing";

/**
 * Prepares a printed sheet: options on the left, a preview on the right, and the browser's own print
 * dialog, where "Save as PDF" turns it into a file to send. The sheet is also rendered straight into
 * <body>, and print CSS hides everything else, so the page itself is never re-laid out for paper.
 */
export function PrintDialog({
  data,
  initialKind,
  quoteNo,
  description,
  business: savedBusiness,
  scene,
  onClose,
}: {
  data: SheetData;
  /** The project's key in the remembered 3D view, so the picture is taken from the user's own angle. */
  scene: string;
  initialKind: PrintKind;
  quoteNo: string | null;
  description: string;
  business: Business;
  onClose: () => void;
}) {
  const { saveBusinessInfo } = useWorkspaceServer();
  const [kind, setKind] = useState<PrintKind>(initialKind);
  const [shop, setShop] = useState<ShopOptions>({ drawing: true, assemblies: true, plan: true, model: false });
  const [quote, setQuote] = useState<QuoteOptions>({
    quoteNo,
    business: savedBusiness,
    description,
    validDays: 15,
    leadTime: "",
    customerNote: "",
    priceMode: "split",
    drawing: true,
    model: true,
  });
  const [image, setImage] = useState<ModelImage>(null);
  const wantImage = kind === "shop" ? shop.model : kind === "quote" ? quote.model : false;

  // The picture is drawn once, on first need, after the dialog has shown its "making it" placeholder.
  useEffect(() => {
    if (!wantImage || image !== null) return;
    const timer = setTimeout(() => {
      const cam = recall3D(scene)?.camera;
      const from: Vec3 | null = cam ? [cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]] : null;
      let url: string | null = null;
      try {
        url = renderModelImage(data.members, data.profiles, { width: 1600, height: 1000, from, panels: data.panels });
      } catch {
        url = null;
      }
      setImage(url ?? "none");
    }, 30);
    return () => clearTimeout(timer);
  }, [wantImage, image, scene, data.members, data.panels, data.profiles]);
  const [infoSaved, setInfoSaved] = useState(savedBusiness);
  const [infoState, setInfoState] = useState<"idle" | "saved" | "error">("idle");
  const [saving, startSaving] = useTransition();

  function saveInfo() {
    const next = quote.business;
    if (next.name === infoSaved.name && next.details === infoSaved.details) return;
    startSaving(async () => {
      const r = await reach(() => saveBusinessInfo(next));
      if ("error" in r) setInfoState("error");
      else {
        setInfoSaved(next);
        setInfoState("saved");
      }
    });
  }
  const setBusiness = (patch: Partial<Business>) => {
    setQuote({ ...quote, business: { ...quote.business, ...patch } });
    setInfoState("idle");
  };

  /** Closing keeps workshop details typed but not yet saved (Escape closes without leaving the field). */
  function close() {
    saveInfo();
    onClose();
  }

  const { card, onKeyDown } = useModal<HTMLDivElement>(close);

  const sheet =
    kind === "shop" ? (
      <ShopSheet data={data} options={shop} image={image} />
    ) : kind === "quote" ? (
      <QuoteSheet data={data} options={quote} image={image} />
    ) : (
      <CostingSheet data={data} />
    );
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm text-steel-200">
      <input type="checkbox" className="h-4 w-4 accent-spark-500" checked={value} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <>
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-2 sm:p-4"
        onPointerDown={(e) => e.target === e.currentTarget && close()}
        onKeyDown={onKeyDown}
      >
        <div
          ref={card}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={tr("Štampa i PDF")}
          className="card outline-none mx-auto max-w-6xl !bg-steel-900 p-3 shadow-2xl sm:p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
              {(
                [
                  ["shop", tr("Radionički list")],
                  ["quote", tr("Ponuda za kupca")],
                  ["costing", tr("Obračun")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={`px-3.5 py-2 text-sm font-semibold ${kind === key ? "bg-spark-500 text-steel-950" : "bg-steel-800 text-steel-300 hover:text-steel-100"}`}
                  onClick={() => setKind(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button className="btn btn-primary" onClick={() => window.print()}>
                {tr("🖨 Štampaj / sačuvaj PDF")}
              </button>
              <button className="btn btn-ghost" onClick={close} aria-label={tr("Zatvori")}>
                ✕
              </button>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
            <div className="space-y-3">
              {kind === "shop" ? (
                <>
                  <p className="text-xs text-steel-400">{tr("Za tezgu: krojna lista sa uglovima testere, plan sečenja po šipkama i crtež. Bez cena.")}</p>
                  {check(tr("3D izgled"), shop.model, (model) => setShop({ ...shop, model }))}
                  {check(tr("Crtež sa merama"), shop.drawing, (drawing) => setShop({ ...shop, drawing }))}
                  {data.members.some((m) => m.assembly) && check(tr("Crteži sklopova"), shop.assemblies, (assemblies) => setShop({ ...shop, assemblies }))}
                  {check(tr("Nabavka i plan sečenja"), shop.plan, (plan) => setShop({ ...shop, plan }))}
                </>
              ) : kind === "costing" ? (
                <p className="text-xs text-steel-400">
                  {tr(
                    "Za vas: svaka stavka sa cenom i kako je izračunata – čelik po profilu, oprema, rad, režija i marža. Ne daje se kupcu. Sačuvaj ga uz projekat kad ga završiš.",
                  )}
                </p>
              ) : (
                <>
                  <p className="text-xs text-steel-400">
                    {tr("Za kupca: šta se radi, šta je uključeno i cena. Režija i marža se ne vide – ugrađene su u cenu materijala i izrade.")}
                  </p>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="label">{tr("Naziv radionice")}</span>
                      <input
                        className="input"
                        value={quote.business.name}
                        placeholder={tr("npr. Bravarija Petrović")}
                        onChange={(e) => setBusiness({ name: e.target.value })}
                        onBlur={saveInfo}
                      />
                    </label>
                    <label className="block">
                      <span className="label">{tr("Podaci radionice")}</span>
                      <textarea
                        className="input min-h-16"
                        value={quote.business.details}
                        placeholder={tr("tel. 06x xxx xxxx\nUlica i broj, mesto\nPIB, tekući račun…")}
                        onChange={(e) => setBusiness({ details: e.target.value })}
                        onBlur={saveInfo}
                      />
                    </label>
                    <div className="text-[11px] text-steel-500">
                      {saving
                        ? tr("Čuvam…")
                        : infoState === "saved"
                          ? tr("Sačuvano za sve ponude ✓")
                          : infoState === "error"
                            ? tr("Nije sačuvano, pokušaj ponovo.")
                            : tr("Pamti se za sve buduće ponude.")}
                    </div>
                  </div>
                  <label className="block">
                    <span className="label">{tr("Opis posla")}</span>
                    <textarea className="input min-h-16" value={quote.description} onChange={(e) => setQuote({ ...quote, description: e.target.value })} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="label">{tr("Ponuda važi")}</span>
                      <NumberField value={quote.validDays} min={1} max={365} unit="dana" onChange={(validDays) => setQuote({ ...quote, validDays })} />
                    </label>
                    <label className="block">
                      <span className="label">{tr("Rok izrade")}</span>
                      <input
                        className="input"
                        value={quote.leadTime}
                        placeholder={tr("npr. 10 dana")}
                        onChange={(e) => setQuote({ ...quote, leadTime: e.target.value })}
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="label">{tr("Napomena za kupca")}</span>
                    <textarea
                      className="input min-h-16"
                      value={quote.customerNote}
                      placeholder={tr("npr. Cena ne uključuje farbanje.")}
                      onChange={(e) => setQuote({ ...quote, customerNote: e.target.value })}
                    />
                  </label>
                  <div role="group" aria-label={tr("Cena u ponudi")}>
                    <span className="label">{tr("Cena u ponudi")}</span>
                    <div className="flex rounded-md border border-steel-700 p-0.5 text-xs">
                      {(
                        [
                          ["split", tr("Materijal i izrada posebno")],
                          ["total", tr("Samo ukupno")],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          aria-pressed={quote.priceMode === key}
                          onClick={() => setQuote({ ...quote, priceMode: key })}
                          className={`flex-1 rounded px-2 py-1 ${quote.priceMode === key ? "bg-steel-700 text-steel-100" : "text-steel-400"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {check(tr("3D izgled"), quote.model, (model) => setQuote({ ...quote, model }))}
                  {check(tr("Skica sa merama"), quote.drawing, (drawing) => setQuote({ ...quote, drawing }))}
                  {wantImage && image === "none" && <p className="text-[11px] text-steel-500">{tr("Ovaj uređaj ne može da napravi 3D sliku.")}</p>}
                  {wantImage && image !== "none" && (
                    <p className="text-[11px] text-steel-500">
                      {recall3D(scene)?.camera
                        ? tr("3D slika je iz ugla iz kog je model poslednji put gledan u 3D prikazu.")
                        : tr("3D slika je iz uobičajenog ugla. Za drugi ugao okreni model u 3D prikazu, pa ponovo otvori štampu.")}
                    </p>
                  )}
                </>
              )}
              <p className="rounded-md bg-steel-850 p-3 text-xs leading-relaxed text-steel-400">
                {tr("U prozoru za štampu izaberi štampač ili")} <b className="text-steel-200">{tr("Sačuvaj kao PDF")}</b>
                {tr(". Na telefonu: Štampaj, pa sačuvaj ili podeli PDF (npr. preko Vibera).")}
              </p>
            </div>

            <div className="min-w-0 overflow-x-auto rounded-md bg-steel-950 p-2 sm:p-4">
              <div className="mx-auto max-w-[210mm] bg-white p-[8mm] shadow-lg sm:p-[12mm]">{sheet}</div>
            </div>
          </div>
        </div>
      </div>
      {createPortal(<div className="print-root">{sheet}</div>, document.body)}
    </>
  );
}
