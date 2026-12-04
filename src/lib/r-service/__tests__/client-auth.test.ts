import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildHeaders, createRClient, type RCallLog } from "../client";
import type { RServiceError } from "../errors";

// TEST ONLY token. Not a real secret.
const TOKEN = "TEST-ONLY-token-4f9a1c";

describe("R client token header", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.R_SERVICE_TOKEN;
    delete process.env.R_SERVICE_TOKEN;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.R_SERVICE_TOKEN;
    else process.env.R_SERVICE_TOKEN = saved;
  });

  it("no header when R_SERVICE_TOKEN is unset", () => {
    const h = buildHeaders({});
    expect(h.authorization).toBeUndefined();
    expect(h["content-type"]).toBe("application/json");
    expect(buildHeaders().authorization).toBeUndefined();
  });

  it("no header when it is empty", () => {
    expect(buildHeaders({ R_SERVICE_TOKEN: "" }).authorization).toBeUndefined();
  });

  it("adds the Bearer header when set", async () => {
    expect(buildHeaders({ R_SERVICE_TOKEN: TOKEN }).authorization).toBe(
      `Bearer ${TOKEN}`,
    );
    process.env.R_SERVICE_TOKEN = TOKEN;
    let sent: Headers | undefined;
    const fake = (async (_url: unknown, init?: RequestInit) => {
      sent = new Headers(init?.headers);
      return new Response(
        JSON.stringify({ status: "ok", timestamp: "2026-01-01T00:00:00Z" }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    await createRClient({
      baseUrl: "http://127.0.0.1:1",
      timeoutMs: 5000,
      fetch: fake,
    }).health();
    expect(sent?.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("a failed call's error text does not contain the token", async () => {
    process.env.R_SERVICE_TOKEN = TOKEN;
    const logs: RCallLog[] = [];
    const fakes: Array<typeof fetch> = [
      (async () =>
        new Response(
          JSON.stringify({ status: "error", message: "Unauthorized", request_id: "r1" }),
          { status: 401 },
        )) as unknown as typeof fetch,
      (async () => new Response("nope", { status: 401 })) as unknown as typeof fetch,
      (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    ];
    for (const f of fakes) {
      const client = createRClient({
        baseUrl: "http://127.0.0.1:1",
        timeoutMs: 5000,
        fetch: f,
        logger: (r) => logs.push(r),
      });
      const err = (await client.health().catch((e: unknown) => e)) as RServiceError;
      expect(err.message).not.toContain(TOKEN);
      expect(JSON.stringify({ ...err, message: err.message })).not.toContain(TOKEN);
    }
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
    expect(logs).toHaveLength(3);
  });
});
