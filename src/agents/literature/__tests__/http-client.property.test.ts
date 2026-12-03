/**
 * Property tests for the Http_Client (literature-agent, design "HTTP client").
 *
 * Property 3 validates Requirements 2.6, 2.16, 2.19.
 * Property 4 validates Requirements 2.1, 2.12, 7.2, 7.3.
 * Property 5 validates Requirements 2.13, 13.3 (uses also fc.chain via .chain, checked in
 * the same fast-check .d.ts).
 * Property 6 validates Requirements 2.5, 2.6, 2.15, 2.19, 12.5. It adds no new
 * fast-check name beyond fc.option (nil), fc.array, fc.constantFrom, fc.tuple,
 * fc.record and fc.asyncProperty, checked in node_modules/fast-check/lib/fast-check.d.ts.
 *
 * fast-check names used (fc.assert, fc.asyncProperty, fc.array, fc.record
 * (with requiredKeys), fc.constantFrom, fc.constant, fc.oneof, fc.boolean,
 * fc.integer, fc.double (noNaN, noDefaultInfinity), fc.string, fc.tuple,
 * fc.option (nil), fc.dictionary (maxKeys)) were
 * checked against the installed fast-check node_modules/fast-check/lib/types/fast-check.d.ts
 * (re-exports of the arbitrary modules); no other arbitrary is used.
 *
 * All values are TEST ONLY: base URLs use the reserved `.invalid` top-level domain,
 * secrets and the contact address are labeled fake, config values are written into a
 * temporary directory (never into app-config/). Seed: fixed at 20260101 (TEST ONLY),
 * the seed of the existing property tests. The clock is fake and virtual and the
 * fetch function is a fake that only records the URL. No network call.
 */
import fs from "node:fs";

import type { Message, StreamOptions } from "@strands-agents/sdk";
import fc from "fast-check";
import { beforeEach, describe, it } from "vitest";
import YAML from "yaml";
import { z } from "zod";

import { clearConfigCache } from "@/lib/config/loader";
import {
  configFilePath,
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { InterviewBrief } from "../../interviewer/brief-schema";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import { FatalLatch } from "../../structured/tool-loop-call";
import { MemorySink } from "../../trace/sink";
import { FakeModel, step } from "../../__tests__/fake-model";
import { MemoryCatalogWriter } from "../catalog-writer";
import { MemoryDecisionWriter } from "../decision-writer";
import { MemoryLiteratureInterruptSource } from "../interrupt-source";
import { createLiteratureCore, LiteratureBoundFailure } from "../literature";
import { parseDataBlock } from "../data-block";
import { normalizeDoi } from "../doi";
import { MemoryResearchStore } from "../research-store";
import {
  buildLiteratureTools,
  createSeqAllocator,
  createToolRecorder,
  type ToolDescriptions,
} from "../tools/tool-set";
import {
  crossrefLookupRequest,
  crossrefResponseSchema,
  mapCrossrefWork,
} from "../tools/crossref";
import {
  mapOpenAlexResults,
  OPENALEX_SELECT,
  openAlexSearchRequest,
  openAlexSearchResponseSchema,
} from "../tools/openalex";
import {
  HttpClient,
  type BaseUrlVariable,
  type FetchFn,
  type HttpEnv,
} from "../tools/http-client";
import {
  RateLimiter,
  resetLimitersForTests,
  type LimiterClock,
  type LiteratureApi,
} from "../tools/rate-limiter";
import {
  mapSemanticScholarPaper,
  mapSemanticScholarSearch,
  SEMANTIC_SCHOLAR_FIELDS,
  semanticScholarPaperRequest,
  semanticScholarPaperSchema,
  semanticScholarSearchRequest,
  semanticScholarSearchResponseSchema,
} from "../tools/semantic-scholar";
import type { WorkDraft } from "../tools/works";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const tempDirs = useTempDirs();

/** Characters that change URL structure when concatenated raw, plus non-ASCII text. */
const TRICKY_UNITS = [
  "/",
  "?",
  "#",
  "&",
  "%",
  " ",
  "=",
  "+",
  ";",
  ":",
  "@",
  "\\",
  "'",
  '"',
  "<",
  ">",
  "%2F",
  "%3F",
  "%23",
  "%26",
  "%25",
  "%20",
  "..",
  "é",
  "ß",
  "日",
  "本",
  "😀",
  "a",
  "Z",
  "0",
  "-",
  "_",
  ".",
] as const;
const unitArb = fc.constantFrom(...TRICKY_UNITS);

/** A non-empty text whose trimmed form is non-empty, as the tool input schemas require. */
const argArb: fc.Arbitrary<string> = fc
  .array(unitArb, { minLength: 1, maxLength: 12 })
  .map((parts) => parts.join(""))
  .filter((text) => text.trim() !== "");

/** A DOI that normalizes: no whitespace in the suffix (DOI_SHAPE). */
const doiArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.integer({ min: 0, max: 99_999 }),
    fc.array(
      unitArb.filter((u) => u !== " "),
      { minLength: 1, maxLength: 10 },
    ),
  )
  .map(([registrant, suffix]) => `10.${registrant}/${suffix.join("")}`);

/** TEST ONLY base URLs: with and without a path, with and without a trailing slash, with a port. */
const BASE_URLS = [
  "https://test-only-api.invalid",
  "https://test-only-api.invalid/",
  "https://test-only-api.invalid/api/v1",
  "https://test-only-api.invalid/api/v1/",
  "http://test-only-api.invalid:8081/prefix",
] as const;
const baseArb = fc.constantFrom(...BASE_URLS);

const envArb = fc.record({
  openAlexKey: fc.boolean(),
  semanticScholarKey: fc.boolean(),
  contactEmail: fc.boolean(),
});

const bases = fc.record({
  openalex: baseArb,
  crossref: baseArb,
  semantic_scholar: baseArb,
});

type ClientApi = LiteratureApi;

const BASE_URL_VARIABLE: Record<ClientApi, BaseUrlVariable> = {
  openalex: "OPENALEX_API_URL",
  crossref: "CROSSREF_API_URL",
  semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
};

/** Virtual clock: sleeping advances time at once, so no real timer runs. */
class FakeClock implements LimiterClock {
  now = 0;
  nowMs(): number {
    return this.now;
  }
  sleep(ms: number): Promise<void> {
    this.now += ms;
    return Promise.resolve();
  }
}

function makeHttpClientForTest(args: {
  api: ClientApi;
  env: HttpEnv;
  configDir: string;
  /** Raw response text; default is the JSON text of an empty object. */
  rawBody?: string;
}) {
  const captured: URL[] = [];
  const fetchFn: FetchFn = (input) => {
    captured.push(input);
    return Promise.resolve(
      new Response(args.rawBody ?? JSON.stringify({}), { status: 200 }),
    );
  };
  const clock = new FakeClock();
  const client = new HttpClient({
    api: args.api,
    baseUrlVariable: BASE_URL_VARIABLE[args.api],
    fetch: fetchFn,
    env: args.env,
    limiter: new RateLimiter(clock),
    clock,
    config: { configDir: args.configDir },
  });
  return { client, captured };
}

function basePathSegments(base: string): string[] {
  return new URL(base).pathname.split("/").filter((s) => s !== "");
}

interface Expectation {
  /** Fixed path segments after the base path, before the argument segment. */
  fixedSegments: readonly string[];
  /** Expected decoded argument segment, or null when the path holds no argument. */
  pathArgument: string | null;
  /** Exact expected query (key to decoded value). */
  query: Readonly<Record<string, string>>;
}

describe("Http_Client request URLs", () => {
  beforeEach(() => {
    resetLimitersForTests();
    clearConfigCache();
  });

  // Feature: literature-agent, Property 3: Request URLs encode every argument
  it("keeps the base origin, round-trips every argument and adds no query parameter", async () => {
    const runtimeData = YAML.parse(readCommittedConfigText("runtime")) as {
      literature_tools: Record<string, Record<string, number | null>>;
    };
    for (const api of ["openalex", "crossref", "semantic_scholar"] as const) {
      runtimeData.literature_tools[api].timeout_seconds = 5; // TEST ONLY
      runtimeData.literature_tools[api].min_interval_seconds = 1; // TEST ONLY
    }
    const configDir = tempDirs.writeConfigDir({ runtime: runtimeData });

    await fc.assert(
      fc.asyncProperty(
        argArb,
        argArb,
        doiArb,
        argArb,
        bases,
        envArb,
        async (openAlexQuery, s2Query, doi, paperId, baseUrls, setVars) => {
          const envValues: Record<string, string> = {
            OPENALEX_API_URL: baseUrls.openalex,
            CROSSREF_API_URL: baseUrls.crossref,
            SEMANTIC_SCHOLAR_API_URL: baseUrls.semantic_scholar,
          };
          if (setVars.openAlexKey)
            envValues.OPENALEX_API_KEY = "TEST ONLY openalex key";
          if (setVars.semanticScholarKey)
            envValues.SEMANTIC_SCHOLAR_API_KEY = "TEST ONLY s2 key";
          if (setVars.contactEmail)
            envValues.LITERATURE_CONTACT_EMAIL = "test-only@example.invalid";
          const env = {
            get: (name: string): string | undefined => envValues[name],
          };

          const cases: {
            api: ClientApi;
            label: string;
            request: ReturnType<typeof openAlexSearchRequest>;
            expected: Expectation;
          }[] = [
            {
              api: "openalex",
              label: "openalex search",
              request: openAlexSearchRequest(
                { query: openAlexQuery, perPage: 7 },
                env,
              ),
              expected: {
                fixedSegments: ["works"],
                pathArgument: null,
                query: {
                  search: openAlexQuery,
                  per_page: "7",
                  select: OPENALEX_SELECT,
                },
              },
            },
            {
              api: "crossref",
              label: "crossref lookup",
              request: crossrefLookupRequest({ doi }, env),
              expected: {
                fixedSegments: ["works"],
                pathArgument: normalizeDoi(doi),
                query: setVars.contactEmail
                  ? { mailto: "test-only@example.invalid" }
                  : {},
              },
            },
            {
              api: "semantic_scholar",
              label: "semantic scholar search",
              request: semanticScholarSearchRequest(
                { query: s2Query, limit: 7 },
                env,
              ),
              expected: {
                fixedSegments: ["graph", "v1", "paper", "search"],
                pathArgument: null,
                query: {
                  query: s2Query,
                  limit: "7",
                  fields: SEMANTIC_SCHOLAR_FIELDS,
                },
              },
            },
            {
              api: "semantic_scholar",
              label: "semantic scholar paper",
              request: semanticScholarPaperRequest({ paperId }, env),
              expected: {
                fixedSegments: ["graph", "v1", "paper"],
                pathArgument: paperId,
                query: { fields: SEMANTIC_SCHOLAR_FIELDS },
              },
            },
          ];

          for (const { api, label, request, expected } of cases) {
            const { client, captured } = makeHttpClientForTest({
              api,
              env,
              configDir,
            });
            const outcome = await client.getJson({
              ...request,
              schema: z.unknown(),
            });
            if (
              expected.pathArgument === "." ||
              expected.pathArgument === ".."
            ) {
              // new URL collapses dot segments, so the client refuses them without a request.
              if (
                outcome.kind !== "error" ||
                outcome.code !== "invalid_argument" ||
                outcome.status !== null ||
                captured.length !== 0
              ) {
                throw new Error(
                  `${label}: dot path argument ${JSON.stringify(expected.pathArgument)} expected invalid_argument and no fetch call, got ${JSON.stringify(outcome)} with ${captured.length} call(s)`,
                );
              }
              continue;
            }
            if (outcome.kind !== "ok") {
              throw new Error(
                `${label}: request did not reach the fetch function: ${JSON.stringify(outcome)}`,
              );
            }
            const url = captured[0];
            if (url === undefined) throw new Error(`${label}: no URL captured`);

            const base = baseUrls[api];
            const baseUrl = new URL(base);
            if (url.origin !== baseUrl.origin) {
              throw new Error(
                `${label}: origin ${url.origin} differs from base origin ${baseUrl.origin}`,
              );
            }
            if (url.hash !== "" || url.username !== "" || url.password !== "") {
              throw new Error(
                `${label}: URL gained a fragment or credentials: ${url.href}`,
              );
            }

            // Path: base segments, the fixed segments, then at most one argument segment.
            const actualSegments = url.pathname.split("/").slice(1);
            const baseSegments = basePathSegments(base);
            const expectedCount =
              baseSegments.length +
              expected.fixedSegments.length +
              (expected.pathArgument === null ? 0 : 1);
            if (actualSegments.length !== expectedCount) {
              throw new Error(
                `${label}: path has ${actualSegments.length} segments, expected ${expectedCount}: ${url.pathname}`,
              );
            }
            const prefix = [...baseSegments, ...expected.fixedSegments];
            prefix.forEach((segment, i) => {
              if (actualSegments[i] !== segment) {
                throw new Error(
                  `${label}: path segment ${i} is ${actualSegments[i]}, expected ${segment}`,
                );
              }
            });
            if (expected.pathArgument !== null) {
              const raw = actualSegments[prefix.length];
              const decoded = decodeURIComponent(raw);
              if (decoded !== expected.pathArgument) {
                throw new Error(
                  `${label}: path argument decodes to ${JSON.stringify(decoded)}, expected ${JSON.stringify(expected.pathArgument)}`,
                );
              }
            }

            // Query: exactly the expected keys (no duplicates, no api_key, no mailto unless expected), each value round-trips.
            const actualKeys = [...url.searchParams.keys()].sort();
            const expectedKeys = Object.keys(expected.query).sort();
            if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
              throw new Error(
                `${label}: query keys ${JSON.stringify(actualKeys)}, expected ${JSON.stringify(expectedKeys)}`,
              );
            }
            for (const [key, value] of Object.entries(expected.query)) {
              if (url.searchParams.get(key) !== value) {
                throw new Error(
                  `${label}: query ${key} is ${JSON.stringify(url.searchParams.get(key))}, expected ${JSON.stringify(value)}`,
                );
              }
            }
            if (
              api === "openalex" &&
              (url.searchParams.has("api_key") ||
                url.searchParams.has("mailto"))
            ) {
              throw new Error(`${label}: OpenAlex URL holds api_key or mailto`);
            }
          }
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 4 generators
// ---------------------------------------------------------------------------

/** Value carried by every injected unknown key; no generated known string can equal it. */
const UNKNOWN_VALUE = "TEST ONLY unknown value 7f3a91c2"; // TEST ONLY

/** Names that are not a field of any response schema, including publication license fields. */
const UNKNOWN_KEYS = [
  "license",
  "licenses",
  "licence",
  "cc_license",
  "publication_license",
  "license_url",
  "is_oa",
  "open_access",
  "best_oa_location",
  "openAccessPdf",
  "isOpenAccess",
  "tldr",
  "citationCount",
  "x_unknown",
] as const;

type Json = Record<string, unknown>;

const unknownValueArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(UNKNOWN_VALUE),
  fc.constant({ nested: UNKNOWN_VALUE, license: UNKNOWN_VALUE }),
  fc.constant([UNKNOWN_VALUE]),
);

const extrasArb: fc.Arbitrary<Json> = fc.dictionary(
  fc.constantFrom(...UNKNOWN_KEYS),
  unknownValueArb,
  { maxKeys: 3 },
);

/** An object arbitrary with unknown keys added at this level. */
function withExtras(base: fc.Arbitrary<Json>): fc.Arbitrary<Json> {
  return fc
    .tuple(base, extrasArb)
    .map(([known, extras]) => ({ ...extras, ...known }));
}

/** Optional (omitted) and nullable (null) schema field. */
function nullish<T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | null> {
  return fc.option(arb, { nil: null });
}

const textArb = fc.string({ maxLength: 20 });
const yearArb = fc.oneof(
  fc.integer({ min: -3000, max: 3000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
);
const doiTextArb = fc.oneof(
  doiArb,
  doiArb.map((d) => `https://doi.org/${d}`),
  textArb,
);

const WORDS = ["alpha", "beta", "gamma", "delta", "epsilon"] as const;
const invertedIndexArb = fc.dictionary(
  fc.constantFrom(...WORDS),
  fc.array(fc.integer({ min: 0, max: 8 }), { minLength: 1, maxLength: 3 }),
);

const openAlexResultArb = withExtras(
  fc.record(
    {
      id: nullish(textArb),
      doi: nullish(doiTextArb),
      display_name: nullish(textArb),
      publication_year: nullish(yearArb),
      authorships: nullish(
        fc.array(
          withExtras(
            fc.record(
              {
                author: nullish(
                  withExtras(
                    fc.record(
                      { display_name: nullish(textArb) },
                      { requiredKeys: [] },
                    ),
                  ),
                ),
              },
              { requiredKeys: [] },
            ),
          ),
          { maxLength: 3 },
        ),
      ),
      abstract_inverted_index: nullish(invertedIndexArb),
      primary_location: nullish(
        withExtras(
          fc.record(
            {
              source: nullish(
                withExtras(
                  fc.record(
                    { display_name: nullish(textArb) },
                    { requiredKeys: [] },
                  ),
                ),
              ),
            },
            { requiredKeys: [] },
          ),
        ),
      ),
    },
    { requiredKeys: [] },
  ),
);

const openAlexBodyArb = withExtras(
  fc.record({ results: fc.array(openAlexResultArb, { maxLength: 4 }) }),
);

const crossrefBodyArb = withExtras(
  fc.record({
    message: withExtras(
      fc.record(
        {
          DOI: nullish(doiTextArb),
          title: nullish(fc.array(textArb, { maxLength: 2 })),
          author: nullish(
            fc.array(
              withExtras(
                fc.record(
                  {
                    given: nullish(textArb),
                    family: nullish(textArb),
                    name: nullish(textArb),
                  },
                  { requiredKeys: [] },
                ),
              ),
              { maxLength: 3 },
            ),
          ),
          "container-title": nullish(fc.array(textArb, { maxLength: 2 })),
          issued: nullish(
            withExtras(
              fc.record(
                {
                  "date-parts": nullish(
                    fc.array(fc.array(nullish(yearArb), { maxLength: 3 }), {
                      maxLength: 2,
                    }),
                  ),
                },
                { requiredKeys: [] },
              ),
            ),
          ),
        },
        { requiredKeys: [] },
      ),
    ),
  }),
);

const s2PaperArb = withExtras(
  fc.record(
    {
      paperId: nullish(textArb),
      title: nullish(textArb),
      abstract: nullish(textArb),
      year: nullish(yearArb),
      externalIds: nullish(
        withExtras(
          fc.record({ DOI: nullish(doiTextArb) }, { requiredKeys: [] }),
        ),
      ),
      authors: nullish(
        fc.array(
          withExtras(
            fc.record({ name: nullish(textArb) }, { requiredKeys: [] }),
          ),
          { maxLength: 3 },
        ),
      ),
      venue: nullish(textArb),
    },
    { requiredKeys: [] },
  ),
);

const s2SearchBodyArb = withExtras(
  fc.record(
    { data: nullish(fc.array(s2PaperArb, { maxLength: 4 })) },
    { requiredKeys: [] },
  ),
);

/** A value that fits none of: string, array of strings or objects, object (used where the schema expects one of these). */
const notStringArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.integer(),
  fc.boolean(),
  // Non-empty, so it is no valid empty array where the schema expects an array of objects or strings.
  fc.array(fc.integer(), { minLength: 1, maxLength: 2 }),
);

/** Response text that is not JSON, or JSON of a wrong root type. */
const garbageRootArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom("", "not json {", "<html>", '{"results":', "undefined"),
  fc.constantFrom("null", "[]", "7", '"text"', "true"),
);

type ScenarioId = "openalex" | "crossref" | "s2_search" | "s2_paper";
interface Scenario {
  id: ScenarioId;
  valid: boolean;
  raw: string;
}

function scenarioArb(
  id: ScenarioId,
  validBody: fc.Arbitrary<Json>,
  invalidBody: fc.Arbitrary<unknown>,
): fc.Arbitrary<Scenario> {
  return fc.oneof(
    validBody.map(
      (b): Scenario => ({ id, valid: true, raw: JSON.stringify(b) }),
    ),
    invalidBody.map(
      (b): Scenario => ({ id, valid: false, raw: JSON.stringify(b) }),
    ),
    garbageRootArb.map((raw): Scenario => ({ id, valid: false, raw })),
  );
}

/** Bodies that violate the schema at the root or inside a nested level, with unknown keys added. */
const scenarioGen: fc.Arbitrary<Scenario> = fc.oneof(
  scenarioArb(
    "openalex",
    openAlexBodyArb,
    fc.oneof(
      withExtras(fc.constant({})),
      withExtras(fc.record({ results: notStringArb })),
      withExtras(fc.record({ results: fc.constant(null) })),
      withExtras(
        fc.record({
          results: fc.array(
            withExtras(fc.record({ display_name: notStringArb })),
            { minLength: 1, maxLength: 3 },
          ),
        }),
      ),
    ),
  ),
  scenarioArb(
    "crossref",
    crossrefBodyArb,
    fc.oneof(
      withExtras(fc.constant({})),
      withExtras(fc.record({ message: fc.constant(null) })),
      withExtras(
        fc.record({
          message: withExtras(fc.record({ title: notStringArb })),
        }),
      ),
      withExtras(
        fc.record({
          message: withExtras(
            fc.record({
              author: fc.array(withExtras(fc.record({ name: notStringArb })), {
                minLength: 1,
                maxLength: 2,
              }),
            }),
          ),
        }),
      ),
    ),
  ),
  scenarioArb(
    "s2_search",
    s2SearchBodyArb,
    fc.oneof(
      withExtras(fc.record({ data: notStringArb })),
      withExtras(
        fc.record({
          data: fc.array(withExtras(fc.record({ title: notStringArb })), {
            minLength: 1,
            maxLength: 3,
          }),
        }),
      ),
    ),
  ),
  scenarioArb(
    "s2_paper",
    s2PaperArb,
    fc.oneof(
      withExtras(fc.record({ title: notStringArb })),
      withExtras(fc.record({ year: fc.constant("2020") })),
      withExtras(fc.record({ externalIds: notStringArb })),
    ),
  ),
);

/** Every key a response schema declares; a key outside this set must never leave a client. */
const SCHEMA_KEYS: ReadonlySet<string> = new Set([
  "results",
  "id",
  "doi",
  "display_name",
  "publication_year",
  "authorships",
  "author",
  "abstract_inverted_index",
  "primary_location",
  "source",
  "message",
  "DOI",
  "title",
  "author",
  "given",
  "family",
  "name",
  "container-title",
  "issued",
  "date-parts",
  "data",
  "paperId",
  "abstract",
  "year",
  "externalIds",
  "authors",
  "venue",
]);

const WORK_DRAFT_KEYS = [
  "abstract",
  "authors",
  "containerTitle",
  "doi",
  "rawDoi",
  "sourceId",
  "sourceTool",
  "title",
  "year",
];

/** First key found outside the schema keys (not descending into the free-form inverted index). */
function foreignKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = foreignKey(item);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  for (const [key, child] of Object.entries(value)) {
    if (!SCHEMA_KEYS.has(key)) return key;
    if (key === "abstract_inverted_index") continue;
    const found = foreignKey(child);
    if (found !== null) return found;
  }
  return null;
}

describe("Http_Client validated fields", () => {
  beforeEach(() => {
    resetLimitersForTests();
    clearConfigCache();
  });

  // Feature: literature-agent, Property 4: Only validated fields leave a client
  it("maps only schema-validated fields and reports a failing body as invalid_body", async () => {
    const runtimeData = YAML.parse(readCommittedConfigText("runtime")) as {
      literature_tools: Record<string, Record<string, number | null>>;
    };
    for (const api of ["openalex", "crossref", "semantic_scholar"] as const) {
      runtimeData.literature_tools[api].timeout_seconds = 5; // TEST ONLY
      runtimeData.literature_tools[api].min_interval_seconds = 1; // TEST ONLY
    }
    const configDir = tempDirs.writeConfigDir({ runtime: runtimeData });
    const base = "https://test-only-api.invalid"; // TEST ONLY
    const envValues: Record<string, string> = {
      OPENALEX_API_URL: base,
      CROSSREF_API_URL: base,
      SEMANTIC_SCHOLAR_API_URL: base,
    };
    const env: HttpEnv = { get: (name) => envValues[name] };
    const requestedDoi = "10.1000/test-only"; // TEST ONLY

    await fc.assert(
      fc.asyncProperty(scenarioGen, async (scenario) => {
        const label = `${scenario.id} (${scenario.valid ? "valid" : "invalid"})`;
        const api: ClientApi =
          scenario.id === "openalex"
            ? "openalex"
            : scenario.id === "crossref"
              ? "crossref"
              : "semantic_scholar";
        const { client } = makeHttpClientForTest({
          api,
          env,
          configDir,
          rawBody: scenario.raw,
        });

        const check = (works: readonly WorkDraft[], body: unknown) => {
          const leaked = foreignKey(body);
          if (leaked !== null) {
            throw new Error(
              `${label}: key "${leaked}" left the client in the parsed body`,
            );
          }
          const text = JSON.stringify({ body, works });
          if (text.includes(UNKNOWN_VALUE)) {
            throw new Error(
              `${label}: an unknown-key value reached the output: ${text}`,
            );
          }
          for (const work of works) {
            const keys = Object.keys(work).sort();
            if (JSON.stringify(keys) !== JSON.stringify(WORK_DRAFT_KEYS)) {
              throw new Error(`${label}: Work keys ${JSON.stringify(keys)}`);
            }
          }
        };

        const expectInvalid = (outcome: {
          kind: string;
          code?: string;
          status?: number | null;
        }) => {
          if (
            outcome.kind !== "error" ||
            outcome.code !== "invalid_body" ||
            outcome.status !== 200
          ) {
            throw new Error(
              `${label}: expected invalid_body for ${scenario.raw}, got ${JSON.stringify(outcome)}`,
            );
          }
        };

        if (scenario.id === "openalex") {
          const outcome = await client.getJson({
            ...openAlexSearchRequest({ query: "q", perPage: 5 }, env),
            schema: openAlexSearchResponseSchema,
          });
          if (!scenario.valid) return expectInvalid(outcome);
          if (outcome.kind !== "ok") {
            throw new Error(
              `${label}: expected ok, got ${JSON.stringify(outcome)}`,
            );
          }
          check(mapOpenAlexResults(outcome.body).works, outcome.body);
        } else if (scenario.id === "crossref") {
          const outcome = await client.getJson({
            ...crossrefLookupRequest({ doi: requestedDoi }, env),
            schema: crossrefResponseSchema,
          });
          if (!scenario.valid) return expectInvalid(outcome);
          if (outcome.kind !== "ok") {
            throw new Error(
              `${label}: expected ok, got ${JSON.stringify(outcome)}`,
            );
          }
          const work = mapCrossrefWork(outcome.body, requestedDoi);
          check(work === null ? [] : [work], outcome.body);
        } else if (scenario.id === "s2_search") {
          const outcome = await client.getJson({
            ...semanticScholarSearchRequest({ query: "q", limit: 5 }, env),
            schema: semanticScholarSearchResponseSchema,
          });
          if (!scenario.valid) return expectInvalid(outcome);
          if (outcome.kind !== "ok") {
            throw new Error(
              `${label}: expected ok, got ${JSON.stringify(outcome)}`,
            );
          }
          check(mapSemanticScholarSearch(outcome.body).works, outcome.body);
        } else {
          const outcome = await client.getJson({
            ...semanticScholarPaperRequest({ paperId: "p1" }, env),
            schema: semanticScholarPaperSchema,
          });
          if (!scenario.valid) return expectInvalid(outcome);
          if (outcome.kind !== "ok") {
            throw new Error(
              `${label}: expected ok, got ${JSON.stringify(outcome)}`,
            );
          }
          const work = mapSemanticScholarPaper(
            outcome.body,
            "semantic_scholar_get_paper",
          );
          check(work === null ? [] : [work], outcome.body);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 5: invalid tool arguments make no request
// ---------------------------------------------------------------------------

type ToolName = keyof ToolDescriptions;

/** The one string field of each tool input schema. */
const TOOL_FIELD: Record<ToolName, string> = {
  openalex_search_works: "query",
  crossref_lookup_doi: "doi",
  semantic_scholar_search_papers: "query",
  semantic_scholar_get_paper: "paper_id",
};
const TOOL_NAMES = Object.keys(TOOL_FIELD) as ToolName[];

interface InvalidCall {
  tool: ToolName;
  kind: string;
  input: unknown;
}

const wrongTypeArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string({ maxLength: 5 }), { maxLength: 2 }),
  fc.constant({}),
);

const EXTRA_KEYS = ["extra", "limit", "api_key", "doi2", "query2"] as const;

/** Non-empty strings that are no DOI after normalization. */
const nonDoiArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    "10.1000",
    "doi:",
    "https://doi.org/",
    "not a doi",
    "10.12/ a b",
    "10./x",
  ),
  fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((text) => normalizeDoi(text) === null),
);

function invalidCallArb(tool: ToolName): fc.Arbitrary<InvalidCall> {
  const field = TOOL_FIELD[tool];
  const validValue = tool === "crossref_lookup_doi" ? doiArb : argArb;
  const make = (kind: string, input: fc.Arbitrary<unknown>) =>
    input.map((value): InvalidCall => ({ tool, kind, input: value }));
  const arbs: fc.Arbitrary<InvalidCall>[] = [
    make("missing field", fc.constant({})),
    make(
      "not an object",
      fc.oneof(fc.constant(null), fc.integer(), fc.string({ maxLength: 8 })),
    ),
    make(
      "wrong type",
      wrongTypeArb.map((v) => ({ [field]: v })),
    ),
    make(
      "extra key",
      fc
        .tuple(
          validValue,
          fc.constantFrom(...EXTRA_KEYS),
          fc.string({ maxLength: 5 }),
        )
        .map(([value, key, extra]) => ({ [field]: value, [key]: extra })),
    ),
    make(
      "empty string",
      fc.constantFrom("", " ", "\t\n").map((v) => ({ [field]: v })),
    ),
  ];
  if (tool === "crossref_lookup_doi") {
    arbs.push(
      make(
        "doi normalizes to null",
        nonDoiArb.map((v) => ({ doi: v })),
      ),
    );
  }
  return fc.oneof(...arbs);
}

const invalidCallGen: fc.Arbitrary<InvalidCall> = fc
  .constantFrom(...TOOL_NAMES)
  .chain((tool) => invalidCallArb(tool));

describe("Literature tool input validation", () => {
  // Feature: literature-agent, Property 5: Invalid tool arguments make no request
  it("makes no HTTP request and records one invalid_arguments call for each invalid input", async () => {
    const descriptions: ToolDescriptions = {
      openalex_search_works: "TEST ONLY description",
      crossref_lookup_doi: "TEST ONLY description",
      semantic_scholar_search_papers: "TEST ONLY description",
      semantic_scholar_get_paper: "TEST ONLY description",
    };
    const env: HttpEnv = { get: () => undefined };
    const clock = {
      now: () => 0, // TEST ONLY
      isoNow: () => "2026-01-01T00:00:00.000Z", // TEST ONLY
    };

    await fc.assert(
      fc.asyncProperty(invalidCallGen, async (call) => {
        const label = `${call.tool} (${call.kind}) ${JSON.stringify(call.input)}`;
        let requests = 0;
        const fakeClient = {
          getJson: () => {
            requests += 1;
            return Promise.reject(new Error("no request expected"));
          },
        } as unknown as HttpClient;
        const store = new MemoryResearchStore();
        const initial = await store.load("run-test-only");
        const latch = new FatalLatch();
        const set = buildLiteratureTools({
          clients: {
            openalex: fakeClient,
            crossref: fakeClient,
            semanticScholar: fakeClient,
          },
          env,
          recorder: createToolRecorder({
            store,
            runId: "run-test-only",
            stageResultId: null,
            initial,
            seq: createSeqAllocator(initial),
          }),
          descriptions,
          latch,
          clock,
        });
        const tool = set.tools.find((t) => t.name === call.tool);
        if (tool === undefined) throw new Error(`${label}: tool not built`);

        const text = await tool.invoke(call.input);

        if (requests !== 0) {
          throw new Error(`${label}: ${requests} HTTP request(s) made`);
        }
        if (latch.tripped) {
          throw new Error(`${label}: latch tripped: ${String(latch.error)}`);
        }
        const record = await store.load("run-test-only");
        if (record.toolCalls.size !== 1) {
          throw new Error(
            `${label}: ${record.toolCalls.size} records, expected 1`,
          );
        }
        const [rec] = [...record.toolCalls.values()];
        if (
          rec.tool !== call.tool ||
          rec.outcome !== "error" ||
          rec.errorCode !== "invalid_arguments" ||
          rec.arguments !== null ||
          rec.httpStatus !== null ||
          rec.workKeys.length !== 0 ||
          record.works.size !== 0
        ) {
          throw new Error(`${label}: unexpected record ${JSON.stringify(rec)}`);
        }
        const result = parseDataBlock("tool_result", String(text)) as {
          outcome: string;
          error: { code: string } | null;
          works: unknown[];
        };
        if (
          result.outcome !== "error" ||
          result.error?.code !== "invalid_arguments" ||
          result.works.length !== 0
        ) {
          throw new Error(`${label}: unexpected result ${String(text)}`);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 6: no secret appears in any record or message
// ---------------------------------------------------------------------------

const SECRET_NUM_RUNS = 100; // TEST ONLY
const SECRET_RUN_ID = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY
const SECRET_BOUND = 6; // TEST ONLY: model requests of one research loop

type SecretKind =
  | "success"
  | "not_found_404"
  | "rate_limited_429"
  | "unauthorized_401"
  | "forbidden_403"
  | "server_500"
  | "timeout"
  | "network"
  | "invalid_body";

const COMMON_KINDS: readonly SecretKind[] = [
  "success",
  "not_found_404",
  "rate_limited_429",
  "server_500",
  "timeout",
  "network",
  "invalid_body",
];
const OPENALEX_KINDS: readonly SecretKind[] = [
  ...COMMON_KINDS,
  "unauthorized_401",
  "forbidden_403",
];

/** Four tools in the order of TOOL_NAMES' sibling list below. */
const SECRET_TOOLS = [
  "openalex_search_works",
  "crossref_lookup_doi",
  "semantic_scholar_search_papers",
  "semantic_scholar_get_paper",
] as const satisfies readonly ToolName[];
type SecretTool = (typeof SECRET_TOOLS)[number];

/** Valid TEST ONLY input per tool. */
const SECRET_INPUT: Record<SecretTool, Record<string, string>> = {
  openalex_search_works: { query: "test only topic" },
  crossref_lookup_doi: { doi: "10.1000/test-only" },
  semantic_scholar_search_papers: { query: "test only topic" },
  semantic_scholar_get_paper: { paper_id: "p1" },
};

const SUCCESS_BODY: Record<SecretTool, unknown> = {
  openalex_search_works: {
    results: [
      {
        id: "https://openalex.invalid/W1",
        display_name: "Fake title",
        publication_year: 2001,
        doi: "https://doi.org/10.1000/test-only-1",
      },
    ],
  },
  crossref_lookup_doi: {
    message: { DOI: "10.1000/test-only", title: ["Fake title"] },
  },
  semantic_scholar_search_papers: {
    data: [{ paperId: "p1", title: "Fake title", year: 2001 }],
  },
  semantic_scholar_get_paper: {
    paperId: "p1",
    title: "Fake title",
    year: 2001,
  },
};

const HOSTS = {
  openalex: "openalex.test-only.invalid",
  crossref: "crossref.test-only.invalid",
  semantic_scholar: "s2.test-only.invalid",
} as const;

function toolOfUrl(url: URL): SecretTool {
  if (url.hostname === HOSTS.openalex) return "openalex_search_works";
  if (url.hostname === HOSTS.crossref) return "crossref_lookup_doi";
  return url.pathname.endsWith("/paper/search")
    ? "semantic_scholar_search_papers"
    : "semantic_scholar_get_paper";
}

/** Fake fetch: no network. Failure texts echo the URL and the headers, as a real client library may. */
function scriptedFetch(outcomes: Record<SecretTool, SecretKind>): FetchFn {
  return (url, init) => {
    const tool = toolOfUrl(url);
    const kind = outcomes[tool];
    const echo = `${url.href} ${JSON.stringify(init.headers)}`;
    switch (kind) {
      case "success":
        return Promise.resolve(
          new Response(JSON.stringify(SUCCESS_BODY[tool]), { status: 200 }),
        );
      case "not_found_404":
        return Promise.resolve(new Response(echo, { status: 404 }));
      case "rate_limited_429":
        return Promise.resolve(
          new Response(echo, { status: 429, headers: { "retry-after": "1" } }),
        );
      case "unauthorized_401":
        return Promise.resolve(new Response(echo, { status: 401 }));
      case "forbidden_403":
        return Promise.resolve(new Response(echo, { status: 403 }));
      case "server_500":
        return Promise.resolve(new Response(echo, { status: 500 }));
      case "timeout":
        return Promise.reject(
          Object.assign(new Error(`timed out ${echo}`), {
            name: "TimeoutError",
          }),
        );
      case "network":
        return Promise.reject(new TypeError(`fetch failed ${echo}`));
      case "invalid_body":
        return Promise.resolve(
          new Response(`not json ${echo}`, { status: 200 }),
        );
    }
  };
}

function expectedRecord(
  tool: SecretTool,
  kind: SecretKind,
): { outcome: string; errorCode: string | null } {
  switch (kind) {
    case "success":
      return { outcome: "ok", errorCode: null };
    case "not_found_404":
      return tool === "crossref_lookup_doi" ||
        tool === "semantic_scholar_get_paper"
        ? { outcome: "not_found", errorCode: null }
        : { outcome: "error", errorCode: "http_status" };
    case "rate_limited_429":
      return { outcome: "error", errorCode: "rate_limited" };
    case "timeout":
      return { outcome: "error", errorCode: "timeout" };
    case "network":
      return { outcome: "error", errorCode: "network" };
    case "invalid_body":
      return { outcome: "error", errorCode: "invalid_body" };
    default:
      return { outcome: "error", errorCode: "http_status" };
  }
}

/** Sentinel suffix: 8 to 16 hex digits. TEST ONLY, never a real credential. */
const hexArb = fc
  .array(fc.constantFrom(..."0123456789abcdef".split("")), {
    minLength: 8,
    maxLength: 16,
  })
  .map((digits) => digits.join(""));

const secretScenarioArb = fc.record({
  openAlexKey: fc.option(hexArb, { nil: undefined }),
  semanticScholarKey: fc.option(hexArb, { nil: undefined }),
  contact: fc.option(hexArb, { nil: undefined }),
  outcomes: fc.tuple(
    fc.constantFrom(...OPENALEX_KINDS),
    fc.constantFrom(...COMMON_KINDS),
    fc.constantFrom(...COMMON_KINDS),
    fc.constantFrom(...COMMON_KINDS),
  ),
});

/** Records the messages and system prompt of every model request. */
class SeenModel extends FakeModel {
  readonly seen: string[] = [];
  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): ReturnType<FakeModel["stream"]> {
    this.seen.push(
      JSON.stringify({ messages, system: options?.systemPrompt ?? null }),
    );
    yield* super.stream(messages, options);
  }
}

const SECRET_BRIEF: InterviewBrief = {
  requestText: "TEST ONLY request",
  creatorRole: "scientist",
  constructName: "TEST ONLY construct",
  checklist: {
    construct_definition: "TEST ONLY definition",
    target_population: "TEST ONLY population",
    intended_dimensions: "TEST ONLY dimensions",
    time_frame: "TEST ONLY time frame",
    context_of_use: "TEST ONLY context",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 1,
};

describe("Literature secrets", () => {
  beforeEach(() => {
    resetLimitersForTests();
    clearConfigCache();
  });

  // Feature: literature-agent, Property 6: No secret appears in any record or message
  it("keeps the API keys and the contact address out of every record, result and message", async () => {
    type Doc = Record<string, Record<string, unknown>>;
    const configDir = tempDirs.copyCommittedConfig([
      "procedure",
      "copy",
      "model",
      "runtime",
    ]);
    const rewrite = (
      file: "procedure" | "copy" | "runtime",
      edit: (doc: Doc) => void,
    ) => {
      const path = configFilePath(configDir, file);
      const doc = YAML.parse(fs.readFileSync(path, "utf8")) as Doc;
      edit(doc);
      fs.writeFileSync(path, YAML.stringify(doc), "utf8");
    };
    rewrite("procedure", (doc) => {
      Object.assign(doc.literature, {
        max_iterations: SECRET_BOUND, // TEST ONLY
        min_citations_per_decision: 1, // TEST ONLY
        max_theory_questions: 1, // TEST ONLY
      });
      Object.assign(doc.literature.criteria as object, {
        measures_construct: "TEST ONLY measures question",
        business_key_decision: "TEST ONLY key decision question",
      });
    });
    rewrite("copy", (doc) => {
      Object.assign(doc.literature, {
        existing_scale_question: "TEST ONLY {scale_list}",
        doi_unverified_label: "TEST ONLY unverified",
      });
      (doc.literature.license_status as Record<string, unknown>).unknown =
        "TEST ONLY unknown license";
    });
    rewrite("runtime", (doc) => {
      for (const api of ["openalex", "crossref", "semantic_scholar"]) {
        Object.assign(doc.literature_tools[api] as object, {
          timeout_seconds: 5, // TEST ONLY
          min_interval_seconds: 1, // TEST ONLY
        });
      }
      doc.literature_tools.max_results_per_search = 3; // TEST ONLY
    });
    const config = { configDir };
    const descriptions: ToolDescriptions = {
      openalex_search_works: "TEST ONLY description",
      crossref_lookup_doi: "TEST ONLY description",
      semantic_scholar_search_papers: "TEST ONLY description",
      semantic_scholar_get_paper: "TEST ONLY description",
    };
    const clock = {
      now: () => performance.now(),
      isoNow: () => new Date().toISOString(),
    };
    const replacer = (_key: string, value: unknown): unknown =>
      value instanceof Map ? [...value.entries()] : value;

    await fc.assert(
      fc.asyncProperty(secretScenarioArb, async (scenario) => {
        const [oa, crossref, s2Search, s2Paper] = scenario.outcomes;
        const outcomes: Record<SecretTool, SecretKind> = {
          openalex_search_works: oa,
          crossref_lookup_doi: crossref,
          semantic_scholar_search_papers: s2Search,
          semantic_scholar_get_paper: s2Paper,
        };
        const envValues: Record<string, string> = {
          OPENALEX_API_URL: `https://${HOSTS.openalex}/`,
          CROSSREF_API_URL: `https://${HOSTS.crossref}/`,
          SEMANTIC_SCHOLAR_API_URL: `https://${HOSTS.semantic_scholar}/`,
        };
        const needles: string[] = [];
        if (scenario.openAlexKey !== undefined) {
          const secret = `TEST-ONLY-OA-KEY-${scenario.openAlexKey}`;
          envValues.OPENALEX_API_KEY = secret;
          needles.push(secret, encodeURIComponent(secret));
        }
        if (scenario.semanticScholarKey !== undefined) {
          const secret = `TEST-ONLY-S2-KEY-${scenario.semanticScholarKey}`;
          envValues.SEMANTIC_SCHOLAR_API_KEY = secret;
          needles.push(secret, encodeURIComponent(secret));
        }
        if (scenario.contact !== undefined) {
          const local = `test-only-contact-${scenario.contact}`;
          const secret = `${local}@example.invalid`;
          envValues.LITERATURE_CONTACT_EMAIL = secret;
          needles.push(secret, encodeURIComponent(secret), local);
        }
        const env: HttpEnv = { get: (name) => envValues[name] };

        const makeClients = () => {
          const fetchFn = scriptedFetch(outcomes);
          const make = (api: ClientApi) => {
            const fakeClock = new FakeClock();
            return new HttpClient({
              api,
              baseUrlVariable: BASE_URL_VARIABLE[api],
              fetch: fetchFn,
              env,
              limiter: new RateLimiter(fakeClock),
              clock: fakeClock,
              config,
            });
          };
          return {
            openalex: make("openalex"),
            crossref: make("crossref"),
            semanticScholar: make("semantic_scholar"),
          };
        };

        const scan = (where: string, text: string) => {
          for (const needle of needles) {
            if (text.includes(needle)) {
              throw new Error(
                `secret ${JSON.stringify(needle)} appears in ${where}: ${text.slice(0, 400)}`,
              );
            }
          }
        };

        // Part 1: the tool set alone, one call per tool.
        {
          const store = new MemoryResearchStore();
          const initial = await store.load(SECRET_RUN_ID);
          const latch = new FatalLatch();
          const set = buildLiteratureTools({
            clients: makeClients(),
            env,
            recorder: createToolRecorder({
              store,
              runId: SECRET_RUN_ID,
              stageResultId: null,
              initial,
              seq: createSeqAllocator(initial),
            }),
            descriptions,
            latch,
            clock,
            config,
          });
          for (const name of SECRET_TOOLS) {
            const tool = set.tools.find((t) => t.name === name);
            if (tool === undefined) throw new Error(`${name}: tool not built`);
            const text = String(await tool.invoke(SECRET_INPUT[name]));
            scan(`tool result of ${name} (${outcomes[name]})`, text);
          }
          if (latch.tripped) {
            throw new Error(`latch tripped: ${String(latch.error)}`);
          }
          const record = await store.load(SECRET_RUN_ID);
          scan("research record (tool set)", JSON.stringify(record.entries));
          for (const name of SECRET_TOOLS) {
            const call = [...record.toolCalls.values()].find(
              (c) => c.tool === name,
            );
            const expected = expectedRecord(name, outcomes[name]);
            if (
              call === undefined ||
              call.outcome !== expected.outcome ||
              call.errorCode !== expected.errorCode
            ) {
              throw new Error(
                `${name} (${outcomes[name]}): expected ${JSON.stringify(expected)}, got ${JSON.stringify(call)}`,
              );
            }
          }
        }

        // Part 2: the core with a scripted model that keeps calling the four
        // tools until the turn bound, so the attempt ends with the bound failure.
        {
          const model = new SeenModel(
            SECRET_TOOLS.map((name) =>
              step.tool(SECRET_INPUT[name], { toolName: name }),
            ),
            { repeatLast: true },
          );
          const built: BuiltModel = {
            model,
            target: { kind: "stage", stage: "literature" },
            vendor: "anthropic",
            modelId: "test-only-fake-model",
            settings: { temperature: 0, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
          };
          const sink = new MemorySink();
          const store = new MemoryResearchStore();
          const clients = makeClients();
          const core = createLiteratureCore({
            buildModel: () => built,
            loadPrompt: (stage, cfg) =>
              loadPrompt(stage, cfg === undefined ? {} : { config: cfg }),
            buildTools: (recorder, latch, toolDescriptions) =>
              buildLiteratureTools({
                clients,
                env,
                recorder,
                descriptions: toolDescriptions,
                latch,
                clock,
                config,
              }),
            sink,
            interrupts: new MemoryLiteratureInterruptSource(),
            research: store,
            catalog: new MemoryCatalogWriter(),
            decisions: new MemoryDecisionWriter(),
            clock,
            config,
          });

          let failure: unknown = null;
          try {
            await core.runAttempt({
              runId: SECRET_RUN_ID,
              creatorRole: "scientist",
              brief: SECRET_BRIEF,
              stageResultId: null,
            });
          } catch (error) {
            failure = error;
          }
          if (!(failure instanceof LiteratureBoundFailure)) {
            throw new Error(
              `expected LiteratureBoundFailure, got ${String(failure)}`,
            );
          }
          scan("core error message", failure.message);
          scan("trace records", JSON.stringify(sink.records()));
          const record = await store.load(SECRET_RUN_ID);
          scan("research record (core)", JSON.stringify(record, replacer));
          scan("model input", model.seen.join("\n"));
          if (record.toolCalls.size < SECRET_TOOLS.length) {
            throw new Error(
              `core made ${record.toolCalls.size} tool calls, expected at least ${SECRET_TOOLS.length}`,
            );
          }
          if (sink.records().length === 0) {
            throw new Error("core wrote no Trace_Record");
          }
        }
      }),
      { numRuns: SECRET_NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
