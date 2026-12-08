"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { catalogItems, profiles } from "@/db/schema";
import { lookupPrices } from "@/lib/prices/shop";
import { requireUserId } from "@/lib/session";

const kindSchema = z.enum(["profile", "catalog"]);
export type PriceKind = z.infer<typeof kindSchema>;

const tableOf = (kind: PriceKind) => (kind === "profile" ? profiles : catalogItems);

/** Matches one price-list row, only when it belongs to the user. */
const ownRow = (t: ReturnType<typeof tableOf>, id: number, userId: string) => and(eq(t.id, id), eq(t.userId, userId));

/** Prices feed every project's estimate, so everything that shows one is refreshed. */
function refreshAll() {
  revalidatePath("/", "layout");
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;

export async function setPrice(kind: PriceKind, id: number, price: number, source: "manual" | "shop" = "manual") {
  const p = z
    .object({ kind: kindSchema, id: z.number().int().positive(), price: z.number().positive().max(10_000_000) })
    .safeParse({ kind, id, price });
  if (!p.success) return { error: "Neispravna cena." };
  const userId = await requireUserId();
  const at = { priceSource: source, priceUpdatedAt: new Date() } as const;
  if (kind === "profile")
    await db
      .update(profiles)
      .set({ pricePerKg: r3(price), ...at })
      .where(ownRow(profiles, id, userId));
  else
    await db
      .update(catalogItems)
      .set({ unitPrice: r2(price), ...at })
      .where(ownRow(catalogItems, id, userId));
  refreshAll();
  return { ok: true as const };
}

export async function setLocked(kind: PriceKind, id: number, locked: boolean) {
  const userId = await requireUserId();
  const t = tableOf(kindSchema.parse(kind));
  await db
    .update(t)
    .set({ priceLocked: locked === true })
    .where(ownRow(t, id, userId));
  refreshAll();
}

export async function setSourceUrl(kind: PriceKind, id: number, url: string) {
  const trimmed = url.trim();
  if (trimmed && !z.url({ protocol: /^https?$/ }).safeParse(trimmed).success) {
    return { error: "Link mora počinjati sa http:// ili https://" };
  }
  const userId = await requireUserId();
  const t = tableOf(kindSchema.parse(kind));
  await db
    .update(t)
    .set({ sourceUrl: trimmed || null })
    .where(ownRow(t, id, userId));
  refreshAll();
  return { ok: true as const };
}

export type RefreshStatus = "updated" | "unchanged" | "locked" | "suspicious" | "failed";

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
  note?: string;
}

export interface RefreshReport {
  checkedAt: string;
  rows: RefreshRow[];
  /** Entries with no shop link, which the button cannot update. */
  withoutLink: number;
}

/** A jump this large is more likely a wrong link or a misread page than a real price change. */
const SUSPICIOUS_CHANGE = 0.4;

export async function refreshPrices(): Promise<RefreshReport> {
  const userId = await requireUserId();
  const [profileRows, catalogRows] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.userId, userId)),
    db.select().from(catalogItems).where(eq(catalogItems.userId, userId)),
  ]);

  type Entry = {
    kind: PriceKind;
    id: number;
    name: string;
    url: string | null;
    locked: boolean;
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
      locked: p.priceLocked,
      price: p.pricePerKg,
      wasEstimate: p.priceSource === "estimate",
      kgPerBar: (barM: number | null) => p.weightKgPerM * (barM ?? p.stockLengthMm / 1000),
    })),
    ...catalogRows.map((c) => ({
      kind: "catalog" as const,
      id: c.id,
      name: c.name,
      url: c.sourceUrl,
      locked: c.priceLocked,
      price: c.unitPrice,
      wasEstimate: c.priceSource === "estimate",
    })),
  ];

  const linked = entries.filter((e) => e.url);
  // Locked entries are not even looked up: the shop is asked only for what may change.
  const lookups = await lookupPrices(linked.filter((e) => !e.locked).map((e) => e.url!));
  const now = new Date();
  const rows: RefreshRow[] = [];

  for (const e of linked) {
    const base = { kind: e.kind, id: e.id, name: e.name, oldPrice: e.price };
    if (e.locked) {
      rows.push({ ...base, status: "locked", newPrice: null });
      continue;
    }
    const res = lookups.get(e.url!);
    if (!res || !res.ok) {
      rows.push({ ...base, status: "failed", newPrice: null, note: res?.ok === false ? res.reason : "nije provereno" });
      continue;
    }
    const { item } = res;
    const kgPerBar = e.kgPerBar?.(item.barLengthM);
    const shop = { shopName: item.name, shopPrice: item.price };
    // Compared as the shop's own price (a whole bar), so per-kg rounding is not a change.
    const oldShopPrice = kgPerBar ? e.price * kgPerBar : e.price;
    const t = tableOf(e.kind);
    if (Math.abs(oldShopPrice - item.price) < 0.5) {
      await db
        .update(t)
        .set({ priceSource: "shop", priceUpdatedAt: now })
        .where(ownRow(t, e.id, userId));
      rows.push({ ...base, ...shop, status: "unchanged", newPrice: e.price });
      continue;
    }
    const newPrice = kgPerBar ? r3(item.price / kgPerBar) : r2(item.price);
    const change = Math.abs(newPrice / e.price - 1);
    // A rough estimate may be far off, so only real prices are guarded against big jumps.
    if (change > SUSPICIOUS_CHANGE && !e.wasEstimate) {
      rows.push({ ...base, ...shop, status: "suspicious", newPrice, note: `promena ${Math.round(change * 100)} % – proveri link` });
      continue;
    }
    const set = e.kind === "profile" ? { pricePerKg: newPrice } : { unitPrice: newPrice };
    await db
      .update(t)
      .set({ ...set, priceSource: "shop", priceUpdatedAt: now })
      .where(ownRow(t, e.id, userId));
    rows.push({ ...base, ...shop, status: "updated", newPrice });
  }

  refreshAll();
  return { checkedAt: now.toISOString(), rows, withoutLink: entries.length - linked.length };
}
