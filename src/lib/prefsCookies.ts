import { cookies } from "next/headers";
import { DEFAULT_PREFS, LANG_COOKIE, UNITS_COOKIE, type Prefs } from "./i18n/prefs";

const YEAR_S = 365 * 24 * 60 * 60;

/** Keeps the chosen language and units in this browser; true when they were others until now. Only in server actions, which can set cookies. */
export async function rememberPrefs({ lang, units }: Partial<Prefs>): Promise<boolean> {
  const jar = await cookies();
  const was = [LANG_COOKIE, UNITS_COOKIE].map((name) => jar.get(name)?.value);
  const changed = (!!lang && lang !== (was[0] ?? DEFAULT_PREFS.lang)) || (!!units && units !== (was[1] ?? DEFAULT_PREFS.units));
  // Readable by scripts: the last-resort error page takes the language from it.
  const options = { path: "/", maxAge: YEAR_S, sameSite: "lax" } as const;
  if (lang) jar.set(LANG_COOKIE, lang, options);
  if (units) jar.set(UNITS_COOKIE, units, options);
  return changed;
}
