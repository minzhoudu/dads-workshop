import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { loadCatalog, writeProjectContents } from "@/db/queries";
import { catalogItems, profiles, projects, settings } from "@/db/schema";
import { catalogSeeds, profileSeeds, settingsSeed, templateSeeds } from "@/db/seed-data";
import { materialize } from "@/lib/materialize";

// Seeds the shared rows (null `user_id`): the defaults each new user copies, and the templates.
// Existing rows are kept so edited defaults survive a re-seed; users' own copies are never touched.
async function main() {
  await db.insert(profiles).values(profileSeeds).onConflictDoNothing();
  await db.insert(catalogItems).values(catalogSeeds).onConflictDoNothing();
  await db.insert(settings).values(settingsSeed).onConflictDoNothing();

  // Rows seeded before price tracking existed get their shop link, without touching the price;
  // a price still equal to the seeded shop price is marked as coming from the shop.
  for (const p of profileSeeds) {
    if (!p.sourceUrl) continue;
    await db
      .update(profiles)
      .set({ sourceUrl: p.sourceUrl })
      .where(and(isNull(profiles.userId), eq(profiles.code, p.code), isNull(profiles.sourceUrl)));
    if (p.priceSource === "shop") {
      await db
        .update(profiles)
        .set({ priceSource: "shop", priceUpdatedAt: p.priceUpdatedAt })
        .where(and(isNull(profiles.userId), eq(profiles.code, p.code), isNull(profiles.priceUpdatedAt), eq(profiles.pricePerKg, p.pricePerKg)));
    }
  }

  const { profiles: profileList, catalog } = await loadCatalog(null);

  for (const t of templateSeeds) {
    const { members, items, laborHours } = materialize(t.generator, t.params, profileList, catalog);
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.status, "template"), isNull(projects.userId), eq(projects.name, t.name)));
      const values = {
        name: t.name,
        description: t.description,
        category: t.category,
        status: "template" as const,
        generator: t.generator,
        params: t.params,
        laborHours,
        updatedAt: new Date(),
      };
      const id = existing
        ? (await tx.update(projects).set(values).where(eq(projects.id, existing.id)).returning({ id: projects.id }))[0].id
        : (await tx.insert(projects).values(values).returning({ id: projects.id }))[0].id;
      await writeProjectContents(tx, id, null, members, items);
    });
    console.log(`✓ ${t.name}: ${members.length} delova, ${items.length} stavki, ${laborHours} h`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
