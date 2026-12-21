"use server";

import { and, eq, isNotNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { catalogItems, profileKind, profiles, projectItems, projectMembers, projects } from "@/db/schema";
import { dimsError, profileCode, storedSize } from "@/lib/prices/profileSpec";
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

/**
 * A price typed by hand on an entry with a shop link is locked: the administrator's refresh, which
 * reaches everybody's price lists, would otherwise take it away. The user can unlock it.
 */
const lockLinked = (t: ReturnType<typeof tableOf>) => or(t.priceLocked, isNotNull(t.sourceUrl))!.mapWith(Boolean);

export async function setPrice(kind: PriceKind, id: number, price: number) {
  const p = z.object({ kind: kindSchema, id: z.number().int().positive(), price: z.number().positive().max(10_000_000) }).safeParse({ kind, id, price });
  if (!p.success) return { error: "Neispravna cena." };
  const userId = await requireUserId();
  const at = manual();
  if (kind === "profile")
    await db
      .update(profiles)
      .set({ pricePerKg: r3(price), ...at, priceLocked: lockLinked(profiles) })
      .where(ownRow(profiles, id, userId));
  else
    await db
      .update(catalogItems)
      .set({ unitPrice: r2(price), ...at, priceLocked: lockLinked(catalogItems) })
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
    .set({ ...values, ...(prev.pricePerKg !== values.pricePerKg ? { ...manual(), priceLocked: prev.priceLocked || !!values.sourceUrl } : {}) })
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
    const names = used
      .slice(0, 3)
      .map((u) => `„${u.name}“`)
      .join(", ");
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
    .select({ price: catalogItems.unitPrice, locked: catalogItems.priceLocked })
    .from(catalogItems)
    .where(and(ownRow(catalogItems, id, userId), eq(catalogItems.custom, true)));
  if (!prev) return { error: "Menjati se mogu samo stavke koje ste sami dodali." };
  await db
    .update(catalogItems)
    .set({ ...values, ...(prev.price !== values.unitPrice ? { ...manual(), priceLocked: prev.locked || !!values.sourceUrl } : {}) })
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
