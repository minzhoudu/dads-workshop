/**
 * Where to go after signing in: only a path inside the app, so a crafted link cannot send the user
 * elsewhere. The path is read the way a browser reads it ("/\site" and "/<tab>/site" are other
 * sites to it) and the result is checked again, since tidying a path can leave it starting with "//".
 */
export function safeNext(v: unknown): string {
  if (typeof v !== "string" || !v.startsWith("/")) return "/";
  const base = "http://app.invalid";
  try {
    const url = new URL(v, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
