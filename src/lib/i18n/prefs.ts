/*
 * What each user picks for themselves: the language and the unit lengths are shown and typed in.
 * Everything is stored in Serbian and in millimeters; these only change what is on the screen.
 */

export const LANGS = ["sr", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const UNITS = ["mm", "cm", "in"] as const;
export type Units = (typeof UNITS)[number];

export interface Prefs {
  lang: Lang;
  units: Units;
}

export const DEFAULT_PREFS: Prefs = { lang: "sr", units: "mm" };

export const LANG_COOKIE = "lang";
export const UNITS_COOKIE = "units";

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);
export const isUnits = (v: unknown): v is Units => UNITS.includes(v as Units);

/** The two together as one word ("en-in"), which stands for them in the address inside the app. */
export const prefsKey = (p: Prefs) => `${p.lang}-${p.units}`;
export const PREFS_KEYS = LANGS.flatMap((lang) => UNITS.map((units) => prefsKey({ lang, units })));

export function prefsOf(key: string | undefined): Prefs {
  const [lang, units] = (key ?? "").split("-");
  return { lang: isLang(lang) ? lang : DEFAULT_PREFS.lang, units: isUnits(units) ? units : DEFAULT_PREFS.units };
}
