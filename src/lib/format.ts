import { tr } from "@/lib/i18n";
import { formatNumber, getPrefs, locale, mmPerUnit, toUnit } from "./i18n";
import { DINARS, type Currency } from "./currency";
import type { ProfileKind } from "./types";

export { toUnit };

export const KIND_LABELS: Record<ProfileKind, string> = {
  get square_tube() {
    return tr("Kvadratne cevi");
  },
  get rect_tube() {
    return tr("Pravougaone cevi");
  },
  get round_tube() {
    return tr("Okrugle cevi");
  },
  get angle() {
    return tr("Ugaonici");
  },
  get flat_bar() {
    return tr("Pljosnato gvožđe");
  },
  get round_bar() {
    return tr("Okruglo gvožđe");
  },
  get square_bar() {
    return tr("Kvadratno gvožđe");
  },
  u_channel: "U profili",
};

/** In English the month is a word: 3/4 is March to some and April to others. */
const MONTH = { sr: "numeric", en: "short" } as const;

/** Calendar date the way the current language writes it; fixed time zone so server and browser render the same. */
export function date(value: Date | string): string {
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: MONTH[getPrefs().lang], year: "numeric", timeZone: "Europe/Belgrade" }).format(
    new Date(value),
  );
}

/** Date and time of day, e.g. "13. 12. 2026. 14:05", in English "Dec 13, 2026, 14:05"; same fixed time zone. */
export function dateTime(value: Date | string): string {
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: MONTH[getPrefs().lang],
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Belgrade",
  }).format(new Date(value));
}

/** The sign or the short name that stands by an amount. */
export const moneyUnit = (currency: Currency) => (currency.code === "EUR" ? "€" : tr("din"));

/** Dinars are written whole, euros with cents. */
export const moneyDigits = (currency: Currency) => (currency.code === "EUR" ? 2 : 0);

/** An amount given in dinars, in the chosen currency. */
export function money(dinars: number, currency: Currency = DINARS): string {
  return `${number(dinars / currency.rate, moneyDigits(currency))} ${moneyUnit(currency)}`;
}

/** An amount in dinars as it stands in a field, in the chosen currency. */
export const inputMoney = (dinars: number, currency: Currency) =>
  inputNumber(currency.code === "EUR" ? Math.round((dinars / currency.rate) * 100) / 100 : dinars);

/** A typed amount of the chosen currency, in dinars; null when it is not a number. */
export function parseMoney(text: string, currency: Currency): number | null {
  const n = parseNumber(text);
  return n === null || currency.code === "RSD" ? n : Math.round(n * currency.rate * 100) / 100;
}

export function number(value: number, digits = 0): string {
  return formatNumber(value, digits, digits);
}

/** A quantity with as many decimals as it needs, two at most: "3", "2,5", "0,25". */
export function quantity(value: number): string {
  return formatNumber(value, 0, 2);
}

/**
 * A typed number, or null when it is not one. In Serbian the comma is the decimal sign and spaces are
 * ignored. A dot is the decimal sign too, unless it stands before groups of three digits, the way the
 * app writes thousands ("1.200"); with `dotDecimal` it always is, for small numbers like weights.
 * In English it is the other way round ("1,200.5").
 */
export function parseNumber(text: string, dotDecimal = false): number | null {
  const t = text.replace(/\s/g, "").replace("−", "-");
  if (getPrefs().lang === "en") {
    if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
  } else if (!dotDecimal && /^[-+]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

/** A number as it stands in a field: no signs between thousands, so typing in it is easy. */
export const inputNumber = (value: number) => (getPrefs().lang === "en" ? String(value) : String(value).replace(".", ","));

const TO_MM: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, '"': 25.4, "″": 25.4, ft: 304.8, "'": 304.8, "′": 304.8 };

/**
 * A typed length in mm, or null when it is not one: a plain number is in the chosen unit, and any
 * number can carry its own ("120 cm", "1,2 m", "4 ft"). With inches fractions work too: "39 3/8", "5/16".
 */
export function parseLength(text: string): number | null {
  const m = /^([-+−]?)(.*?)\s*(mm|cm|m|in|ft|["″'′])?$/i.exec(text.trim());
  if (!m || !m[2]) return null;
  const per = m[3] ? TO_MM[m[3].toLowerCase()] : mmPerUnit();
  const f = per >= 25.4 && per < 1000 ? /^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)$/.exec(m[2].trim()) : null;
  // "1.200" is a thousand two hundred only in millimeters; nobody writes thousands of the bigger units.
  const n = f ? Number(f[1] ?? 0) + Number(f[2]) / Number(f[3]) : /^[-+]/.test(m[2]) ? null : parseNumber(m[2], per !== 1);
  if (n === null || !Number.isFinite(n)) return null;
  return (m[1] === "-" || m[1] === "−" ? -1 : 1) * (per === 1 ? n : Math.round(n * per * 100) / 100);
}

/** A length in mm as it stands in a field, in the chosen unit. Sixteenths of an inch are written out in full. */
export function inputLength(mm: number): string {
  const { units } = getPrefs();
  if (units === "mm") return inputNumber(mm);
  const v = mm / mmPerUnit();
  if (units === "cm") return inputNumber(Math.round(v * 100) / 100);
  const sixteenth = Math.round(v * 16) / 16;
  return inputNumber(Math.abs(v - sixteenth) * 25.4 < 0.06 ? sixteenth : Math.round(v * 1000) / 1000);
}

/** A measure for an example of what can be typed: a round number near `mm` in the chosen unit. */
export const exampleLength = (mm: number) => inputNumber(getPrefs().units === "mm" ? mm : Math.round(mm / mmPerUnit()));

/** A length in mm as short as it can be, in the chosen unit but without its name: "960", "812,5". */
export function measure(value: number): string {
  const v = Math.round(value * 10) / 10;
  return getPrefs().units !== "mm" ? toUnit(value) : number(v, Number.isInteger(v) ? 0 : 1);
}

/** The same for what is not a length: degrees. */
export function short(value: number): string {
  const v = Math.round(value * 10) / 10;
  return number(v, Number.isInteger(v) ? 0 : 1);
}

export function mm(value: number): string {
  return `${toUnit(value)} ${getPrefs().units}`;
}

/** Lengths on the cut list: whole millimeters, and with inches fine enough that 47.25 in stays that. */
export const roundLength = (v: number) => (getPrefs().units === "in" ? Math.round(v * 5) / 5 : Math.round(v));

/** The word that goes with a number: plural(1, "šipka", "šipke", "šipki") → "šipka"; 3 → "šipke"; 5, 11, 12 → "šipki". */
export function plural(n: number, one: string, few: string, many: string): string {
  if (getPrefs().lang === "en") {
    if (n !== 1) return tr(many);
    // In some cases Serbian has one form where English has two: "na 1 tabli", "na 5 tabli".
    const single = tr(`${one}|1`);
    return single === `${one}|1` ? tr(one) : single;
  }
  const d = n % 10;
  const dd = n % 100;
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}

/** "1 deo", "3 dela", "5 delova". */
export function pieces(n: number): string {
  return `${n} ${plural(n, "deo", "dela", "delova")}`;
}

export const statusLabels: Record<string, string> = {
  get template() {
    return tr("Gotov projekat");
  },
  get draft() {
    return tr("U pripremi");
  },
  get quoted() {
    return tr("Ponuda poslata");
  },
  get in_progress() {
    return tr("U izradi");
  },
  get done() {
    return tr("Završeno");
  },
};
