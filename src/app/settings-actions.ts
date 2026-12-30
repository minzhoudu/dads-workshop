"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { CURRENCIES, EUR_RATE_MAX, EUR_RATE_MIN } from "@/lib/currency";
import { LANGS, UNITS } from "@/lib/i18n/prefs";
import { rememberPrefs } from "@/lib/prefsCookies";
import { getSessionQuietly, requireUserId } from "@/lib/session";

const prefsSchema = z.object({ lang: z.enum(LANGS), units: z.enum(UNITS) });

/**
 * The language and units: a cookie, which the pages are shown by, and for those signed in also their
 * settings, from which another device gets them at sign-in. The caller then loads the page again.
 */
export async function savePrefs(input: z.infer<typeof prefsSchema>): Promise<{ ok: true } | { error: string }> {
  const parsed = prefsSchema.safeParse(input);
  if (!parsed.success) return { error: "Neispravan unos." };
  const { lang, units } = parsed.data;
  const user = await getSessionQuietly();
  if (user) await db.update(settings).set({ language: lang, units }).where(eq(settings.userId, user.id));
  await rememberPrefs({ lang, units });
  return { ok: true };
}

const currencySchema = z.object({ currency: z.enum(CURRENCIES), eurRate: z.number().min(EUR_RATE_MIN).max(EUR_RATE_MAX) });

/** What amounts are shown and typed in. Nothing stored changes: all of them stay in dinars. */
export async function saveCurrency(input: z.infer<typeof currencySchema>): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const parsed = currencySchema.safeParse(input);
  if (!parsed.success) return { error: "Neispravan unos." };
  await db.update(settings).set(parsed.data).where(eq(settings.userId, userId));
  // The price list and projects opened before come in the new currency when they are opened again.
  revalidatePath("/", "layout");
  return { ok: true };
}

const percent = z.number().min(0).max(1000);
const calculationSchema = z.object({
  laborRate: z.number().min(0).max(999_999_999),
  overheadPct: percent,
  markupPct: percent,
  // Wider than any saw blade there is, narrower than a mistake.
  kerfMm: z.number().min(0).max(20),
});

/** The values every calculation starts from. Projects with values of their own keep those. */
export async function saveCalculation(input: z.infer<typeof calculationSchema>): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const parsed = calculationSchema.safeParse(input);
  if (!parsed.success) return { error: "Neispravan unos." };
  await db.update(settings).set(parsed.data).where(eq(settings.userId, userId));
  // Projects opened before show the new prices when they are opened again.
  revalidatePath("/", "layout");
  return { ok: true };
}
