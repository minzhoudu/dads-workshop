import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isAdminEmail } from "@/lib/admin";
import { auth, sessionReader } from "@/lib/auth";

/**
 * The signed-in user, or null; an account no longer approved counts as signed out. Read once per
 * request however many components ask.
 *
 * The session is prolonged (once a day) only by server actions: a page cannot set the cookie, and the
 * database would then run ahead of it.
 */
export const getSession = cache(async () => read(!!(await headers()).get("next-action")));

/**
 * The same without prolonging the session, for actions that run behind an open editor: setting a
 * cookie makes Next render the page again, which would drop the editing mode and the undo history.
 */
export const getSessionQuietly = cache(async () => read(false));

async function read(prolong: boolean) {
  const request = { headers: await headers() };
  const s = await sessionReader.api.getSession({ ...request, query: { disableRefresh: true } });
  if (!s || s.user.status !== "approved") return null;
  if (prolong) await auth.api.getSession(request);
  return { id: s.user.id, name: s.user.name, email: s.user.email, admin: isAdminEmail(s.user.email) };
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** For pages: the signed-in user, or a redirect to the sign-in page. */
export async function getCurrentUser(): Promise<SessionUser> {
  const u = await getSession();
  if (!u) redirect("/prijava");
  return u;
}

/**
 * For server actions, which can be called directly with a forged request: every action checks
 * the session itself instead of trusting that the page it came from was protected.
 */
export async function requireUserId(): Promise<string> {
  return (await getCurrentUser()).id;
}

/** For the administrator's page and its actions; to everyone else they do not exist. */
export async function requireAdmin(): Promise<SessionUser> {
  const u = await getCurrentUser();
  if (!u.admin) notFound();
  return u;
}
