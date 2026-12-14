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
