/**
 * Origin of a request from the proxy-forwarded headers. In production the
 * chain is Cloudflare -> cloudflared -> Caddy -> app, and Caddy keeps the
 * X-Forwarded-Proto / X-Forwarded-Host that cloudflared sets because it trusts
 * the private Compose network (deploy/Caddyfile, `trusted_proxies`).
 */

/** The read side of a Headers object. */
export interface HeaderReader {
  get(name: string): string | null;
}

/** First value of a possibly comma-separated header, trimmed; null when empty. */
function firstValue(value: string | null): string | null {
  if (value === null) return null;
  const first = value.split(",")[0].trim();
  return first === "" ? null : first;
}

/**
 * `<proto>://<host>`. Without a forwarded protocol the request reached
 * Next.js directly (local development), so the protocol is http.
 * Throws when the request has no host.
 */
export function requestOrigin(h: HeaderReader): string {
  const host = firstValue(h.get("x-forwarded-host")) ?? firstValue(h.get("host"));
  if (host === null) throw new Error("The request has no host header; cannot build share URLs.");
  const proto = firstValue(h.get("x-forwarded-proto")) ?? "http";
  return `${proto}://${host}`;
}
