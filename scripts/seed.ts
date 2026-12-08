import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { loadCatalog, writeProjectContents } from "@/db/queries";
import { catalogItems, profiles, projects, settings } from "@/db/schema";
import { catalogSeeds, profileSeeds, settingsSeed, templateSeeds } from "@/db/seed-data";
import { materialize } from "@/lib/materialize";

// Existing rows are kept so prices edited in the app survive a re-seed.
async function main() {
  await db.insert(profiles).values(profileSeeds).onConflictDoNothing({ target: profiles.code });
  await db.insert(catalogItems).values(catalogSeeds).onConflictDoNothing({ target: catalogItems.code });
  await db.insert(settings).values({ id: 1, ...settingsSeed }).onConflictDoNothing({ target: settings.id });

  // Rows seeded before price tracking existed get their shop link, without touching the price;
  // a price still equal to the seeded shop price is marked as coming from the shop.
  for (const p of profileSeeds) {
    if (!p.sourceUrl) continue;
    await db
      .update(profiles)
      .set({ sourceUrl: p.sourceUrl })
      .where(and(eq(profiles.code, p.code), isNull(profiles.sourceUrl)));
    if (p.priceSource === "shop") {
      await db
        .update(profiles)
        .set({ priceSource: "shop", priceUpdatedAt: p.priceUpdatedAt })
        .where(and(eq(profiles.code, p.code), isNull(profiles.priceUpdatedAt), eq(profiles.pricePerKg, p.pricePerKg)));
    }
  }

  const { profiles: profileList, catalog } = await loadCatalog();

  for (const t of templateSeeds) {
    const { members, items, laborHours } = materialize(t.generator, t.params, profileList, catalog);
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.status, "template"), eq(projects.name, t.name)));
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
      await writeProjectContents(tx, id, members, items);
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
