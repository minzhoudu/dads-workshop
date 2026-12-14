import { fetchPublicHtml } from "./fetchPublic";

/**
 * Reads current retail prices from online steel shops. Server-only: it fetches other sites.
 *
 * Čelik Soko (celiksoko.rs) is read from its category listings, so a whole price list costs a
 * few requests; any other product link falls back to its own page (Čelik Soko markup or
 * schema.org price data). Requests to one site are spaced by its robots.txt Crawl-delay.
 */

export interface ShopPrice {
  /** Product name as the shop lists it. */
  name: string;
  /** Price of one sold unit (a whole bar for steel stock), VAT included, in RSD. */
  price: number;
  /** Bar length in metres when the product name states one ("… - 6 m", "… - 3m"). */
  barLengthM: number | null;
}

const CELIK_SOKO = "www.celiksoko.rs";

/** Listings that cover all of the shop's steel stock: tubes, flat and square bar, angles. */
const CELIK_SOKO_LISTINGS = [
  "https://www.celiksoko.rs/shop/Kvadratni%20profili",
  "https://www.celiksoko.rs/shop/Pravougaoni%20profili",
  "https://www.celiksoko.rs/shop/Cevi%20-%20Flah%20-%20Firiket",
  "https://www.celiksoko.rs/shop/Ostali%20bravarski%20profili",
];

/** celiksoko.rs asks crawlers for 10 s between requests. */
const CRAWL_DELAY_MS = 10_000;
const TIMEOUT_MS = 20_000;
const USER_AGENT = "Mozilla/5.0 (compatible; BravarskaRadionica/1.0; price list update)";

const MAX_BAR_M = 24;
/** The most the price list accepts for one entry; anything above it is a misread page. */
const MAX_PRICE = 10_000_000;
const realPrice = (v: number) => (v > 0 && v <= MAX_PRICE ? v : null);

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

/** "1,764.00Din" → 1764 */
export function parseDinars(text: string): number | null {
  const m = text.replace(/\s/g, "").match(/(\d[\d,]*(?:\.\d+)?)/);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, ""));
  return realPrice(v);
}

/** "Kvadratni profil 40 x 40 mm - 1,8 mm - 6 m" → 6; "Flah … - 3m" → 3 */
export function barLength(name: string): number | null {
  const m = name.match(/-\s*(\d+(?:[.,]\d+)?)\s*m\s*$/i);
  const v = m ? Number(m[1].replace(",", ".")) : 0;
  // Nothing is sold in bars longer than this; a longer "length" is a misread name.
  return v > 0 && v <= MAX_BAR_M ? v : null;
}

/** Canonical key for a product link: host without "www." plus path. */
export function productKey(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${decodeURIComponent(u.pathname).replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

/** Product cards of a Čelik Soko listing page, keyed by productKey. */
export function parseCelikSokoListing(html: string): Map<string, ShopPrice> {
  const out = new Map<string, ShopPrice>();
  const card =
    /<div class="default">[\s\S]*?<h3 class="product-name">[\s\S]*?<a href="(\/product\/[^"]+)">([^<]+)<\/a>[\s\S]*?<span class="price"><span class="uc-price">([^<]+)<\/span>/g;
  for (const m of html.matchAll(card)) {
    const key = productKey(`https://${CELIK_SOKO}${m[1]}`);
    const price = parseDinars(m[3]);
    if (!key || price === null) continue;
    const name = decode(m[2]);
    out.set(key, { name, price, barLengthM: barLength(name) });
  }
  return out;
}

/** The main product of a single product page. */
export function parseProductPage(html: string): ShopPrice | null {
  const title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const name = title ? decode(title[1].replace(/<[^>]+>/g, "")) : "";

  // Čelik Soko (Ubercart): the product's own price, not the "related products" sidebar.
  const sell = html.match(/sell-price"><span class="uc-price">([^<]+)<\/span>/);
  let price = sell ? parseDinars(sell[1]) : null;

  // Other shops: schema.org product data.
  if (price === null) {
    const meta = html.match(/itemprop="price"[^>]*content="([\d.,]+)"/) ?? html.match(/content="([\d.,]+)"[^>]*itemprop="price"/);
    const ld = html.match(/"price"\s*:\s*"?([\d.]+)"?/);
    const raw = meta?.[1] ?? ld?.[1];
    price = raw ? realPrice(Number(raw.replace(/,(?=\d{3}\b)/g, "").replace(",", "."))) : null;
  }
  if (price === null) return null;
  return { name, price, barLengthM: barLength(name) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type LookupResult = { ok: true; item: ShopPrice } | { ok: false; reason: string };

/**
 * Looks up the current price of every link. Links absent from the Čelik Soko listings are read
 * from their own pages. Returns one result per input link (keyed by the link as given).
 */
export async function lookupPrices(urls: string[]): Promise<Map<string, LookupResult>> {
  const results = new Map<string, LookupResult>();
  const wanted = new Map<string, string[]>(); // productKey → links
  for (const url of urls) {
    const key = productKey(url);
    if (!key) {
      results.set(url, { ok: false, reason: "neispravan link" });
      continue;
    }
    wanted.set(key, [...(wanted.get(key) ?? []), url]);
  }

  const lastHit = new Map<string, number>();
  async function politeFetch(url: string) {
    const host = new URL(url).hostname;
    const wait = (lastHit.get(host) ?? 0) + CRAWL_DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fetchPublicHtml(url, USER_AGENT, TIMEOUT_MS);
    } finally {
      lastHit.set(host, Date.now());
    }
  }

  const found = new Map<string, ShopPrice>();
  const needsSoko = [...wanted.keys()].some((k) => k.startsWith("celiksoko.rs/"));
  const listingErrors: string[] = [];
  if (needsSoko) {
    for (const listing of CELIK_SOKO_LISTINGS) {
      try {
        for (const [k, v] of parseCelikSokoListing(await politeFetch(listing))) found.set(k, v);
      } catch (e) {
        listingErrors.push(e instanceof Error ? e.message : String(e));
      }
      // Stop early once every wanted Čelik Soko product has been seen.
      if ([...wanted.keys()].every((k) => !k.startsWith("celiksoko.rs/") || found.has(k))) break;
    }
  }

  for (const [key, links] of wanted) {
    let res: LookupResult;
    const hit = found.get(key);
    if (hit) {
      res = { ok: true, item: hit };
    } else {
      try {
        const item = parseProductPage(await politeFetch(links[0]));
        res = item ? { ok: true, item } : { ok: false, reason: "cena nije pronađena na stranici" };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        res = { ok: false, reason: msg === "HTTP 404" ? "proizvod više ne postoji (404)" : `greška: ${msg}` };
      }
    }
    for (const l of links) results.set(l, res);
  }
  return results;
}
