"use server";

import { and, eq, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { provisionUser } from "@/db/provision";
import { events, projects, session, user, verification } from "@/db/schema";
import { isAdminEmail } from "@/lib/admin";
import { logEvent, type EventKind } from "@/lib/events";
import { requireAdmin } from "@/lib/session";

const decision = z.enum(["approve", "reject", "block", "unblock"]);
export type Decision = z.infer<typeof decision>;

/** The state each decision starts from; one made on an outdated page finds no such account. */
const FROM = { approve: "pending", reject: "pending", block: "approved", unblock: "blocked" } as const;
const EVENT: Record<Decision, EventKind> = { approve: "approved", reject: "rejected", block: "blocked", unblock: "unblocked" };

/** The administrator's word on an account: let it in, refuse it, or shut it out and back in later. */
export async function decide(userId: string, what: Decision): Promise<{ ok: true } | { error: string }> {
  await requireAdmin();
  const p = z.object({ userId: z.string().min(1).max(100), what: decision }).safeParse({ userId, what });
  if (!p.success) return { error: "Neispravan zahtev." };
  const d = p.data;
  const gone = { error: "Nalog je u međuvremenu promenjen. Osvežite stranicu." };
  const here = and(eq(user.id, d.userId), eq(user.status, FROM[d.what]));

  const [target] = await db.select({ email: user.email }).from(user).where(here);
  if (!target) return gone;
  if (d.what === "block" && isAdminEmail(target.email)) return { error: "Administratorski nalog ne može da se blokira." };

  if (d.what === "reject") {
    // A refused request leaves nothing behind; an account that never got in has no projects.
    const deleted = await db.delete(user).where(here).returning({ id: user.id });
    if (!deleted.length) return gone;
  } else {
    // The price list first: should it fail, the account is still waiting and can be approved again.
    if (d.what === "approve") await provisionUser(d.userId);
    const changed = await db
      .update(user)
      .set({ status: d.what === "block" ? "blocked" : "approved", updatedAt: new Date() })
      .where(here)
      .returning({ id: user.id });
    if (!changed.length) return gone;
    if (d.what === "block") await db.delete(session).where(eq(session.userId, d.userId));
  }
  await logEvent(EVENT[d.what], { userId: d.what === "reject" ? undefined : d.userId, who: target.email });
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Deletes an account with everything that is its own: projects, price list, profiles, saved parts,
 * settings, sign-ins, and its lines in the event log. Projects go first: their items point at the
 * account's own price list, which the account takes with it.
 */
export async function deleteAccount(userId: string): Promise<{ ok: true } | { error: string }> {
  const admin = await requireAdmin();
  const p = z.string().min(1).max(100).safeParse(userId);
  if (!p.success) return { error: "Neispravan zahtev." };
  const [target] = await db.select({ id: user.id, email: user.email }).from(user).where(eq(user.id, p.data));
  if (!target) return { error: "Nalog je već obrisan. Osvežite stranicu." };
  if (target.id === admin.id || isAdminEmail(target.email)) return { error: "Administratorski nalog ne može da se obriše." };

  await db.transaction(async (tx) => {
    await tx.delete(projects).where(eq(projects.userId, target.id));
    await tx.delete(events).where(or(eq(events.userId, target.id), eq(events.who, target.email)));
    await tx.delete(verification).where(eq(verification.identifier, target.email));
    await tx.delete(user).where(eq(user.id, target.id));
  });
  await logEvent("account_deleted", { userId: admin.id, who: admin.email });
  revalidatePath("/", "layout");
  return { ok: true };
}
