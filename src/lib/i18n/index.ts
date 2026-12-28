import { DEFAULT_PREFS, type Prefs } from "./prefs";

/*
 * The app is written in Serbian and that text is the key of its translation: `tr("Sačuvaj")`.
 * A text without a translation stays Serbian; `npm run check:i18n` finds those.
 *
 * The language in use is one value for the whole module and not a React context, because text is also
 * put together in plain functions far from any component. In the browser it never changes without the
 * page being loaded again. On the server many requests share the module, so whatever starts a piece of
 * rendering sets it first: `activatePrefs` in server components, `usePrefs` in the client components
 * they render. Rendering between two awaits is not interrupted, so nobody else can change it meanwhile.
 */

export type Arg = string | number | boolean | null | undefined;

/** Serbian text → translation; `{0}`, `{1}`… stand for what is filled in. */
export type Dictionary = Record<string, string>;

export interface Translation {
  /** Everything the app itself says. */
  ui: Dictionary;
  /** Names of pieces, profiles and goods that the app gives; `#` stands for a number. */
  names: Dictionary;
  /** Titles of the ready-made projects. Only these are translated of all project names: the rest are the user's own words. */
  titles: Dictionary;
}

let current: Prefs = DEFAULT_PREFS;
let english: Translation = { ui: {}, names: {}, titles: {} };
let patterns: { re: RegExp; to: string }[] | null = null;
let backwards = new Map<Dictionary, Map<string, string>>();
const templates = new Map<string, string>();

export function setPrefs(next: Prefs) {
  if (next.lang === current.lang && next.units === current.units) return;
  current = next;
  templates.clear();
}

export const getPrefs = () => current;

export function setEnglish(next: Translation) {
  if (english === next) return;
  english = next;
  patterns = null;
  backwards = new Map();
  templates.clear();
}

const MM_PER = { mm: 1, cm: 10, in: 25.4 } as const;
export const mmPerUnit = () => MM_PER[current.units];

/** The most decimals a measure is shown with; whole millimeters stay whole ones. */
const DIGITS = { mm: 0, cm: 1, in: 2 } as const;

const LOCALE = { sr: "sr-Latn-RS", en: "en-US" } as const;
export const locale = () => LOCALE[current.lang];

const formats = new Map<string, Intl.NumberFormat>();
export function formatNumber(value: number, min: number, max: number): string {
  const key = `${current.lang}${min}${max}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(locale(), { minimumFractionDigits: min, maximumFractionDigits: max })));
  return f.format(value);
}

/** A length given in mm as a number in the chosen unit. With mm it has exactly `digits` decimals, otherwise as many as it needs. */
export function toUnit(mm: number, digits = 0): string {
  if (current.units === "mm") return formatNumber(mm, digits, digits);
  return formatNumber(mm / mmPerUnit(), 0, DIGITS[current.units] + digits);
}

/** "1.200,5" as the app writes numbers in Serbian; in English texts it is "1,200.5". */
const SR_NUMBER = String.raw`\d+(?:\.\d{3})*(?:,\d+)?`;
const EN_NUMBER = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const readSerbian = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const readEnglish = (s: string) => Number(s.replace(/,/g, ""));

// The thickness a sheet or a board is sold by is its name ("lim 1,5 mm") and stays as it is.
const GOODS = String.raw`(?:lima?|ploča|daska|šperploča|polikarbonata?|sheet|metal|plate|board|plywood|polycarbonate)(?: \([^)]*\))? [\d.,/]+ mm\b|[\d.,/]+ mm (?=sheet|wooden|beech|polycarbonate|vise)`;
const lengthsIn = (n: string) => new RegExp(`(${GOODS})|(?<![\\d.,×/])(${n}(?:\\s?[×x–]\\s?${n})*) ?mm\\b|\\bmm\\b`, "gi");
const SR_LENGTHS = lengthsIn(SR_NUMBER);
const EN_LENGTHS = lengthsIn(EN_NUMBER);

/** Millimeters written in a text itself ("Po 10 mm") in the chosen unit; what is filled in later comes converted. */
function inUnits(text: string, lang: Prefs["lang"]): string {
  if (current.units === "mm") return text;
  const { units } = current;
  const [n, read] = lang === "sr" ? [SR_NUMBER, readSerbian] : [EN_NUMBER, readEnglish];
  return text
    .replace(lang === "sr" ? SR_LENGTHS : EN_LENGTHS, (all: string, goods?: string, chain?: string) =>
      goods ? all : chain ? `${chain.replace(new RegExp(n, "g"), (x) => toUnit(read(x)))} ${units}` : units,
    )
    .replace(/milimetrima/g, units === "cm" ? "centimetrima" : "inčima")
    .replace(/millimeters/g, units === "cm" ? "centimeters" : "inches");
}

function template(text: string): string {
  let t = templates.get(text);
  if (t === undefined) {
    const to = current.lang === "en" ? english.ui[text] : undefined;
    t = to === undefined ? inUnits(text, "sr") : inUnits(to, "en");
    templates.set(text, t);
  }
  return t;
}

const fill = (t: string, args: readonly Arg[]) =>
  args.length ? t.replace(/\{(\d+)\}/g, (_, i: string) => (typeof args[+i] === "boolean" ? "" : String(args[+i] ?? ""))) : t;

/** A text of the app in the current language, with `{0}`, `{1}`… filled in. */
export function tr(text: string, ...args: Arg[]): string {
  return fill(template(text), args);
}

/** Marks a Serbian text kept in a constant, which is translated with `tr` where it is shown. */
export const key = (text: string) => text;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Text that arrives already put together in Serbian: what the server answers, notes of the generators.
 * The numbers in it are Serbian ones and its lengths are in mm.
 */
export function tx(text: string): string {
  if (!text || (current.lang === "sr" && current.units === "mm")) return text;
  if (current.lang === "sr") return inUnits(text, "sr");
  if (english.ui[text] !== undefined) return template(text);
  const name = localName(text);
  if (name !== text) return name;
  patterns ??= Object.entries(english.ui)
    .filter(([k]) => /\{\d\}/.test(k) && k.replace(/\{\d\}/g, "").replace(/[^\p{L}]/gu, "").length > 2)
    .sort((a, b) => b[0].replace(/\{\d\}/g, "").length - a[0].replace(/\{\d\}/g, "").length)
    .map(([k, to]) => ({
      re: new RegExp(
        `^${k
          .split(/\{\d\}/)
          .map(escape)
          .join("([\\s\\S]*?)")}$`,
      ),
      to: reorder(k, to),
    }));
  for (const { re, to } of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const args = m.slice(1);
    // "{0} × {1} mm": the numbers before the unit are lengths.
    const lengths = new Set([...to.matchAll(/\{\d\}(?:\s?[×–]\s?\{\d\})* mm\b/g)].flatMap((c) => [...c[0].matchAll(/\{(\d)\}/g)].map((x) => Number(x[1]))));
    return fill(
      inUnits(to, "en"),
      args.map((a, i) => (new RegExp(`^${SR_NUMBER}$`).test(a) ? (lengths.has(i) ? toUnit(readSerbian(a)) : numbersIn(a)) : tx(a))),
    );
  }
  return localName(inUnits(text, "sr"));
}

/** Matches are numbered as they stand in the Serbian text, whatever numbers its places have. */
function reorder(key: string, to: string): string {
  const order = [...key.matchAll(/\{(\d)\}/g)].map((m) => m[1]);
  return to.replace(/\{(\d)\}/g, (_, d: string) => `{${order.indexOf(d)}}`);
}

/** Decimal commas as points, for names and numbers written in Serbian. */
const numbersIn = (s: string) => s.replace(new RegExp(SR_NUMBER, "g"), (n) => (/[.,]/.test(n) ? n.replace(/[.,]/g, (c) => (c === "," ? "." : ",")) : n));

const NAME_NUMBER = /\d+(?:[.,]\d+)?/g;

function oneName(name: string, dictionary: Dictionary, lang: Prefs["lang"]): string {
  const key = name.replace(NAME_NUMBER, "#");
  let to: string | undefined;
  if (lang === "en") to = dictionary[key];
  else {
    let back = backwards.get(dictionary);
    if (!back) backwards.set(dictionary, (back = new Map(Object.entries(dictionary).map(([sr, en]) => [en, sr]))));
    to = back.get(key);
  }
  if (to === undefined) return name;
  const numbers = name.match(NAME_NUMBER) ?? [];
  let i = 0;
  return to.replace(/#/g, () => (numbers[i++] ?? "").replace(...((lang === "en" ? [",", "."] : [".", ","]) as [string, string])));
}

function nameIn(name: string, lang: Prefs["lang"]): string {
  if (!name) return name;
  const whole = oneName(name, english.names, lang);
  if (whole !== name) return whole;
  return name
    .split(/( › | – )/)
    .map((part) => {
      const link = /\s?⧉-?\d+$/.exec(part)?.[0] ?? "";
      return oneName(link ? part.slice(0, -link.length) : part, english.names, lang) + link;
    })
    .join("");
}

/**
 * A name the app gave to a piece, a sub-assembly, a profile, an article, its category or its unit, in
 * the current language; a name the user typed stays as it is. Sub-assemblies carry the whole path
 * ("Krilo › Ispuna ⧉2"). Works both ways: a project saved in English reads in Serbian again.
 */
export const localName = (name: string) => nameIn(name, current.lang);

/** The Serbian name behind one shown in the current language, for what the app itself recognises by its Serbian name. */
export const serbianName = (name: string) => nameIn(name, "sr");

const COPY = { sr: " (kopija)", en: " (copy)" } as const;

/** A project's name: a ready-made project's title in the current language, any other as it was typed. */
export function localTitle(name: string): string {
  const suffix = Object.values(COPY).find((s) => name.endsWith(s));
  if (suffix) return localTitle(name.slice(0, -suffix.length)) + COPY[current.lang];
  // Titles hold numbers of their own ("100×200"), so they are looked up whole.
  if (current.lang === "en") return english.titles[name] ?? name;
  return Object.keys(english.titles).find((sr) => english.titles[sr] === name) ?? name;
}
