"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { provisionUser } from "@/db/provision";
import { session, user } from "@/db/schema";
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
