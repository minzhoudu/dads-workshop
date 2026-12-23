import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { provisionUser } from "@/db/provision";
import { account, session, user, verification } from "@/db/schema";
import { isAdminEmail } from "@/lib/admin";
import { logEvent } from "@/lib/events";
import { clearAttempts, countAttempt } from "@/lib/rateLimit";

export const MIN_PASSWORD_LENGTH = 8;

/** Vercel gives each deployment its own address; sign-in has to be accepted on all of them. */
const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter((host): host is string => !!host)
  .map((host) => `https://${host}`);

const MINUTE = 60;

/** The visitor's address. Vercel sets this header itself, so there it cannot be made up. */
const addressOf = (headers?: Headers) => headers?.get("x-forwarded-for")?.split(",")[0].trim() || "local";

const emailOf = (body: unknown) =>
  String((body as { email?: unknown } | undefined)?.email ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 320);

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
    const { allowed, count } = await countAttempt(key, max, seconds);
    // Noted once per limit reached, not for every attempt after it.
    if (count === max + 1) await logEvent("limited", { who: email || address, detail: path === "/sign-in/email" ? "prijava" : "registracija" });
    if (!allowed) throw new APIError("TOO_MANY_REQUESTS", { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts" });
  }
}

const options = {
  appName: "Ćaletova radionica",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: vercelOrigins,
  database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
  user: { additionalFields: { status: { type: "string", required: false, defaultValue: "pending", input: false } } },
  // Registering does not sign in: the account first waits for approval.
  emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, autoSignIn: false },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    user: {
      create: {
        // Only the administrator, registering in an empty app, needs nobody's approval. With other
        // accounts there already, an unproven claim to the administrator's email waits like any other.
        before: async (u) => {
          const [other] = await db.select({ id: user.id }).from(user).limit(1);
          return { data: { ...u, status: !other && isAdminEmail(u.email) ? "approved" : "pending" } };
        },
        // Runs once the new user is committed.
        after: async (u) => {
          await logEvent("registered", { userId: u.id, who: u.email });
          if (u.status === "approved") await provisionUser(u.id);
        },
      },
    },
    session: {
      create: {
        // Every way in makes a session, so this one check keeps unapproved accounts out.
        before: async (s) => {
          const [u] = await db.select({ status: user.status }).from(user).where(eq(user.id, s.userId));
          if (u?.status === "approved") return;
          throw new APIError(
            "FORBIDDEN",
            u?.status === "blocked"
              ? { code: "ACCOUNT_BLOCKED", message: "Account blocked" }
              : { code: "ACCOUNT_PENDING", message: "Account waiting for approval" },
          );
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => limitAttempts(ctx.path, ctx.body, ctx.headers)),
    after: createAuthMiddleware(async (ctx) => {
      // The right password was typed: earlier slips no longer count.
      const signedIn = ctx.path === "/sign-in/email" ? ctx.context.newSession : null;
      if (!signedIn) return;
      await clearAttempts(pairKey(emailOf(ctx.body), addressOf(ctx.headers)));
      await logEvent("signed_in", { userId: signedIn.user.id, who: signedIn.user.email });
    }),
  },
} satisfies BetterAuthOptions;

export const auth = betterAuth({
  ...options,
  // Must stay last: it lets server actions set the session cookie.
  plugins: [nextCookies()],
});

/**
 * The same, but it never touches the visitor's cookies. `auth` takes the cookie away as soon as it
 * finds the session ended, and Next then renders the page again: a save from an open editor would
 * end on the sign-in page with the changes lost, instead of saying what is wrong.
 */
export const sessionReader = betterAuth(options);
