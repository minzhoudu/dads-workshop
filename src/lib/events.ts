import { tr } from "@/lib/i18n";
import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";

export const EVENT_LABELS = {
  get registered() {
    return tr("Nov zahtev za nalog");
  },
  get approved() {
    return tr("Nalog odobren");
  },
  get rejected() {
    return tr("Zahtev odbijen");
  },
  get blocked() {
    return tr("Nalog blokiran");
  },
  get unblocked() {
    return tr("Nalog odblokiran");
  },
  get account_deleted() {
    return tr("Nalog obrisan");
  },
  get signed_in() {
    return tr("Prijava");
  },
  get limited() {
    return tr("Previše pokušaja");
  },
  get prices_refreshed() {
    return tr("Cene povučene");
  },
  get project_created() {
    return tr("Nov projekat");
  },
  get project_deleted() {
    return tr("Projekat obrisan");
  },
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
