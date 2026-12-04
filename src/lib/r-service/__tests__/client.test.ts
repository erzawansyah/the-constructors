import http from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createRClient, type RCallLog } from "../client";
import { RServiceError } from "../errors";
import { createRClientFromEnv } from "../index";
import type { CfaRequest, EgaRequest } from "../schemas";

// All values below are TEST ONLY. They are not thresholds.
const egaRequest: EgaRequest = {
  embeddings: [
    [0.1, 0.2, 0.3],
    [0.4, 0.5, 0.6],
    [0.7, 0.8, 0.9],
  ],
  item_ids: ["a", "b", "c"],
  intended_dimensions: [0, 0, 1],
  config: {
    wto_threshold: 0.2,
    stability_threshold: 0.3,
    boot_iterations: 10,
    network_method: "m",
    community_algorithm: "c",
    random_seed: 1,
    uva_method: "mbr",
    bootstrap_type: "b",
  },
};

const cfaRequest: CfaRequest = {
  responses: [
    [1, 2],
    [2, 3],
    [3, 4],
  ],
  item_ids: ["a", "b"],
  model_specification: { factors: [{ name: "F1", items: ["a", "b"] }] },
  ordinal: true,
};

const egaResponse = {
  status: "success",
  uva: {
    removed_items: ["b"],
    removed_wto_scores: { b: { redundant_with: "a", wto: 0.5 } },
    reason: "r1",
    last_pass_discarded: false,
  },
  bootega: {
    removed_items: [],
    removed_stability_scores: {},
    reason: "r2",
    stability_per_item: { a: 0.9, c: 0.8 },
  },
  retained_items: ["a", "c"],
  nmi: { initial: 0.5, final: 0.6 },
};

const cfaSuccess = {
  status: "success",
  fit_variant: "scaled_robust",
  fit_indices: {
    chisq: 1,
    df: 1,
    pvalue: null,
    cfi: 0.9,
    tli: 0.9,
    rmsea: 0.1,
    rmsea_ci_lower: 0.0,
    rmsea_ci_upper: 0.2,
    srmr: 0.05,
  },
  loadings: { F1: { a: 0.7, b: 0.6 } },
  factor_correlations: {},
  warnings: [],
};

interface Seen {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}
type Reply = { status: number; body: string } | "hang";

let server: http.Server | undefined;
let seen: Seen[] = [];

async function start(reply: Reply | ((req: Seen) => Reply)): Promise<string> {
  seen = [];
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const entry: Seen = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      seen.push(entry);
      const r = typeof reply === "function" ? reply(entry) : reply;
      if (r === "hang") return;
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(r.body);
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const json = (status: number, value: unknown): Reply => ({ status, body: JSON.stringify(value) });

afterEach(async () => {
  const s = server;
  server = undefined;
  if (!s) return;
  s.closeAllConnections();
  await new Promise<void>((resolve) => s.close(() => resolve()));
});

async function caught(promise: Promise<unknown>): Promise<RServiceError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(RServiceError);
    return e as RServiceError;
  }
  throw new Error("expected the call to throw");
}

describe("R client", () => {
  it("sends the ega request and parses the response", async () => {
    const baseUrl = await start(json(200, egaResponse));
    const client = createRClient({ baseUrl, timeoutMs: 5000 });
    const out = await client.ega(egaRequest);
    expect(out.retained_items).toEqual(["a", "c"]);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("POST");
    expect(seen[0].url).toBe("/ega");
    expect(JSON.parse(seen[0].body)).toEqual(egaRequest);
  });

  it("sends the cfa request and returns success", async () => {
    const baseUrl = await start(json(200, cfaSuccess));
    const out = await createRClient({ baseUrl, timeoutMs: 5000 }).cfa(cfaRequest);
    expect(out.status).toBe("success");
    expect(seen[0].url).toBe("/cfa");
    expect(JSON.parse(seen[0].body)).toEqual(cfaRequest);
  });

  it("cfa warning is returned not thrown", async () => {
    const baseUrl = await start(
      json(200, {
        status: "warning",
        message: "Model did not converge",
        partial_fit_indices: {},
        lavaan_warnings: ["w"],
      }),
    );
    const out = await createRClient({ baseUrl, timeoutMs: 5000 }).cfa(cfaRequest);
    expect(out.status).toBe("warning");
  });

  it("http 400 is non-retryable and keeps the service message", async () => {
    const baseUrl = await start(
      json(400, { status: "error", message: "config.wto_threshold is null", request_id: "rid-1" }),
    );
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.httpStatus).toBe(400);
    expect(err.serviceMessage).toBe("config.wto_threshold is null");
    expect(err.requestId).toBe("rid-1");
  });

  it("http 401 is non-retryable and keeps the service message", async () => {
    const baseUrl = await start(
      json(401, { status: "error", message: "Unauthorized", request_id: "rid-401" }),
    );
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.httpStatus).toBe(401);
    expect(err.serviceMessage).toBe("Unauthorized");
    expect(err.requestId).toBe("rid-401");
  });

  it("http 404 is non-retryable and keeps the service message", async () => {
    const baseUrl = await start(
      json(404, { status: "error", message: "Not Found", request_id: "rid-404" }),
    );
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).cfa(cfaRequest));
    expect(err.retryable).toBe(false);
    expect(err.httpStatus).toBe(404);
    expect(err.serviceMessage).toBe("Not Found");
  });

  it("non-json body is non-retryable with the status in the message", async () => {
    const baseUrl = await start({ status: 404, body: "<html>Not Found</html>" });
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.httpStatus).toBe(404);
    expect(err.serviceMessage).toBeNull();
    expect(err.message).toContain("404");
  });

  it("401 with a non-json body is non-retryable with the status in the message", async () => {
    const baseUrl = await start({ status: 401, body: "nope" });
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.message).toContain("401");
  });

  it("200 with status error is non-retryable", async () => {
    const baseUrl = await start(json(200, { status: "error", message: "odd", request_id: "rid-2" }));
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.httpStatus).toBe(200);
    expect(err.serviceMessage).toBe("odd");
  });

  it("http 500 is retryable and keeps httpStatus and request id", async () => {
    const baseUrl = await start(
      json(500, { status: "error", message: "R failure", request_id: "rid-500" }),
    );
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(true);
    expect(err.httpStatus).toBe(500);
    expect(err.requestId).toBe("rid-500");
    expect(err.serviceMessage).toBe("R failure");
  });

  it("timeout aborts and is retryable", async () => {
    const baseUrl = await start("hang");
    const err = await caught(createRClient({ baseUrl, timeoutMs: 50 }).ega(egaRequest));
    expect(err.retryable).toBe(true);
    expect(err.httpStatus).toBeNull();
  });

  it("body outside the contract fails with the field path", async () => {
    const bad = { ...egaResponse, nmi: { initial: "x", final: 0.6 } };
    const baseUrl = await start(json(200, bad));
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(egaRequest));
    expect(err.retryable).toBe(false);
    expect(err.fieldPath).toBe("nmi.initial");
    expect(err.message).toContain("nmi.initial");
  });

  it("request outside the contract fails before any http call", async () => {
    const baseUrl = await start(json(200, egaResponse));
    const bad = { ...egaRequest, item_ids: ["a", "b"] };
    const err = await caught(createRClient({ baseUrl, timeoutMs: 5000 }).ega(bad));
    expect(err.retryable).toBe(false);
    expect(err.fieldPath).toBe("item_ids");
    expect(seen).toHaveLength(0);
  });

  it("no auth header is sent", async () => {
    // Explicit empty env: do not read the real R_SERVICE_TOKEN of the machine.
    vi.stubEnv("R_SERVICE_TOKEN", "");
    try {
      const baseUrl = await start(json(200, cfaSuccess));
      await createRClient({ baseUrl, timeoutMs: 5000 }).cfa(cfaRequest);
      expect(seen[0].headers.authorization).toBeUndefined();
      expect(seen[0].headers["content-type"]).toBe("application/json");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("logger never receives embeddings or responses", async () => {
    const baseUrl = await start(json(200, egaResponse));
    const logs: RCallLog[] = [];
    await createRClient({ baseUrl, timeoutMs: 5000, logger: (r) => logs.push(r) }).ega(egaRequest);
    expect(logs).toHaveLength(1);
    expect(logs[0].endpoint).toBe("ega");
    expect(logs[0].httpStatus).toBe(200);
    expect(logs[0].removed?.uva.b).toEqual({ redundant_with: "a", wto: 0.5 });
    const text = JSON.stringify(logs);
    expect(text).not.toContain("embeddings");
    expect(text).not.toContain("0.123");
    expect(text).not.toContain("0.4");
    expect(text).not.toContain("responses");
    expect(text.toLowerCase()).not.toContain("bearer");
  });

  it("logs once on a failed call", async () => {
    const baseUrl = await start(json(500, { status: "error", message: "m", request_id: "rid-9" }));
    const logs: RCallLog[] = [];
    await caught(createRClient({ baseUrl, timeoutMs: 5000, logger: (r) => logs.push(r) }).ega(egaRequest));
    expect(logs).toHaveLength(1);
    expect(logs[0].httpStatus).toBe(500);
    expect(logs[0].requestId).toBe("rid-9");
  });

  it("unset R_SERVICE_URL names the variable", () => {
    expect(() => createRClientFromEnv({ env: {} })).toThrow(/R_SERVICE_URL/);
    expect(() => createRClientFromEnv({ env: { R_SERVICE_URL: "  " } })).toThrow(/R_SERVICE_URL/);
  });

  it("health parses ok", async () => {
    const baseUrl = await start(json(200, { status: "ok", timestamp: "2026-01-01T00:00:00Z" }));
    const out = await createRClient({ baseUrl, timeoutMs: 5000 }).health();
    expect(out.status).toBe("ok");
    expect(seen[0].method).toBe("GET");
    expect(seen[0].url).toBe("/health");
  });

  it("a network error from an injected fetch is retryable", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const client = createRClient({ baseUrl: "http://127.0.0.1:1", timeoutMs: 5000, fetch: failing });
    const err = await caught(client.health());
    expect(err.retryable).toBe(true);
    expect(err.httpStatus).toBeNull();
    expect(err.cause).toBeInstanceOf(TypeError);
  });
});
