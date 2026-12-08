const LOCALE = "sr-Latn-RS";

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
