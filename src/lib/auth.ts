import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db";
import { provisionUser } from "@/db/provision";
import { account, session, user, verification } from "@/db/schema";

export const MIN_PASSWORD_LENGTH = 8;

/** Vercel gives each deployment its own address; sign-in has to be accepted on all of them. */
const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter((host): host is string => !!host)
  .map((host) => `https://${host}`);

export const auth = betterAuth({
  appName: "Ćaletova radionica",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: vercelOrigins,
  database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
  emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, autoSignIn: true },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    // Runs once the new user is committed: their own price list, settings and (first user only)
    // the projects made before accounts existed.
    user: { create: { after: async (u) => provisionUser(u.id) } },
  },
  // Must stay last: it lets server actions set the session cookie.
  plugins: [nextCookies()],
});
