import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "./index";
import { catalogItems, profiles } from "./schema";

/** The highest price an entry may get. */
const MAX_PRICE = 10_000_000;

/**
 * Writes one shop price to every unlocked entry with one of the `links`: the shared one and all
 * users' at once. A profile gets it per kg, by its own weight and bar length.
 *
 * With `checked` the price was already judged right for the shared entry, and the users' copies of
 * the default entries follow it. Entries users added, and links they chose, may point at a wrong
 * product, so those are left alone when the price would change by more than `maxChange`.
 */
export async function applyShopPrice(links: string[], shop: { price: number; barLengthM: number | null }, how: { maxChange: number; checked: boolean }) {
  const now = new Date();
  for (const t of [profiles, catalogItems] as const) {
    const old = t === profiles ? profiles.pricePerKg : catalogItems.unitPrice;
    // What one unit the shop sells is in the entry's own unit: kg in a bar, or one piece.
    const units =
      t === profiles
        ? sql`(${profiles.weightKgPerM} * ${shop.barLengthM === null ? sql`${profiles.stockLengthMm} / 1000.0` : sql`${shop.barLengthM}::numeric`})`
        : sql`1`;
    const price = sql`round(${shop.price}::numeric / nullif(${units}, 0), ${sql.raw(t === profiles ? "3" : "2")})`;
    // Compared as the shop's own price (a whole bar), so per-kg rounding is not a change.
    const next: SQL<number> = sql`case when abs(${old} * ${units} - ${shop.price}::numeric) < 0.5 then ${old} else ${price} end`;
    const near = sql`abs(${price} - ${old}) <= ${how.maxChange}::numeric * ${old}`;
    const values = { priceSource: "shop", priceUpdatedAt: now } as const;
    const where = and(
      inArray(t.sourceUrl, links),
      eq(t.priceLocked, false),
      sql`${price} > 0 and ${price} <= ${MAX_PRICE}`,
      or(isNull(t.userId), eq(t.priceSource, "estimate"), near, how.checked ? eq(t.custom, false) : undefined),
    );
    if (t === profiles)
      await db
        .update(profiles)
        .set({ ...values, pricePerKg: next })
        .where(where);
    else
      await db
        .update(catalogItems)
        .set({ ...values, unitPrice: next })
        .where(where);
  }
}
