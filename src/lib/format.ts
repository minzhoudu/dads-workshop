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

export function money(value: number, currency = "RSD"): string {
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(value)} ${currency === "RSD" ? "din" : currency}`;
}

export function number(value: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function mm(value: number): string {
  return `${number(Math.round(value))} mm`;
}

export const statusLabels: Record<string, string> = {
  template: "Gotov projekat",
  draft: "U pripremi",
  quoted: "Ponuda poslata",
  in_progress: "U izradi",
  done: "Završeno",
};
