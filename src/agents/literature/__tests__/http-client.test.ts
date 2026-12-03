/**
 * Unit tests for the Literature_Tools HTTP client, request builders and
 * abstract helper (literature-agent Requirements 2.4-2.7, 2.9-2.12, 2.14,
 * 2.15, 2.19, 15.4).
 *
 * All values are TEST ONLY: fake base URLs on the reserved `.invalid` TLD, fake
 * keys, a fake contact address. Config comes from temporary directories written
 * with the config fixture helpers; `app-config/` is never modified. The limiter
 * clock is virtual (sleep advances it); no real network call is made. The
 * timeout case uses a short TEST ONLY timeout and a fetch that settles only when
 * its abort signal fires.
 */
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "@/lib/config/errors";
import { getByPath } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import { abstractFromInvertedIndex } from "../tools/abstract";
import {
  crossrefLookupRequest,
  crossrefResponseSchema,
} from "../tools/crossref";
import {
  HttpClient,
  type BaseUrlVariable,
  type FetchFn,
  type HttpEnv,
  type HttpOutcome,
} from "../tools/http-client";
import {
  openAlexSearchRequest,
  openAlexSearchResponseSchema,
} from "../tools/openalex";
import {
  RateLimiter,
  resetLimitersForTests,
  type LimiterClock,
  type LiteratureApi,
} from "../tools/rate-limiter";
import {
  semanticScholarPaperRequest,
  semanticScholarPaperSchema,
  semanticScholarSearchRequest,
  semanticScholarSearchResponseSchema,
} from "../tools/semantic-scholar";
import type { GetJsonRequest } from "../tools/works";

const OPENALEX_URL = "https://openalex.test-only.invalid/"; // TEST ONLY
const CROSSREF_URL = "https://crossref.test-only.invalid/"; // TEST ONLY
const S2_URL = "https://s2.test-only.invalid/"; // TEST ONLY
const OPENALEX_KEY = "TEST-ONLY-openalex-key-1"; // TEST ONLY
const S2_KEY = "TEST-ONLY-s2-key-2"; // TEST ONLY
const CONTACT = "contact-test-only@example.invalid"; // TEST ONLY
const START_MS = 1_700_000_000_000; // TEST ONLY, a whole second

const temp = useTempDirs();

function envOf(values: Record<string, string>): HttpEnv {
  return { get: (name) => values[name] };
}

const BASE_ENV: Record<string, string> = {
  OPENALEX_API_URL: OPENALEX_URL,
  CROSSREF_API_URL: CROSSREF_URL,
  SEMANTIC_SCHOLAR_API_URL: S2_URL,
};

interface FakeClock extends LimiterClock {
  now: number;
}

function fakeClock(): FakeClock {
  const clock: FakeClock = {
    now: START_MS,
    nowMs: () => clock.now,
    sleep: (ms) => {
      clock.now += ms;
      return Promise.resolve();
    },
  };
  return clock;
}

interface FetchCall {
  url: URL;
  headers: Record<string, string>;
  startMs: number;
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function fakeFetch(
  clock: FakeClock,
  script: (call: FetchCall, signal: AbortSignal) => Promise<Response>,
): { fetch: FetchFn; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetch: FetchFn = (url, init) => {
    const call = { url, headers: init.headers, startMs: clock.now };
    calls.push(call);
    return script(call, init.signal);
  };
  return { fetch, calls };
}

interface RuntimeValues {
  timeout?: number | null;
  interval?: number | null;
  maxResults?: number | null;
}

/** Writes a temp runtime config with TEST ONLY values for every literature_tools key. */
function runtimeConfig(values: RuntimeValues = {}): LoadOptions {
  const data = YAML.parse(readCommittedConfigText("runtime")) as {
    literature_tools: Record<string, unknown>;
  };
  const timeout = values.timeout === undefined ? 5 : values.timeout; // TEST ONLY
  const interval = values.interval === undefined ? 1 : values.interval; // TEST ONLY
  for (const api of ["openalex", "crossref", "semantic_scholar"]) {
    data.literature_tools[api] = {
      timeout_seconds: timeout,
      min_interval_seconds: interval,
    };
  }
  data.literature_tools.max_results_per_search =
    values.maxResults === undefined ? 7 : values.maxResults; // TEST ONLY
  const dir = temp.writeConfigDir({ runtime: data });
  return { configDir: dir };
}

const BASE_VARIABLE: Record<LiteratureApi, BaseUrlVariable> = {
  openalex: "OPENALEX_API_URL",
  crossref: "CROSSREF_API_URL",
  semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
};

function clientFor(
  api: LiteratureApi,
  args: {
    fetch: FetchFn;
    env: HttpEnv;
    clock: FakeClock;
    config: LoadOptions;
    limiter?: RateLimiter;
  },
): { client: HttpClient; limiter: RateLimiter } {
  const limiter = args.limiter ?? new RateLimiter(args.clock);
  return {
    limiter,
    client: new HttpClient({
      api,
      baseUrlVariable: BASE_VARIABLE[api],
      fetch: args.fetch,
      env: args.env,
      limiter,
      clock: args.clock,
      config: args.config,
    }),
  };
}

const SECRETS = [OPENALEX_KEY, S2_KEY, CONTACT, encodeURIComponent(CONTACT)];

function expectNoSecrets(value: unknown): void {
  const text = JSON.stringify(value);
  for (const secret of SECRETS) expect(text).not.toContain(secret);
  expect(text).not.toContain("test-only.invalid");
}

function expectError(
  outcome: HttpOutcome<unknown>,
  code: string,
  status: number | null,
): string {
  expect(outcome.kind).toBe("error");
  if (outcome.kind !== "error") throw new Error("unreachable");
  expect(outcome.code).toBe(code);
  expect(outcome.status).toBe(status);
  return outcome.message;
}

const EMPTY_OPENALEX = { results: [] };

beforeEach(() => {
  resetLimitersForTests();
});

describe("OpenAlex request", () => {
  it("sends the key as a bearer header and no api_key parameter when set", () => {
    const req = openAlexSearchRequest(
      { query: "TEST ONLY query", perPage: 3 },
      envOf({ ...BASE_ENV, OPENALEX_API_KEY: OPENALEX_KEY }),
    );
    expect(req.headers).toEqual({ Authorization: `Bearer ${OPENALEX_KEY}` });
    expect(Object.keys(req.query)).not.toContain("api_key");
    expect(JSON.stringify(req.query)).not.toContain(OPENALEX_KEY);
  });

  it("sends no Authorization header when the key is unset or empty", () => {
    for (const env of [envOf({}), envOf({ OPENALEX_API_KEY: "" })]) {
      const req = openAlexSearchRequest({ query: "q", perPage: 3 }, env);
      expect(req.headers).toEqual({});
      expect(Object.keys(req.query)).not.toContain("api_key");
    }
  });

  it("carries no mailto and no contact value when LITERATURE_CONTACT_EMAIL is set", () => {
    const req = openAlexSearchRequest(
      { query: "q", perPage: 3 },
      envOf({
        LITERATURE_CONTACT_EMAIL: CONTACT,
        OPENALEX_API_KEY: OPENALEX_KEY,
      }),
    );
    expect(Object.keys(req.query)).not.toContain("mailto");
    const text = JSON.stringify(req);
    expect(text).not.toContain(CONTACT);
    expect(text).not.toContain(encodeURIComponent(CONTACT));
  });

  it("puts the bearer header and the encoded query on the wire, with no contact value", async () => {
    const clock = fakeClock();
    const env = envOf({
      ...BASE_ENV,
      OPENALEX_API_KEY: OPENALEX_KEY,
      LITERATURE_CONTACT_EMAIL: CONTACT,
    });
    const { fetch, calls } = fakeFetch(clock, () =>
      Promise.resolve(jsonResponse(EMPTY_OPENALEX)),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "a b&c/d", perPage: 3 }, env),
      schema: openAlexSearchResponseSchema,
    });
    expect(outcome.kind).toBe("ok");
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.url.origin + call.url.pathname).toBe(`${OPENALEX_URL}works`);
    expect(call.url.searchParams.get("search")).toBe("a b&c/d");
    expect(call.url.searchParams.has("api_key")).toBe(false);
    expect(call.url.searchParams.has("mailto")).toBe(false);
    expect(call.headers).toEqual({ Authorization: `Bearer ${OPENALEX_KEY}` });
    expect(call.url.href).not.toContain("test-only%40");
    expect(JSON.stringify(call)).not.toContain(CONTACT);
  });

  it("passes max_results_per_search as per_page", () => {
    const perPage = getByPath(
      "runtime",
      "literature_tools.max_results_per_search",
      runtimeConfig({ maxResults: 4 }),
    ) as number;
    const req = openAlexSearchRequest({ query: "q", perPage }, envOf({}));
    expect(req.query.per_page).toBe("4");
  });
});

describe("Crossref request", () => {
  it("sends mailto only when LITERATURE_CONTACT_EMAIL is set", () => {
    const doi = "10." + "0" + "/test-only-1"; // TEST ONLY
    const withMail = crossrefLookupRequest(
      { doi },
      envOf({ LITERATURE_CONTACT_EMAIL: CONTACT }),
    );
    expect(withMail.query).toEqual({ mailto: CONTACT });
    expect(withMail.pathSegments).toEqual(["works", doi]);
    expect(withMail.notFoundOn404).toBe(true);

    for (const env of [envOf({}), envOf({ LITERATURE_CONTACT_EMAIL: "" })]) {
      expect(crossrefLookupRequest({ doi }, env).query).toEqual({});
    }
  });

  it("encodes the DOI as one path segment on the wire and maps 404 to not_found", async () => {
    const clock = fakeClock();
    const env = envOf({ ...BASE_ENV, LITERATURE_CONTACT_EMAIL: CONTACT });
    const { fetch, calls } = fakeFetch(clock, () =>
      Promise.resolve(new Response("", { status: 404 })),
    );
    const { client } = clientFor("crossref", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...crossrefLookupRequest({ doi: "10." + "0" + "/test-only-2" }, env),
      schema: crossrefResponseSchema,
    });
    expect(outcome).toEqual({ kind: "not_found", status: 404 });
    expect(calls[0].url.pathname).toBe("/works/10.0%2Ftest-only-2");
    expect(calls[0].url.searchParams.get("mailto")).toBe(CONTACT);
    expect(calls[0].headers).toEqual({});
  });

  it("treats 404 as http_status when the request does not ask for not_found", async () => {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    const { fetch } = fakeFetch(clock, () =>
      Promise.resolve(new Response("", { status: 404 })),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    });
    expectError(outcome, "http_status", 404);
  });
});

describe("Semantic Scholar requests", () => {
  it("send x-api-key only when SEMANTIC_SCHOLAR_API_KEY is set", () => {
    const withKey = envOf({ SEMANTIC_SCHOLAR_API_KEY: S2_KEY });
    const search = semanticScholarSearchRequest(
      { query: "q", limit: 5 },
      withKey,
    );
    const paper = semanticScholarPaperRequest({ paperId: "p1" }, withKey);
    expect(search.headers).toEqual({ "x-api-key": S2_KEY });
    expect(paper.headers).toEqual({ "x-api-key": S2_KEY });
    expect(search.query.limit).toBe("5");

    for (const env of [envOf({}), envOf({ SEMANTIC_SCHOLAR_API_KEY: "" })]) {
      expect(
        semanticScholarSearchRequest({ query: "q", limit: 5 }, env).headers,
      ).toEqual({});
      expect(
        semanticScholarPaperRequest({ paperId: "p1" }, env).headers,
      ).toEqual({});
    }
  });

  it("passes max_results_per_search as limit and encodes the paper id", async () => {
    const clock = fakeClock();
    const env = envOf({ ...BASE_ENV, SEMANTIC_SCHOLAR_API_KEY: S2_KEY });
    const config = runtimeConfig({ maxResults: 6 });
    const limit = getByPath(
      "runtime",
      "literature_tools.max_results_per_search",
      config,
    ) as number;
    const { fetch, calls } = fakeFetch(clock, (call) =>
      Promise.resolve(
        jsonResponse(call.url.pathname.endsWith("search") ? { data: [] } : {}),
      ),
    );
    const { client } = clientFor("semantic_scholar", {
      fetch,
      env,
      clock,
      config,
    });
    const search = await client.getJson({
      ...semanticScholarSearchRequest({ query: "q", limit }, env),
      schema: semanticScholarSearchResponseSchema,
    });
    const paper = await client.getJson({
      ...semanticScholarPaperRequest({ paperId: "a/b?c" }, env),
      schema: semanticScholarPaperSchema,
    });
    expect(search.kind).toBe("ok");
    expect(paper.kind).toBe("ok");
    expect(calls[0].url.searchParams.get("limit")).toBe("6");
    expect(calls[0].headers).toEqual({ "x-api-key": S2_KEY });
    expect(calls[1].url.pathname).toBe("/graph/v1/paper/a%2Fb%3Fc");
  });
});

describe("HTTP status mapping", () => {
  async function openAlexWithStatus(
    status: number,
    headers?: HeadersInit,
  ): Promise<{ outcome: HttpOutcome<unknown>; secretsChecked: void }> {
    const clock = fakeClock();
    const env = envOf({ ...BASE_ENV, OPENALEX_API_KEY: OPENALEX_KEY });
    const { fetch } = fakeFetch(clock, () =>
      Promise.resolve(new Response("body TEST ONLY", { status, headers })),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    });
    expectNoSecrets(outcome);
    return { outcome, secretsChecked: undefined };
  }

  it.each([401, 403])("maps OpenAlex %i to http_status", async (status) => {
    const { outcome } = await openAlexWithStatus(status);
    const message = expectError(outcome, "http_status", status);
    expect(message).toBe(`The openalex API answered with status ${status}.`);
  });

  it("maps OpenAlex 429 to rate_limited", async () => {
    const { outcome } = await openAlexWithStatus(429);
    const message = expectError(outcome, "rate_limited", 429);
    expect(message).toBe("The openalex API answered with status 429.");
  });

  it("maps any other non-200 status to http_status", async () => {
    const { outcome } = await openAlexWithStatus(500);
    expectError(outcome, "http_status", 500);
  });

  it("maps a body that is not JSON to invalid_body", async () => {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    const { fetch } = fakeFetch(clock, () =>
      Promise.resolve(new Response("not json TEST ONLY", { status: 200 })),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    });
    const message = expectError(outcome, "invalid_body", 200);
    expect(message).not.toContain("TEST ONLY");
  });

  it("maps a body that fails the schema to invalid_body naming the API and the issue path", async () => {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    const { fetch } = fakeFetch(clock, () =>
      Promise.resolve(jsonResponse({ results: "TEST ONLY not an array" })),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    });
    const message = expectError(outcome, "invalid_body", 200);
    expect(message).toBe(
      'The openalex response body does not match the expected shape at "results".',
    );
    expect(message).not.toContain("TEST ONLY");
  });
});

describe("network failures and timeouts", () => {
  it("maps a rejection whose message contains the request URL to fixed text", async () => {
    const clock = fakeClock();
    const env = envOf({ ...BASE_ENV, OPENALEX_API_KEY: OPENALEX_KEY });
    const { fetch } = fakeFetch(clock, (call) =>
      Promise.reject(
        new TypeError(`fetch failed for ${call.url.href} with ${OPENALEX_KEY}`),
      ),
    );
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig(),
    });
    const outcome = await client.getJson({
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    });
    const message = expectError(outcome, "network", null);
    expect(message).toBe(
      "The openalex request failed before a response arrived.",
    );
    expectNoSecrets(outcome);
  });

  it("maps a request that never settles to timeout naming the key", async () => {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    const { fetch } = fakeFetch(
      clock,
      (_call, signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    const { client } = clientFor("crossref", {
      fetch,
      env,
      clock,
      config: runtimeConfig({ timeout: 0.05 }), // TEST ONLY
    });
    const outcome = await client.getJson({
      ...crossrefLookupRequest({ doi: "10." + "0" + "/test-only-3" }, env),
      schema: crossrefResponseSchema,
    });
    const message = expectError(outcome, "timeout", null);
    expect(message).toBe(
      "The crossref request exceeded literature_tools.crossref.timeout_seconds.",
    );
  });
});

describe("unset base URL variable", () => {
  const cases: {
    api: LiteratureApi;
    variable: BaseUrlVariable;
    request: (env: HttpEnv) => GetJsonRequest;
    schema: Parameters<HttpClient["getJson"]>[0]["schema"];
  }[] = [
    {
      api: "openalex",
      variable: "OPENALEX_API_URL",
      request: (env) => openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    },
    {
      api: "crossref",
      variable: "CROSSREF_API_URL",
      request: (env) =>
        crossrefLookupRequest({ doi: "10." + "0" + "/test-only-4" }, env),
      schema: crossrefResponseSchema,
    },
    {
      api: "semantic_scholar",
      variable: "SEMANTIC_SCHOLAR_API_URL",
      request: (env) =>
        semanticScholarSearchRequest({ query: "q", limit: 1 }, env),
      schema: semanticScholarSearchResponseSchema,
    },
  ];

  it.each(cases)("$api: no fetch call and the variable is named", async (c) => {
    for (const value of [undefined, ""]) {
      const clock = fakeClock();
      const env = envOf(value === undefined ? {} : { [c.variable]: value });
      const { fetch, calls } = fakeFetch(clock, () =>
        Promise.resolve(jsonResponse({})),
      );
      const { client } = clientFor(c.api, {
        fetch,
        env,
        clock,
        config: runtimeConfig(),
      });
      const outcome = await client.getJson({
        ...c.request(env),
        schema: c.schema,
      });
      const message = expectError(outcome, "base_url_unset", null);
      expect(message).toBe(`Environment variable ${c.variable} is not set.`);
      expect(calls).toHaveLength(0);
    }
  });
});

describe("dot path segments", () => {
  it.each([".", "..", "%2e", "%2E%2e", ".%2E"])(
    "refuses %s with invalid_argument, no request and no config read",
    async (segment) => {
      const clock = fakeClock();
      const env = envOf(BASE_ENV);
      const { fetch, calls } = fakeFetch(clock, () =>
        Promise.resolve(jsonResponse({})),
      );
      // A config directory with no files: any config read would throw.
      const { client } = clientFor("semantic_scholar", {
        fetch,
        env,
        clock,
        config: { configDir: temp.writeConfigDir({}) },
      });
      const outcome = await client.getJson({
        pathSegments: ["graph", "v1", "paper", segment],
        query: {},
        schema: semanticScholarPaperSchema,
        notFoundOn404: true,
      });
      const message = expectError(outcome, "invalid_argument", null);
      expect(message).toBe(
        'A path argument is "." or ".." and cannot be sent as one path segment.',
      );
      expect(calls).toHaveLength(0);
    },
  );
});

describe("null literature_tools keys", () => {
  const clockless = (): {
    fetch: FetchFn;
    calls: FetchCall[];
    clock: FakeClock;
  } => {
    const clock = fakeClock();
    return {
      ...fakeFetch(clock, () => Promise.resolve(jsonResponse(EMPTY_OPENALEX))),
      clock,
    };
  };

  it("throws ConfigError naming the timeout key and sends no request", async () => {
    const { fetch, calls, clock } = clockless();
    const env = envOf(BASE_ENV);
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig({ timeout: null }),
    });
    const error: unknown = await client
      .getJson({
        ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
        schema: openAlexSearchResponseSchema,
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).key).toBe(
      "literature_tools.openalex.timeout_seconds",
    );
    expect((error as ConfigError).reason).toBe("unset");
    expect((error as ConfigError).message).toContain(
      "literature_tools.openalex.timeout_seconds",
    );
    expect(calls).toHaveLength(0);
  });

  it("throws ConfigError naming the interval key", async () => {
    const { fetch, calls, clock } = clockless();
    const env = envOf(BASE_ENV);
    const { client } = clientFor("semantic_scholar", {
      fetch,
      env,
      clock,
      config: runtimeConfig({ interval: null }),
    });
    const error: unknown = await client
      .getJson({
        ...semanticScholarSearchRequest({ query: "q", limit: 1 }, env),
        schema: semanticScholarSearchResponseSchema,
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).key).toBe(
      "literature_tools.semantic_scholar.min_interval_seconds",
    );
    expect(calls).toHaveLength(0);
  });

  it("throws ConfigError naming max_results_per_search when it is null", () => {
    expect(() =>
      getByPath(
        "runtime",
        "literature_tools.max_results_per_search",
        runtimeConfig({ maxResults: null }),
      ),
    ).toThrow(ConfigError);
    try {
      getByPath(
        "runtime",
        "literature_tools.max_results_per_search",
        runtimeConfig({ maxResults: null }),
      );
    } catch (e) {
      expect((e as ConfigError).key).toBe(
        "literature_tools.max_results_per_search",
      );
      expect((e as ConfigError).message).toContain(
        "literature_tools.max_results_per_search",
      );
    }
  });
});

describe("429 Retry-After delays the next start", () => {
  async function twoCalls(retryAfter: (clock: FakeClock) => string): Promise<{
    calls: FetchCall[];
    first: HttpOutcome<unknown>;
    clock: FakeClock;
  }> {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    let n = 0;
    const { fetch, calls } = fakeFetch(clock, () => {
      n += 1;
      return Promise.resolve(
        n === 1
          ? new Response("", {
              status: 429,
              headers: { "Retry-After": retryAfter(clock) },
            })
          : jsonResponse(EMPTY_OPENALEX),
      );
    });
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig({ interval: 1 }), // TEST ONLY
    });
    const request = {
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    };
    const first = await client.getJson(request);
    const second = await client.getJson(request);
    expect(second.kind).toBe("ok");
    return { calls, first, clock };
  }

  it("honours Retry-After in seconds", async () => {
    const { calls, first } = await twoCalls(() => "30");
    expectError(first, "rate_limited", 429);
    expect(calls).toHaveLength(2);
    expect(calls[1].startMs).toBeGreaterThanOrEqual(calls[0].startMs + 30_000);
  });

  it("honours Retry-After as an HTTP-date", async () => {
    const { calls, first } = await twoCalls((clock) =>
      new Date(clock.now + 45_000).toUTCString(),
    );
    expectError(first, "rate_limited", 429);
    expect(calls[1].startMs).toBeGreaterThanOrEqual(calls[0].startMs + 45_000);
  });

  it("waits only the minimum interval when Retry-After is absent", async () => {
    const clock = fakeClock();
    const env = envOf(BASE_ENV);
    let n = 0;
    const { fetch, calls } = fakeFetch(clock, () => {
      n += 1;
      return Promise.resolve(
        n === 1
          ? new Response("", { status: 429 })
          : jsonResponse(EMPTY_OPENALEX),
      );
    });
    const { client } = clientFor("openalex", {
      fetch,
      env,
      clock,
      config: runtimeConfig({ interval: 1 }),
    });
    const request = {
      ...openAlexSearchRequest({ query: "q", perPage: 1 }, env),
      schema: openAlexSearchResponseSchema,
    };
    await client.getJson(request);
    await client.getJson(request);
    expect(calls[1].startMs - calls[0].startMs).toBe(1_000);
  });
});

describe("abstractFromInvertedIndex", () => {
  it("rebuilds the text in position order", () => {
    expect(
      abstractFromInvertedIndex({ TEST: [0], ONLY: [1, 3], text: [2] }),
    ).toBe("TEST ONLY text ONLY");
  });

  it("returns null on a gap", () => {
    expect(abstractFromInvertedIndex({ TEST: [0], ONLY: [2] })).toBeNull();
  });

  it("returns null on a duplicate position", () => {
    expect(abstractFromInvertedIndex({ TEST: [0], ONLY: [0] })).toBeNull();
    expect(abstractFromInvertedIndex({ TEST: [0, 0] })).toBeNull();
  });

  it("returns null for absent and empty indexes", () => {
    expect(abstractFromInvertedIndex(null)).toBeNull();
    expect(abstractFromInvertedIndex(undefined)).toBeNull();
    expect(abstractFromInvertedIndex({})).toBeNull();
  });
});
