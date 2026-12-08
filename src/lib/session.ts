import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";

/** The signed-in user, or null. Read once per request however many components ask. */
export const getSession = cache(async () => {
  const s = await auth.api.getSession({ headers: await headers() });
  return s ? { id: s.user.id, name: s.user.name, email: s.user.email } : null;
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
