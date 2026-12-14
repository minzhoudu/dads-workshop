import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isAdminEmail } from "@/lib/admin";
import { auth } from "@/lib/auth";

/** The signed-in user, or null; an account no longer approved counts as signed out. Read once per request however many components ask. */
export const getSession = cache(async () => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s || s.user.status !== "approved") return null;
  return { id: s.user.id, name: s.user.name, email: s.user.email, admin: isAdminEmail(s.user.email) };
});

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
