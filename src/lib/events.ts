import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";

export const EVENT_LABELS = {
  registered: "Nov zahtev za nalog",
  approved: "Nalog odobren",
  rejected: "Zahtev odbijen",
  blocked: "Nalog blokiran",
  unblocked: "Nalog odblokiran",
  account_deleted: "Nalog obrisan",
  signed_in: "Prijava",
  limited: "Previše pokušaja",
  prices_refreshed: "Cene povučene",
  project_created: "Nov projekat",
  project_deleted: "Projekat obrisan",
} as const;

export type EventKind = keyof typeof EVENT_LABELS;

const KEEP_DAYS = 90;

/**
 * Notes something that happened. Project names are customers' business and are left out. A note that
 * cannot be written never stops the thing it is about.
 */
export async function logEvent(kind: EventKind, e: { who: string; userId?: string; detail?: string }) {
  try {
    await db.insert(events).values({ kind, who: e.who, userId: e.userId ?? null, detail: e.detail ?? "" });
    await db.delete(events).where(lt(events.at, sql`now() - make_interval(days => ${KEEP_DAYS})`));
  } catch (err) {
    console.error("logEvent", err);
  }
}
