/** What prices can be shown and typed in. They are always kept in dinars, as the shop has them. */
export const CURRENCIES = ["RSD", "EUR"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export interface Currency {
  code: CurrencyCode;
  /** Dinars in one of it. */
  rate: number;
}

export const DINARS: Currency = { code: "RSD", rate: 1 };

/** Dinars for a euro until the user sets their own rate; also the default in the database. */
export const EUR_RATE = 117.2;
/** Wide enough for any real rate, and narrow enough to catch a misplaced decimal sign. */
export const EUR_RATE_MIN = 20;
export const EUR_RATE_MAX = 1000;

export const currencyOf = (code: string, eurRate: number): Currency => (code === "EUR" ? { code, rate: eurRate } : DINARS);
