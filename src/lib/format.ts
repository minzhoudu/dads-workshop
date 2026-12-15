import type { ProfileKind } from "./types";

const LOCALE = "sr-Latn-RS";

export const KIND_LABELS: Record<ProfileKind, string> = {
  square_tube: "Kvadratne cevi",
  rect_tube: "Pravougaone cevi",
  round_tube: "Okrugle cevi",
  angle: "Ugaonici",
  flat_bar: "Pljosnato gvožđe",
  round_bar: "Okruglo gvožđe",
  square_bar: "Kvadratno gvožđe",
  u_channel: "U profili",
};

/** Calendar date in Serbian format; fixed time zone so server and browser render the same. */
export function date(value: Date | string): string {
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Belgrade" }).format(new Date(value));
}

/** Date and time of day, e.g. "13. 12. 2026. 14:05"; same fixed time zone. */
export function dateTime(value: Date | string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Belgrade",
  }).format(new Date(value));
}

export function money(value: number, currency = "RSD"): string {
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(value)} ${currency === "RSD" ? "din" : currency}`;
}

export function number(value: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/** A quantity with as many decimals as it needs, two at most: "3", "2,5", "0,25". */
export function quantity(value: number): string {
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 }).format(value);
}

/**
 * A typed number, or null when it is not one. The comma is the decimal sign and spaces are ignored.
 * A dot is the decimal sign too, unless it stands before groups of three digits, the way the app
 * writes thousands ("1.200"); with `dotDecimal` it always is, for small numbers like weights.
 */
export function parseNumber(text: string, dotDecimal = false): number | null {
  const t = text.replace(/\s/g, "").replace("−", "-");
  if (!dotDecimal && /^[-+]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

/** A number as it stands in a field: the decimal comma, no thousands dots, so typing in it is easy. */
export const inputNumber = (value: number) => String(value).replace(".", ",");

/** A measure in mm as short as it can be: "960", "812,5". */
export function measure(value: number): string {
  const v = Math.round(value * 10) / 10;
  return number(v, Number.isInteger(v) ? 0 : 1);
}

export function mm(value: number): string {
  return `${number(Math.round(value))} mm`;
}

/** Serbian plural: plural(1, "šipka", "šipke", "šipki") → "šipka"; 3 → "šipke"; 5, 11, 12 → "šipki". */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}

/** "1 deo", "3 dela", "5 delova". */
export function pieces(n: number): string {
  return `${n} ${plural(n, "deo", "dela", "delova")}`;
}

export const statusLabels: Record<string, string> = {
  template: "Gotov projekat",
  draft: "U pripremi",
  quoted: "Ponuda poslata",
  in_progress: "U izradi",
  done: "Završeno",
};
