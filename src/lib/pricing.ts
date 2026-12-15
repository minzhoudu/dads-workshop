import type { StockPlan } from "./cutlist";
import { money, number, plural, quantity } from "./format";
import type { ItemDraft, LaborMode, SteelPricing } from "./types";

export interface PricingInput {
  stock: StockPlan[];
  items: ItemDraft[];
  steelPricing: SteelPricing;
  laborMode: LaborMode;
  laborHours: number;
  laborRate: number;
  /** The fixed work amount; null follows the material cost. Used when laborMode is "fixed". */
  laborFixed: number | null;
  overheadPct: number;
  markupPct: number;
  extraFee: number;
}

export function computePrice(input: PricingInput) {
  const steelNet = input.stock.reduce((s, p) => s + (p.totalLengthMm / 1000) * p.profile.weightKgPerM * p.profile.pricePerKg, 0);
  const steelBars = input.stock.reduce((s, p) => s + p.barsNeeded * (p.profile.stockLengthMm / 1000) * p.profile.weightKgPerM * p.profile.pricePerKg, 0);
  const steelWeightKg = input.stock.reduce((s, p) => s + (p.totalLengthMm / 1000) * p.profile.weightKgPerM, 0);
  const steel = input.steelPricing === "bars" ? steelBars : steelNet;
  const itemsTotal = input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const materials = steel + itemsTotal;
  const labor = input.laborMode === "fixed" ? (input.laborFixed ?? materials) : input.laborHours * input.laborRate;
  const overhead = (materials + labor) * (input.overheadPct / 100);
  const subtotal = materials + labor + overhead + input.extraFee;
  const markup = subtotal * (input.markupPct / 100);
  const total = subtotal + markup;
  return { steelNet, steelBars, steel, steelWeightKg, itemsTotal, materials, labor, overhead, subtotal, markup, total };
}

export type PriceBreakdown = ReturnType<typeof computePrice>;

/** One line of the itemised costing: what it is, how it is worked out, and how much. */
export interface CostRow {
  label: string;
  detail: string;
  amount: number;
}

export interface CostSection {
  title: string;
  rows: CostRow[];
  /** The section's sum, shown when it has more than one row. */
  total: number;
}

/**
 * The price taken apart, every amount with how it was worked out: steel per profile, each item, the
 * work, then overhead, delivery and markup with what they are reckoned from. Adds up to `computePrice`.
 */
export function costSections(input: PricingInput, currency: string): { sections: CostSection[]; total: number } {
  const price = computePrice(input);
  const din = (v: number) => money(v, currency);
  const qty = (v: number) => number(v, Number.isInteger(v) ? 0 : 2);

  const steel: CostRow[] = input.stock.map((s) => {
    const p = s.profile;
    const barKg = (p.stockLengthMm / 1000) * p.weightKgPerM;
    const usedKg = (s.totalLengthMm / 1000) * p.weightKgPerM;
    if (input.steelPricing === "bars") {
      const barPrice = barKg * p.pricePerKg;
      return {
        label: p.name,
        detail:
          `${s.barsNeeded} ${plural(s.barsNeeded, "šipka", "šipke", "šipki")} od ${quantity(p.stockLengthMm / 1000)} m × ${din(barPrice)}` +
          ` · ${number(s.barsNeeded * barKg, 1)} kg (utrošeno ${number(usedKg, 1)} kg)`,
        amount: s.barsNeeded * barPrice,
      };
    }
    return {
      label: p.name,
      detail: `${number(s.totalLengthMm / 1000, 2)} m · ${number(usedKg, 1)} kg × ${din(p.pricePerKg)}/kg`,
      amount: usedKg * p.pricePerKg,
    };
  });

  const items: CostRow[] = input.items.map((i) => ({
    label: i.name,
    detail: `${qty(i.quantity)} ${i.unit} × ${din(i.unitPrice)}`,
    amount: i.quantity * i.unitPrice,
  }));

  const sections: CostSection[] = [];
  if (steel.length) sections.push({ title: input.steelPricing === "bars" ? "Čelik (cele šipke)" : "Čelik (samo utrošeno)", rows: steel, total: price.steel });
  if (items.length) sections.push({ title: "Oprema i materijal", rows: items, total: price.itemsTotal });
  const rest: CostRow[] = [
    { label: "Rad", detail: laborDetail(input, price.materials, din), amount: price.labor },
    {
      label: "Režija",
      detail: `${number(input.overheadPct, 1)} % od materijala i rada (${din(price.materials + price.labor)})`,
      amount: price.overhead,
    },
  ];
  if (input.extraFee > 0) rest.push({ label: "Dostava / montaža", detail: "fiksno", amount: input.extraFee });
  rest.push({ label: "Marža", detail: `${number(input.markupPct, 1)} % od svih troškova (${din(price.subtotal)})`, amount: price.markup });
  sections.push({ title: "Rad, režija i marža", rows: rest, total: price.labor + price.overhead + input.extraFee + price.markup });
  return { sections, total: price.total };
}

function laborDetail(input: PricingInput, materials: number, din: (v: number) => string): string {
  if (input.laborMode === "hours") return `${number(input.laborHours, 1)} h × ${din(input.laborRate)}/h`;
  return input.laborFixed === null ? `fiksno, koliko i materijal (${din(materials)})` : "fiksno";
}
