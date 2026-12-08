import { runGenerator } from "@/lib/generators";
import type { CatalogItemLite, ItemDraft, MemberDraft, Params, ProfileLite } from "@/lib/types";

/** Turns generator output into member drafts and priced item drafts (prices snapshotted from the catalog). */
export function materialize(
  generator: string,
  params: Params,
  profiles: ProfileLite[],
  catalog: CatalogItemLite[],
): { members: MemberDraft[]; items: ItemDraft[]; laborHours: number } {
  const result = runGenerator(generator, params, profiles);
  return { members: result.members, items: generatedItems(result.items, catalog), laborHours: result.laborHours };
}

export function generatedItems(
  items: { catalogCode: string; quantity: number }[],
  catalog: CatalogItemLite[],
): ItemDraft[] {
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  return items.map((it) => {
    const c = byCode.get(it.catalogCode);
    if (!c) throw new Error(`Nepoznata stavka kataloga: ${it.catalogCode}`);
    return {
      catalogCode: c.code,
      name: c.name,
      quantity: it.quantity,
      unit: c.unit,
      unitPrice: c.unitPrice,
      generated: true,
    };
  });
}
