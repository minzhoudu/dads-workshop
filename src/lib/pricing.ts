import type { StockPlan } from "./cutlist";
import type { ItemDraft } from "./types";

export type SteelPricing = "bars" | "net";

export interface PricingInput {
  stock: StockPlan[];
  items: ItemDraft[];
  steelPricing: SteelPricing;
  laborHours: number;
  laborRate: number;
  overheadPct: number;
  markupPct: number;
  extraFee: number;
}

export function computePrice(input: PricingInput) {
  const steelNet = input.stock.reduce(
    (s, p) => s + (p.totalLengthMm / 1000) * p.profile.weightKgPerM * p.profile.pricePerKg,
    0,
  );
  const steelBars = input.stock.reduce(
    (s, p) => s + p.barsNeeded * (p.profile.stockLengthMm / 1000) * p.profile.weightKgPerM * p.profile.pricePerKg,
    0,
  );
  const steelWeightKg = input.stock.reduce((s, p) => s + (p.totalLengthMm / 1000) * p.profile.weightKgPerM, 0);
  const steel = input.steelPricing === "bars" ? steelBars : steelNet;
  const itemsTotal = input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const materials = steel + itemsTotal;
  const labor = input.laborHours * input.laborRate;
  const overhead = (materials + labor) * (input.overheadPct / 100);
  const subtotal = materials + labor + overhead + input.extraFee;
  const markup = subtotal * (input.markupPct / 100);
  const total = subtotal + markup;
  return { steelNet, steelBars, steel, steelWeightKg, itemsTotal, materials, labor, overhead, subtotal, markup, total };
}

export type PriceBreakdown = ReturnType<typeof computePrice>;
