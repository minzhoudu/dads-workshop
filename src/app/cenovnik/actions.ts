"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { catalogItems, profileKind, profiles, projectItems, projectMembers, projects } from "@/db/schema";
import { dimsError, profileCode, storedSize } from "@/lib/prices/profileSpec";
import { lookupPrices, type LookupResult } from "@/lib/prices/shop";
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

const urlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || z.url({ protocol: /^https?$/ }).safeParse(v).success, "Link mora počinjati sa http:// ili https://");

const profileSchema = z.object({
  kind: z.enum(profileKind.enumValues),
  a: z.number(),
  b: z.number(),
  t: z.number(),
  name: z.string().trim().min(1, "Upišite naziv.").max(120),
  weightKgPerM: z.number().positive("Težina mora biti veća od nule.").max(1000),
  stockLengthMm: z.number().int().min(500, "Dužina šipke je najmanje 500 mm.").max(24000),
  pricePerKg: z.number().positive("Upišite cenu.").max(1_000_000),
  sourceUrl: urlSchema,
});
export type ProfileInput = z.input<typeof profileSchema>;

const catalogSchema = z.object({
  name: z.string().trim().min(1, "Upišite naziv.").max(120),
  category: z.string().trim().min(1, "Upišite kategoriju.").max(60),
  unit: z.string().trim().min(1, "Upišite jedinicu.").max(12),
  price: z.number().positive("Upišite cenu.").max(10_000_000),
  sourceUrl: urlSchema,
});
export type CatalogInput = z.input<typeof catalogSchema>;

type Saved = { ok: true; id: number } | { error: string };

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Neispravan unos.";
const manual = () => ({ priceSource: "manual" as const, priceUpdatedAt: new Date() });

/** Adds a profile of the user's own (`id` absent) or changes one; default rows cannot be changed. */
export async function saveProfile(input: ProfileInput, id?: number): Promise<Saved> {
  const p = profileSchema.safeParse(input);
  if (!p.success) return { error: firstIssue(p.error) };
  const d = p.data;
  const dims = { a: d.a, b: d.b, t: d.t };
  const bad = dimsError(d.kind, dims);
  if (bad) return { error: bad };
  const userId = await requireUserId();
  const size = storedSize(d.kind, dims);
  const near = (x: number, y: number) => Math.abs(x - y) < 0.005;
  const own = await db.select().from(profiles).where(eq(profiles.userId, userId));
  const same = own.find(
    (x) => x.id !== id && x.kind === d.kind && near(x.widthMm, size.widthMm) && near(x.heightMm, size.heightMm) && near(x.thicknessMm, size.thicknessMm),
  );
  if (same) return { error: `Ovaj profil već postoji u cenovniku: ${same.name}.` };
  const values = {
    name: d.name,
    kind: d.kind,
    ...size,
    weightKgPerM: r3(d.weightKgPerM),
    stockLengthMm: d.stockLengthMm,
    pricePerKg: r3(d.pricePerKg),
    sourceUrl: d.sourceUrl || null,
  };
  if (id === undefined) {
    // Another profile may still carry the code of these sizes from before its own were changed.
    const plain = profileCode(d.kind, dims);
    const code = own.some((x) => x.code === plain) ? `${plain}-${crypto.randomUUID().slice(0, 4).toUpperCase()}` : plain;
    const [row] = await db
      .insert(profiles)
      .values({ ...values, ...manual(), code, userId, custom: true })
      .returning({ id: profiles.id });
    refreshAll();
    return { ok: true, id: row.id };
  }
  const prev = own.find((x) => x.id === id && x.custom);
  if (!prev) return { error: "Menjati se mogu samo profili koje ste sami dodali." };
  await db
    .update(profiles)
    // The code stays: the drawings, also ones open right now, know the profile by it.
    .set({ ...values, ...(prev.pricePerKg !== values.pricePerKg ? manual() : {}) })
    .where(ownRow(profiles, id, userId));
  refreshAll();
  return { ok: true, id };
}

/** Deletes a profile the user added, unless a project still has pieces of it. */
export async function deleteProfile(id: number): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const notOwn = { error: "Brisati se mogu samo profili koje ste sami dodali." };
  // Checked first, so an id of someone else's profile answers the same as one that does not exist.
  const [own] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(ownRow(profiles, id, userId), eq(profiles.custom, true)));
  if (!own) return notOwn;
  const used = await db
    .selectDistinct({ name: projects.name })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .where(and(eq(projectMembers.profileId, id), eq(projects.userId, userId)));
  if (used.length) {
    const names = used.slice(0, 3).map((u) => `„${u.name}“`).join(", ");
    return { error: `Profil se koristi u projektima: ${names}${used.length > 3 ? ` i još ${used.length - 3}` : ""}. Prvo ga zamenite u njima.` };
  }
  const gone = await db
    .delete(profiles)
    .where(and(ownRow(profiles, id, userId), eq(profiles.custom, true)))
    .returning({ id: profiles.id });
  if (!gone.length) return notOwn;
  refreshAll();
  return { ok: true };
}

/** Adds an item of the user's own (`id` absent) or changes one; default rows cannot be changed. */
export async function saveCatalogItem(input: CatalogInput, id?: number): Promise<Saved> {
  const p = catalogSchema.safeParse(input);
  if (!p.success) return { error: firstIssue(p.error) };
  const d = p.data;
  const userId = await requireUserId();
  const values = { name: d.name, category: d.category, unit: d.unit, unitPrice: r2(d.price), sourceUrl: d.sourceUrl || null };
  if (id === undefined) {
    const code = `MOJ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const [row] = await db
      .insert(catalogItems)
      .values({ ...values, ...manual(), code, userId, custom: true })
      .returning({ id: catalogItems.id });
    refreshAll();
    return { ok: true, id: row.id };
  }
  const [prev] = await db
    .select({ price: catalogItems.unitPrice })
    .from(catalogItems)
    .where(and(ownRow(catalogItems, id, userId), eq(catalogItems.custom, true)));
  if (!prev) return { error: "Menjati se mogu samo stavke koje ste sami dodali." };
  await db
    .update(catalogItems)
    .set({ ...values, ...(prev.price !== values.unitPrice ? manual() : {}) })
    .where(ownRow(catalogItems, id, userId));
  refreshAll();
  return { ok: true, id };
}

/**
 * Deletes an item the user added. Projects keep their lines (name, quantity and price are copied
 * into each project); those lines just stop being linked to the price list.
 */
export async function deleteCatalogItem(id: number): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const found = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(and(ownRow(catalogItems, id, userId), eq(catalogItems.custom, true)));
    if (!row) return false;
    await tx.update(projectItems).set({ catalogItemId: null }).where(eq(projectItems.catalogItemId, id));
    await tx.delete(catalogItems).where(eq(catalogItems.id, id));
    return true;
  });
  if (!found) return { error: "Brisati se mogu samo stavke koje ste sami dodali." };
  refreshAll();
  return { ok: true };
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
  /** Linked entries not reached in the time of one call; calling again with `done` goes on with them. */
  left: number;
  /** Entries with no shop link, which the button cannot update. */
  withoutLink: number;
}

/** A jump this large is more likely a wrong link or a misread page than a real price change. */
const SUSPICIOUS_CHANGE = 0.4;

/** How long one call keeps asking the shops, well within the page's `maxDuration`. */
const REFRESH_MS = 75_000;

const doneSchema = z.array(z.string().max(40)).max(10_000).catch([]);

/**
 * Reads the shops and writes every price as it is found. One call works for a limited time; `done`
 * names the entries ("profile-12") earlier calls of the same refresh have dealt with.
 */
export async function refreshPrices(done: string[] = []): Promise<RefreshReport> {
  const until = Date.now() + REFRESH_MS;
  const skip = new Set(doneSchema.parse(done));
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
  const todo = linked.filter((e) => !skip.has(`${e.kind}-${e.id}`));
  const now = new Date();
  // Locked entries are not even looked up: the shop is asked only for what may change.
  const rows: RefreshRow[] = todo
    .filter((e) => e.locked)
    .map((e) => ({ kind: e.kind, id: e.id, name: e.name, oldPrice: e.price, status: "locked", newPrice: null }));
  const open = todo.filter((e) => !e.locked);

  async function apply(e: Entry, res: LookupResult) {
    const base = { kind: e.kind, id: e.id, name: e.name, oldPrice: e.price };
    if (!res.ok) {
      rows.push({ ...base, status: "failed", newPrice: null, note: res.reason });
      return;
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
      return;
    }
    const newPrice = kgPerBar ? r3(item.price / kgPerBar) : r2(item.price);
    if (!(newPrice > 0 && Number.isFinite(newPrice))) {
      rows.push({ ...base, ...shop, status: "failed", newPrice: null, note: "cena na stranici nije ispravna" });
      return;
    }
    const change = Math.abs(newPrice / e.price - 1);
    // A rough estimate may be far off, so only real prices are guarded against big jumps.
    // Written so that a change that cannot be worked out (no usable old price) also waits for a look.
    if (!(change <= SUSPICIOUS_CHANGE) && !e.wasEstimate) {
      const by = Number.isFinite(change) ? `promena ${Math.round(change * 100)} %` : "stara cena nije ispravna";
      rows.push({ ...base, ...shop, status: "suspicious", newPrice, note: `${by} – proveri link` });
      return;
    }
    const set = e.kind === "profile" ? { pricePerKg: newPrice } : { unitPrice: newPrice };
    await db
      .update(t)
      .set({ ...set, priceSource: "shop", priceUpdatedAt: now })
      // Locked by the user while the shops were being read: left as it is.
      .where(and(ownRow(t, e.id, userId), eq(t.priceLocked, false)));
    rows.push({ ...base, ...shop, status: "updated", newPrice });
  }

  for await (const { urls, result } of lookupPrices(
    open.map((e) => e.url!),
    until,
  )) {
    const links = new Set(urls);
    for (const e of open) if (links.has(e.url!)) await apply(e, result);
  }

  refreshAll();
  return { checkedAt: now.toISOString(), rows, left: todo.length - rows.length, withoutLink: entries.length - linked.length };
}
