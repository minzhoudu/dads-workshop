import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends visitors without a session cookie to the sign-in page before any page work starts; at `/`
 * they see the start page instead.
 * It only looks for the cookie: pages and server actions still check the session itself. Actions are
 * let through, so that a save from an open editor can answer that the sign-in ran out; a redirect
 * would take the editor, with everything unsaved in it, to the sign-in page.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request) || (request.method === "POST" && request.headers.has("next-action"))) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  // Visitors see the start page at the address of the app itself.
  if (pathname === "/") return NextResponse.rewrite(new URL("/pocetna", request.url));
  const url = new URL("/prijava", request.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/", "/novi", "/cenovnik", "/projekti/:path*", "/admin"],
};
