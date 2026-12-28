import type { Metadata } from "next";
import { tr, tx } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import { and, asc, count, desc, eq, gt, isNotNull, isNull, max, sql } from "drizzle-orm";
import { Suspense } from "react";
import { DecisionButtons } from "@/components/admin/DecisionButtons";
import { PriceRefresh } from "@/components/admin/PriceRefresh";
import { stacked } from "@/components/stackedTable";
import { db } from "@/db";
import { catalogItems, events, profiles, projects, session, user } from "@/db/schema";
import { isAdminEmail } from "@/lib/admin";
import { EVENT_LABELS, type EventKind } from "@/lib/events";
import { date, dateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  activatePrefs(await prefs());
  return { title: tr("Administracija · Ćaletova radionica"), robots: { index: false } };
}

/** "Povuci cene" reads the shop slowly, as it asks for; its action runs within this page's limit (seconds). */
export const maxDuration = 120;

const EVENTS_SHOWN = 100;

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="card h-96 animate-pulse" />}>
      <Admin />
    </Suspense>
  );
}

async function Admin() {
  await requireAdmin();
  const perUser = db
    .select({ userId: projects.userId, n: count().as("n"), last: max(projects.updatedAt).as("last_project") })
    .from(projects)
    .where(isNotNull(projects.userId))
    .groupBy(projects.userId)
    .as("per_user");
  const seen = db
    .select({ userId: session.userId, last: max(session.updatedAt).as("last_session") })
    .from(session)
    .groupBy(session.userId)
    .as("seen");
  const week = sql`now() - interval '7 days'`;
  const [accounts, log, [{ newProjects }], [{ signIns }], [{ linkedProfiles }], [{ linkedItems }], [{ lastRefresh }]] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        status: user.status,
        createdAt: user.createdAt,
        projects: perUser.n,
        // Signing out removes the session, so the last saved project counts too.
        lastSeen: sql<string | null>`greatest(${perUser.last}, ${seen.last})`,
      })
      .from(user)
      .leftJoin(perUser, eq(perUser.userId, user.id))
      .leftJoin(seen, eq(seen.userId, user.id))
      .orderBy(asc(user.createdAt)),
    db.select().from(events).orderBy(desc(events.id)).limit(EVENTS_SHOWN),
    db
      .select({ newProjects: count() })
      .from(projects)
      .where(and(isNotNull(projects.userId), gt(projects.createdAt, week))),
    db
      .select({ signIns: count() })
      .from(events)
      .where(and(eq(events.kind, "signed_in"), gt(events.at, week))),
    db
      .select({ linkedProfiles: count() })
      .from(profiles)
      .where(and(isNull(profiles.userId), isNotNull(profiles.sourceUrl))),
    db
      .select({ linkedItems: count() })
      .from(catalogItems)
      .where(and(isNull(catalogItems.userId), isNotNull(catalogItems.sourceUrl))),
    db
      .select({ lastRefresh: max(events.at) })
      .from(events)
      .where(eq(events.kind, "prices_refreshed")),
  ]);
  activatePrefs(await prefs());
  const pending = accounts.filter((a) => a.status === "pending");
  const others = accounts.filter((a) => a.status !== "pending");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{tr("Administracija")}</h1>
        <p className="mt-1 text-sm text-steel-300">{tr("Novi nalozi, korisnici i dešavanja u aplikaciji. Ovu stranicu vidi samo administrator.")}</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={tr("Čeka odobrenje")} value={pending.length} strong={pending.length > 0} />
        <Tile label={tr("Aktivnih naloga")} value={accounts.filter((a) => a.status === "approved").length} />
        <Tile label={tr("Novih projekata (7 dana)")} value={newProjects} />
        <Tile label={tr("Prijava (7 dana)")} value={signIns} />
      </dl>

      <section className="card">
        <h2 className="card-title">{tr("Zahtevi za nalog")}</h2>
        {pending.length === 0 ? (
          <p className="text-sm text-steel-400">{tr("Nema novih zahteva.")}</p>
        ) : (
          <ul className="divide-y divide-steel-800">
            {pending.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="font-medium break-words">{a.name}</p>
                  <p className="text-sm break-all text-steel-300">{a.email}</p>
                  <p className="text-xs text-steel-500">{dateTime(a.createdAt)}</p>
                </div>
                <DecisionButtons userId={a.id} email={a.email} status={a.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <PriceRefresh linked={linkedProfiles + linkedItems} last={lastRefresh && dateTime(lastRefresh)} />

      <section className="card">
        <h2 className="card-title">{tr("Korisnici")}</h2>
        <table className={`table-base ${stacked.table}`}>
          <thead className="max-md:hidden">
            <tr>
              <th>{tr("Korisnik")}</th>
              <th>{tr("Nalog od")}</th>
              <th>{tr("Poslednja aktivnost")}</th>
              <th className="text-right">{tr("Projekata")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {others.map((a) => (
              <tr key={a.id} className={`${stacked.row} max-md:grid-cols-2`}>
                <td className={stacked.title}>
                  <span className="font-medium break-words">{a.name}</span>
                  {isAdminEmail(a.email) && <span className="ml-2 text-xs text-spark-400">{tr("administrator")}</span>}
                  {a.status === "blocked" && <span className="ml-2 text-xs text-red-300">{tr("blokiran")}</span>}
                  <span className="block text-xs break-all text-steel-400">{a.email}</span>
                </td>
                <td className={stacked.cell} data-label={tr("Nalog od")}>
                  {date(a.createdAt)}
                </td>
                <td className={stacked.cell} data-label={tr("Poslednja aktivnost")}>
                  {a.lastSeen ? dateTime(a.lastSeen) : "–"}
                </td>
                <td className={`text-right tabular-nums max-md:text-left ${stacked.cell}`} data-label={tr("Projekata")}>
                  {a.projects ?? 0}
                </td>
                <td className="text-right max-md:border-0 max-md:p-0 max-md:text-left">
                  {!isAdminEmail(a.email) && <DecisionButtons userId={a.id} email={a.email} status={a.status} projects={a.projects ?? 0} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 className="card-title">{tr("Dešavanja")}</h2>
        {log.length === 0 ? (
          <p className="text-sm text-steel-400">{tr("Još nema zabeleženih dešavanja.")}</p>
        ) : (
          <ul className="max-h-[32rem] divide-y divide-steel-800 overflow-y-auto text-sm">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2">
                <span className="w-36 shrink-0 text-steel-400 tabular-nums">{dateTime(e.at)}</span>
                <span className={`w-44 shrink-0 ${e.kind === "limited" ? "text-red-300" : e.kind === "registered" ? "text-spark-400" : ""}`}>
                  {EVENT_LABELS[e.kind as EventKind] ?? e.kind}
                  {e.detail && <span className="text-steel-400"> ({tx(e.detail)})</span>}
                </span>
                <span className="min-w-0 break-all text-steel-300">{e.who}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-steel-500">{tr("Poslednjih {0} dešavanja. Čuvaju se 90 dana, bez naziva projekata.", EVENTS_SHOWN)}</p>
      </section>
    </div>
  );
}

function Tile({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="card flex flex-col-reverse justify-end">
      <dt className="text-xs text-steel-400">{label}</dt>
      <dd className={`text-2xl font-semibold tabular-nums ${strong ? "text-spark-400" : ""}`}>{value}</dd>
    </div>
  );
}
