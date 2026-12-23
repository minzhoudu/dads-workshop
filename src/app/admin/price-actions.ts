"use server";

import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { applyShopPrice } from "@/db/shopPrices";
import { catalogItems, profiles } from "@/db/schema";
import { logEvent } from "@/lib/events";
import { isCelikSoko, lookupPrices, type LookupResult } from "@/lib/prices/shop";
import { requireAdmin } from "@/lib/session";
import type { PriceKind } from "@/app/cenovnik/actions";

export type RefreshStatus = "updated" | "unchanged" | "suspicious" | "failed";

export interface RefreshRow {
  kind: PriceKind;
  id: number;
  name: string;
  status: RefreshStatus;
  oldPrice: number;
  /** Price the shop implies, in the entry's own unit (din/kg for profiles). */
  newPrice: number | null;
  /** The shop's own price and product name, e.g. "1.944 din za šipku 6 m". */
  shopName?: string;
  shopPrice?: number;
  /** Bar length the shop's product name states, m. */
  barLengthM?: number | null;
  note?: string;
}

export interface RefreshReport {
  rows: RefreshRow[];
  /** Linked entries not reached in the time of one call; calling again with `done` goes on with them. */
  left: number;
  /** Entries of the shared price list with a shop link, and without one. */
  linked: number;
  withoutLink: number;
}

/** A jump this large is more likely a wrong link or a misread page than a real price change. */
const SUSPICIOUS_CHANGE = 0.4;

/** How long one call keeps asking the shops, well within the page's `maxDuration`. */
const REFRESH_MS = 75_000;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;

const doneSchema = z.array(z.string().max(40)).max(10_000).catch([]);

/** Every shop link users have on entries that may be refreshed, once each. */
async function userLinks(): Promise<string[]> {
  const [a, b] = await Promise.all(
    [profiles, catalogItems].map((t) =>
      db
        .selectDistinct({ url: t.sourceUrl })
        .from(t)
        .where(and(isNotNull(t.userId), isNotNull(t.sourceUrl), eq(t.priceLocked, false))),
    ),
  );
  return [...a, ...b].map((r) => r.url!).filter(isCelikSoko);
}

/**
 * Reads the shops once for everybody: each price found goes to the shared price list, which new
 * accounts copy, and to every user's unlocked entries with the same link. One call works for a
 * limited time; `done` names the entries ("profile-12") earlier calls of the same refresh dealt with.
 */
export async function refreshPrices(done: string[] = []): Promise<RefreshReport> {
  const admin = await requireAdmin();
  const until = Date.now() + REFRESH_MS;
  const skip = new Set(doneSchema.parse(done));
  const [profileRows, catalogRows, theirs] = await Promise.all([
    db.select().from(profiles).where(isNull(profiles.userId)),
    db.select().from(catalogItems).where(isNull(catalogItems.userId)),
    userLinks(),
  ]);

  type Entry = {
    kind: PriceKind;
    id: number;
    name: string;
    url: string | null;
    price: number;
    wasEstimate: boolean;
    kgPerBar?: (barM: number | null) => number;
  };
  const entries: Entry[] = [
    ...profileRows.map((p) => ({
      kind: "profile" as const,
      id: p.id,
      name: p.name,
      url: p.sourceUrl,
      price: p.pricePerKg,
      wasEstimate: p.priceSource === "estimate",
      kgPerBar: (barM: number | null) => p.weightKgPerM * (barM ?? p.stockLengthMm / 1000),
    })),
    ...catalogRows.map((c) => ({
      kind: "catalog" as const,
      id: c.id,
      name: c.name,
      url: c.sourceUrl,
      price: c.unitPrice,
      wasEstimate: c.priceSource === "estimate",
    })),
  ];
  const linked = entries.filter((e) => e.url);
  const todo = linked.filter((e) => !skip.has(`${e.kind}-${e.id}`));
  const rows: RefreshRow[] = [];

  function judge(e: Entry, res: LookupResult): RefreshRow {
    const base = { kind: e.kind, id: e.id, name: e.name, oldPrice: e.price };
    if (!res.ok) return { ...base, status: "failed", newPrice: null, note: res.reason };
    const { item } = res;
    const kgPerBar = e.kgPerBar?.(item.barLengthM);
    const shop = { shopName: item.name, shopPrice: item.price, barLengthM: item.barLengthM };
    // Compared as the shop's own price (a whole bar), so per-kg rounding is not a change.
    const oldShopPrice = kgPerBar ? e.price * kgPerBar : e.price;
    if (Math.abs(oldShopPrice - item.price) < 0.5) return { ...base, ...shop, status: "unchanged", newPrice: e.price };
    const newPrice = kgPerBar ? r3(item.price / kgPerBar) : r2(item.price);
    if (!(newPrice > 0 && Number.isFinite(newPrice))) {
      return { ...base, ...shop, status: "failed", newPrice: null, note: "cena na stranici nije ispravna" };
    }
    const change = Math.abs(newPrice / e.price - 1);
    // A rough estimate may be far off, so only real prices are guarded against big jumps.
    // Written so that a change that cannot be worked out (no usable old price) also waits for a look.
    if (!(change <= SUSPICIOUS_CHANGE) && !e.wasEstimate) {
      const by = Number.isFinite(change) ? `promena ${Math.round(change * 100)} %` : "stara cena nije ispravna";
      return { ...base, ...shop, status: "suspicious", newPrice, note: `${by} – proveri link` };
    }
    return { ...base, ...shop, status: "updated", newPrice };
  }

  const lookups = todo.length
    ? lookupPrices(
        todo.map((e) => e.url!),
        until,
        theirs,
      )
    : [];
  for await (const { urls, result } of lookups) {
    const links = new Set(urls);
    const judged = todo.filter((e) => links.has(e.url!)).map((e) => judge(e, result));
    // A price that waits for the administrator's word waits for everybody.
    if (result.ok && !judged.some((r) => r.status === "suspicious" || r.status === "failed")) {
      await applyShopPrice(urls, result.item, { maxChange: SUSPICIOUS_CHANGE, checked: judged.length > 0 });
    }
    rows.push(...judged);
  }

  const left = todo.length - rows.length;
  if (!left) await logEvent("prices_refreshed", { userId: admin.id, who: admin.email });
  revalidatePath("/", "layout");
  return { rows, left, linked: linked.length, withoutLink: entries.length - linked.length };
}

/** Puts through a price `refreshPrices` held back as too big a change, for everybody. */
export async function applyAnyway(kind: PriceKind, id: number, price: number, barLengthM: number | null): Promise<{ ok: true } | { error: string }> {
  await requireAdmin();
  const p = z
    .object({
      kind: z.enum(["profile", "catalog"]),
      id: z.number().int().positive(),
      price: z.number().positive().max(10_000_000),
      barLengthM: z.number().positive().max(24).nullable(),
    })
    .safeParse({ kind, id, price, barLengthM });
  if (!p.success) return { error: "Neispravna cena." };
  const t = p.data.kind === "profile" ? profiles : catalogItems;
  const [row] = await db
    .select({ url: t.sourceUrl })
    .from(t)
    .where(and(eq(t.id, p.data.id), isNull(t.userId)));
  if (!row?.url) return { error: "Stavka više nema link ka prodavnici. Osvežite stranicu." };
  await applyShopPrice([row.url], { price: p.data.price, barLengthM: p.data.barLengthM }, { maxChange: SUSPICIOUS_CHANGE, checked: true });
  revalidatePath("/", "layout");
  return { ok: true };
}
