import { eq, isNull } from "drizzle-orm";
import { db } from "./index";
import { settingsSeed } from "./seed-data";
import { catalogItems, profiles, settings, user } from "./schema";

/** A shared row as a new row of the user's: same values, a fresh id. */
function ownedCopy<T extends { id: number; userId: string | null }>(row: T, userId: string): Omit<T, "id"> {
  const copy: Partial<T> = { ...row, userId };
  delete copy.id;
  return copy as Omit<T, "id">;
}

/**
 * Gives every approved user the shared profiles and catalog entries they do not have yet, so
 * a profile or catalog item added in a later release (e.g. hardware a new template needs) reaches
 * accounts made before it. Rows a user already has, with their own prices, are left alone.
 */
export async function shareNewDefaults() {
  const [users, baseProfiles, baseCatalog] = await Promise.all([
    db.select({ id: user.id }).from(user).where(eq(user.status, "approved")),
    db.select().from(profiles).where(isNull(profiles.userId)),
    db.select().from(catalogItems).where(isNull(catalogItems.userId)),
  ]);
  for (const u of users) {
    if (baseProfiles.length) {
      await db.insert(profiles).values(baseProfiles.map((p) => ownedCopy(p, u.id))).onConflictDoNothing();
    }
    if (baseCatalog.length) {
      await db.insert(catalogItems).values(baseCatalog.map((c) => ownedCopy(c, u.id))).onConflictDoNothing();
    }
  }
}

/**
 * Runs when an account is approved. Gives a user their own copy of the shared price list and settings, the rows whose `user_id` is
 * null. Running it again adds only what is missing, so it also repairs a half-provisioned user.
 */
export async function provisionUser(userId: string) {
  await db.transaction(async (tx) => {
    const [baseProfiles, baseCatalog, baseSettings] = await Promise.all([
      tx.select().from(profiles).where(isNull(profiles.userId)),
      tx.select().from(catalogItems).where(isNull(catalogItems.userId)),
      tx.select().from(settings).where(isNull(settings.userId)),
    ]);
    if (baseProfiles.length) {
      await tx
        .insert(profiles)
        .values(baseProfiles.map((p) => ownedCopy(p, userId)))
        .onConflictDoNothing();
    }
    if (baseCatalog.length) {
      await tx
        .insert(catalogItems)
        .values(baseCatalog.map((c) => ownedCopy(c, userId)))
        .onConflictDoNothing();
    }
    const s = baseSettings[0];
    await tx
      .insert(settings)
      .values({
        ...(s
          ? { currency: s.currency, laborRate: s.laborRate, overheadPct: s.overheadPct, markupPct: s.markupPct, kerfMm: s.kerfMm }
          : settingsSeed),
        userId,
      })
      .onConflictDoNothing();
  });
}
