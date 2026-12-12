/**
 * Reads a page from a link a user typed in. Server-only.
 *
 * The link may point anywhere, so the request is limited to public addresses on the standard web
 * ports: the address is checked when the connection is made (the one checked is the one connected
 * to, so a name cannot change its answer in between), again on every redirect, and the page is cut
 * off once it unpacks to more than a product page ever is.
 */
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const MAX_REDIRECTS = 4;
const MAX_BYTES = 5_000_000;

const notPublic = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  notPublic.addSubnet(net, bits, "ipv4");
/** The only IPv6 range given out for public use, less the parts of it that lead back to IPv4 or to nowhere. */
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const notPublicV6 = new BlockList();
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  notPublicV6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !notPublic.check(ip, "ipv4");
  if (v === 6) return publicV6.check(ip, "ipv6") && !notPublicV6.check(ip, "ipv6");
  return false;
}

export const NOT_PUBLIC = "link ne vodi na javnu internet adresu";

/** Resolves a name for the connection being made, giving up unless every address of it is public. */
const publicLookup: LookupFunction = (hostname, options, done) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return done(err, "", 4);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) return done(new Error(NOT_PUBLIC), "", 4);
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });
};

/** The link as a URL the server may open, or an error: http(s), the standard port, no name or password in it. */
export function publicUrl(link: string | URL, base?: URL): URL {
  const url = new URL(link, base);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(NOT_PUBLIC);
  if (url.port || url.username || url.password) throw new Error(NOT_PUBLIC);
  // A name is checked when it is resolved; a bare address is never resolved, so it is checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new Error(NOT_PUBLIC);
  return url;
}

function open(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const get = url.protocol === "https:" ? https.get : http.get;
    // A connection of its own: one kept open by someone else would skip the lookup.
    get(url, { headers, signal, agent: false, lookup: publicLookup }, resolve).on("error", reject);
  });
}

/** The page's text, unpacked, at most `maxBytes` of it: a small packed answer can unpack to gigabytes. */
export async function readLimited(body: NodeJS.ReadableStream, encoding: string, maxBytes: number, signal?: AbortSignal): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  const sink = new Writable({
    write(chunk: Buffer, _enc, next) {
      size += chunk.length;
      if (size > maxBytes) return next(new Error("stranica je prevelika"));
      chunks.push(chunk);
      next();
    },
  });
  const unpack =
    encoding === "gzip" || encoding === "x-gzip"
      ? createGunzip()
      : encoding === "br"
        ? createBrotliDecompress()
        : encoding === "deflate"
          ? createInflate()
          : encoding === "" || encoding === "identity"
            ? null
            : undefined;
  if (unpack === undefined) throw new Error("nepoznat format stranice");
  await (unpack ? pipeline(body, unpack, sink, { signal }) : pipeline(body, sink, { signal }));
  return Buffer.concat(chunks).toString("utf8");
}

/** The HTML at a user's link. `timeoutMs` covers everything: redirects, waiting and reading. */
export async function fetchPublicHtml(link: string, userAgent: string, timeoutMs: number): Promise<string> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = publicUrl(link);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await open(url, { "User-Agent": userAgent, Accept: "text/html,*/*;q=0.5", "Accept-Encoding": "gzip, br" }, signal);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      url = publicUrl(res.headers.location, url);
      continue;
    }
    if (status < 200 || status >= 300) {
      res.destroy();
      throw new Error(`HTTP ${status}`);
    }
    return readLimited(res, (res.headers["content-encoding"] ?? "").trim().toLowerCase(), MAX_BYTES, signal);
  }
  throw new Error("previše preusmeravanja");
}
