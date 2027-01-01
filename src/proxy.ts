import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_PREFS, isLang, isUnits, LANG_COOKIE, prefsKey, UNITS_COOKIE } from "@/lib/i18n/prefs";

/** Pages only for those signed in, besides `/` itself. */
const PRIVATE = /^\/(novi|cenovnik|projekti|admin|podesavanja)(\/|$)/;

/**
 * Shows each page in the language and units from the user's cookies: every page exists once for each
 * pair of them (`app/[prefs]`), under an address the user never sees.
 *
 * Also sends visitors without a session cookie to the sign-in page before any page work starts; at `/`
 * they see the start page instead.
 * It only looks for the cookie: pages and server actions still check the session itself. Actions are
 * let through, so that a save from an open editor can answer that the sign-in ran out; a redirect
 * would take the editor, with everything unsaved in it, to the sign-in page.
 */
export function proxy(request: NextRequest) {
  const lang = request.cookies.get(LANG_COOKIE)?.value;
  const units = request.cookies.get(UNITS_COOKIE)?.value;
  const root = `/${prefsKey({ lang: isLang(lang) ? lang : DEFAULT_PREFS.lang, units: isUnits(units) ? units : DEFAULT_PREFS.units })}`;
  const { search } = request.nextUrl;
  // An action sent from a page that does not have it, such as the last save of a project just left, is
  // passed on by Next to the file of a page that does: `/[prefs]/projekti/[id]`, with the names in brackets.
  const pathname = request.nextUrl.pathname.replace(/^\/(\[|%5B)prefs(\]|%5D)(?=\/|$)/i, "") || "/";
  const show = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path === "/" ? root : root + path;
    return NextResponse.rewrite(url);
  };

  if (getSessionCookie(request) || (request.method === "POST" && request.headers.has("next-action"))) return show(pathname);
  // Visitors see the start page at the address of the app itself.
  if (pathname === "/") return show("/pocetna");
  if (!PRIVATE.test(pathname)) return show(pathname);
  const url = new URL("/prijava", request.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|_next/|_vercel/|favicon.ico$).*)"],
};
