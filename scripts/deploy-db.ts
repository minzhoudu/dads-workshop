/**
 * Runs before `next build`: brings the database up to date for the deployment being built.
 *
 * Only production deploys touch the database. Preview deploys (the `dev` branch) may share the
 * production database, and a migration from unmerged code must not reach it. Set
 * MIGRATE_ON_BUILD=1 for an environment that has its own database, e.g. Neon preview branches.
 *
 * If a migration fails, the build fails and Vercel keeps serving the previous deployment. While
 * the build runs, the previous deployment already sees the new schema, so every migration has to
 * work with the code before it too (add first, remove in a later release).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const enabled = process.env.VERCEL_ENV === "production" || process.env.MIGRATE_ON_BUILD === "1";
  if (!enabled) {
    console.log(`deploy-db: skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? "none"})`);
    return;
  }

  // A direct connection: Neon's pooler keeps no session state, which migrations may rely on.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("deploy-db: DATABASE_URL is not set");
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    console.log("deploy-db: migrations applied");
  } finally {
    await client.end();
  }

  // Imported only now: the app's db module connects with DATABASE_URL when loaded.
  const { seedSharedData } = await import("@/db/seed");
  await seedSharedData();
  console.log("deploy-db: shared data seeded");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
