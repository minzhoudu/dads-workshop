"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { rememberPrefs } from "@/lib/prefsCookies";
import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth, MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { safeNext } from "@/lib/nextPath";

export interface AuthState {
  error?: string;
  /** Signed in, with a language or units other than this page has: the address to load. */
  open?: string;
  /** The registration went through and now waits for the administrator. */
  sent?: boolean;
  /** What was typed, so a failed attempt does not empty the form. */
  name?: string;
  email?: string;
}

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Pogrešan email ili lozinka.",
  USER_ALREADY_EXISTS: "Nalog sa ovim emailom već postoji. Prijavite se.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Nalog sa ovim emailom već postoji. Prijavite se.",
  INVALID_EMAIL: "Email nije ispravan.",
  ACCOUNT_PENDING: "Nalog još čeka odobrenje administratora. Probajte kasnije.",
  ACCOUNT_BLOCKED: "Ovaj nalog je blokiran. Obratite se administratoru.",
  PASSWORD_TOO_SHORT: `Lozinka mora imati bar ${MIN_PASSWORD_LENGTH} znakova.`,
  PASSWORD_TOO_LONG: "Lozinka je predugačka.",
};

function message(e: unknown): string {
  if (isAPIError(e)) {
    if (e.statusCode === 429) return "Previše pokušaja. Sačekajte malo, pa probajte ponovo.";
    const code = (e.body as { code?: string } | undefined)?.code;
    if (code && MESSAGES[code]) return MESSAGES[code];
  }
  console.error(e);
  return "Nešto nije u redu. Probajte ponovo.";
}

const signInSchema = z.object({
  email: z.email("Email nije ispravan."),
  password: z.string().min(1, "Unesite lozinku."),
});

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  const p = signInSchema.safeParse({ email, password: form.get("password") });
  if (!p.success) return { error: p.error.issues[0]?.message, email };
  const next = safeNext(form.get("next"));
  try {
    const { user } = await auth.api.signInEmail({ body: p.data, headers: await headers() });
    const [chosen] = await db.select({ lang: settings.language, units: settings.units }).from(settings).where(eq(settings.userId, user.id));
    // What was picked as a visitor stays when nothing was picked in the settings yet.
    const changed = await rememberPrefs({ lang: chosen?.lang ?? undefined, units: chosen?.units ?? undefined });
    // The texts of another language come only with a page loaded anew, which a redirect here would not do.
    if (changed) return { open: next };
  } catch (e) {
    return { error: message(e), email };
  }
  redirect(next);
}

const signUpSchema = z
  .object({
    name: z.string().trim().min(1, "Unesite ime.").max(100),
    email: z.email("Email nije ispravan."),
    password: z.string().min(MIN_PASSWORD_LENGTH, `Lozinka mora imati bar ${MIN_PASSWORD_LENGTH} znakova.`).max(128),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { message: "Lozinke se ne poklapaju.", path: ["confirm"] });

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  const p = signUpSchema.safeParse({ name, email, password: form.get("password"), confirm: form.get("confirm") });
  if (!p.success) return { error: p.error.issues[0]?.message, name, email };
  try {
    await auth.api.signUpEmail({ body: { name: p.data.name, email: p.data.email, password: p.data.password }, headers: await headers() });
  } catch (e) {
    return { error: message(e), name, email };
  }
  // The same answer for an email that already has an account, so the form does not reveal who has one.
  return { sent: true };
}

export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/prijava");
}
