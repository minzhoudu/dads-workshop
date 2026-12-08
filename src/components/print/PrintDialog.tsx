"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { saveBusinessInfo } from "@/app/actions";
import { NumberField } from "@/components/workspace/NumberField";
import { QuoteSheet, ShopSheet, type Business, type QuoteOptions, type SheetData, type ShopOptions } from "./sheets";

export type PrintKind = "shop" | "quote";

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
  onClose,
}: {
  data: SheetData;
  initialKind: PrintKind;
  quoteNo: string | null;
  description: string;
  business: Business;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<PrintKind>(initialKind);
  const [shop, setShop] = useState<ShopOptions>({ drawing: true, plan: true });
  const [quote, setQuote] = useState<QuoteOptions>({
    quoteNo,
    business: savedBusiness,
    description,
    validDays: 15,
    leadTime: "",
    customerNote: "",
    priceMode: "split",
    drawing: true,
  });
  const [infoSaved, setInfoSaved] = useState(savedBusiness);
  const [infoState, setInfoState] = useState<"idle" | "saved" | "error">("idle");
  const [saving, startSaving] = useTransition();

  function saveInfo() {
    const next = quote.business;
    if (next.name === infoSaved.name && next.details === infoSaved.details) return;
    startSaving(async () => {
      const r = await saveBusinessInfo(next);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      (document.activeElement as HTMLElement | null)?.blur();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sheet = kind === "shop" ? <ShopSheet data={data} options={shop} /> : <QuoteSheet data={data} options={quote} />;
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm text-steel-200">
      <input type="checkbox" className="h-4 w-4 accent-spark-500" checked={value} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <>
      <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-2 sm:p-4" onPointerDown={(e) => e.target === e.currentTarget && close()}>
        <div role="dialog" aria-modal="true" aria-label="Štampa i PDF" className="card mx-auto max-w-6xl !bg-steel-900 p-3 shadow-2xl sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
              {(
                [
                  ["shop", "Radionički list"],
                  ["quote", "Ponuda za kupca"],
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
                🖨 Štampaj / sačuvaj PDF
              </button>
              <button className="btn btn-ghost" onClick={close} aria-label="Zatvori">
                ✕
              </button>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
            <div className="space-y-3">
              {kind === "shop" ? (
                <>
                  <p className="text-xs text-steel-400">
                    Za tezgu: krojna lista sa uglovima testere, plan sečenja po šipkama i crtež. Bez cena.
                  </p>
                  {check("Crtež sa merama", shop.drawing, (drawing) => setShop({ ...shop, drawing }))}
                  {check("Nabavka i plan sečenja", shop.plan, (plan) => setShop({ ...shop, plan }))}
                </>
              ) : (
                <>
                  <p className="text-xs text-steel-400">
                    Za kupca: šta se radi, šta je uključeno i cena. Režija i marža se ne vide – ugrađene su u cenu materijala i izrade.
                  </p>
                  <div className="space-y-2">
                    <div>
                      <label className="label">Naziv radionice</label>
                      <input
                        className="input"
                        value={quote.business.name}
                        placeholder="npr. Bravarija Petrović"
                        onChange={(e) => setBusiness({ name: e.target.value })}
                        onBlur={saveInfo}
                      />
                    </div>
                    <div>
                      <label className="label">Podaci radionice</label>
                      <textarea
                        className="input min-h-16"
                        value={quote.business.details}
                        placeholder={"tel. 06x xxx xxxx\nUlica i broj, mesto\nPIB, tekući račun…"}
                        onChange={(e) => setBusiness({ details: e.target.value })}
                        onBlur={saveInfo}
                      />
                    </div>
                    <div className="text-[11px] text-steel-500">
                      {saving
                        ? "Čuvam…"
                        : infoState === "saved"
                          ? "Sačuvano za sve ponude ✓"
                          : infoState === "error"
                            ? "Nije sačuvano, pokušaj ponovo."
                            : "Pamti se za sve buduće ponude."}
                    </div>
                  </div>
                  <div>
                    <label className="label">Opis posla</label>
                    <textarea className="input min-h-16" value={quote.description} onChange={(e) => setQuote({ ...quote, description: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label">Ponuda važi</label>
                      <NumberField value={quote.validDays} min={1} max={365} unit="dana" onChange={(validDays) => setQuote({ ...quote, validDays })} />
                    </div>
                    <div>
                      <label className="label">Rok izrade</label>
                      <input
                        className="input"
                        value={quote.leadTime}
                        placeholder="npr. 10 dana"
                        onChange={(e) => setQuote({ ...quote, leadTime: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label">Napomena za kupca</label>
                    <textarea
                      className="input min-h-16"
                      value={quote.customerNote}
                      placeholder="npr. Cena ne uključuje farbanje."
                      onChange={(e) => setQuote({ ...quote, customerNote: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Cena u ponudi</label>
                    <div className="flex rounded-md border border-steel-700 p-0.5 text-xs">
                      {(
                        [
                          ["split", "Materijal i izrada posebno"],
                          ["total", "Samo ukupno"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          onClick={() => setQuote({ ...quote, priceMode: key })}
                          className={`flex-1 rounded px-2 py-1 ${quote.priceMode === key ? "bg-steel-700 text-steel-100" : "text-steel-400"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {check("Skica sa merama", quote.drawing, (drawing) => setQuote({ ...quote, drawing }))}
                </>
              )}
              <p className="rounded-md bg-steel-850 p-3 text-xs leading-relaxed text-steel-400">
                U prozoru za štampu izaberi štampač ili <b className="text-steel-200">Sačuvaj kao PDF</b>. Na telefonu: Štampaj, pa sačuvaj ili
                podeli PDF (npr. preko Vibera).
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
