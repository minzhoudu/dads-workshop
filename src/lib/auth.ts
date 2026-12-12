import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db";
import { provisionUser } from "@/db/provision";
import { account, session, user, verification } from "@/db/schema";
import { clearAttempts, countAttempt } from "@/lib/rateLimit";

export const MIN_PASSWORD_LENGTH = 8;

/** Vercel gives each deployment its own address; sign-in has to be accepted on all of them. */
const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter((host): host is string => !!host)
  .map((host) => `https://${host}`);

const MINUTE = 60;

/** The visitor's address. Vercel sets this header itself, so there it cannot be made up. */
const addressOf = (headers?: Headers) => headers?.get("x-forwarded-for")?.split(",")[0].trim() || "local";

const emailOf = (body: unknown) => String((body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase().slice(0, 320);

const pairKey = (email: string, address: string) => `signin:pair:${email}:${address}`;

/**
 * Better Auth's own limit covers only its HTTP routes, not the calls our sign-in form makes on the
 * server, so attempts are counted here, where both pass. The tight limit is per email and address;
 * the one per email alone is loose, so that nobody can easily lock someone else out on purpose.
 */
async function limitAttempts(path: string, body: unknown, headers?: Headers) {
  const address = addressOf(headers);
  const email = emailOf(body);
  const limits: [key: string, max: number, seconds: number][] =
    path === "/sign-in/email"
      ? [
          [pairKey(email, address), 10, 15 * MINUTE],
          [`signin:address:${address}`, 40, 15 * MINUTE],
          [`signin:email:${email}`, 50, 15 * MINUTE],
        ]
      : path === "/sign-up/email"
        ? [[`signup:address:${address}`, 5, 60 * MINUTE]]
        : [];
  for (const [key, max, seconds] of limits) {
    const { allowed } = await countAttempt(key, max, seconds);
    if (!allowed) throw new APIError("TOO_MANY_REQUESTS", { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts" });
  }
}

export const auth = betterAuth({
  appName: "Ćaletova radionica",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: vercelOrigins,
  database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
  emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, autoSignIn: true },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    // Runs once the new user is committed: their own price list and settings.
    user: { create: { after: async (u) => provisionUser(u.id) } },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => limitAttempts(ctx.path, ctx.body, ctx.headers)),
    after: createAuthMiddleware(async (ctx) => {
      // The right password was typed: earlier slips no longer count.
      if (ctx.path === "/sign-in/email" && ctx.context.newSession) await clearAttempts(pairKey(emailOf(ctx.body), addressOf(ctx.headers)));
    }),
  },
  // Must stay last: it lets server actions set the session cookie.
  plugins: [nextCookies()],
});
