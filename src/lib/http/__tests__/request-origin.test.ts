/** Share-link origin from forwarded headers. Header values are TEST ONLY. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { requestOrigin } from "../request-origin";

const headersOf = (entries: Record<string, string>) => new Headers(entries);

describe("requestOrigin", () => {
  it("uses the forwarded https protocol and host (production behind the tunnel)", () => {
    expect(
      requestOrigin(
        headersOf({
          host: "app:3000",
          "x-forwarded-host": "app.example.test",
          "x-forwarded-proto": "https",
        }),
      ),
    ).toBe("https://app.example.test");
  });

  it("falls back to http and the Host header without forwarded headers (local)", () => {
    expect(requestOrigin(headersOf({ host: "localhost:3000" }))).toBe("http://localhost:3000");
  });

  it("takes the first value of comma-separated forwarded headers", () => {
    expect(
      requestOrigin(
        headersOf({
          host: "app:3000",
          "x-forwarded-host": "app.example.test, caddy",
          "x-forwarded-proto": "https, http",
        }),
      ),
    ).toBe("https://app.example.test");
  });

  it("production Caddy trusts the private network, so the forwarded https header reaches the app", () => {
    const caddyfile = readFileSync(join(process.cwd(), "deploy", "Caddyfile"), "utf8");
    // The global options block is the first block that starts at column 0 with "{".
    const global = /^\{\r?\n([\s\S]*?)^\}/m.exec(caddyfile)?.[1] ?? "";
    expect(global).toMatch(/servers\s*\{\s*trusted_proxies static private_ranges\s*\}/);
  });

  it("throws when the request has no host", () => {
    expect(() => requestOrigin(headersOf({}))).toThrow(
      "The request has no host header; cannot build share URLs.",
    );
  });
});
