import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    // Migrations go over a direct connection: a pooler (Neon's PgBouncer, transaction mode) keeps
    // no session state, which migration tools may rely on. The app itself uses the pooled DATABASE_URL.
    url: (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL)!,
  },
});
