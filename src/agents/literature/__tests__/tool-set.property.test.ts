/**
 * Property test for the literature tool set (literature-agent, design "Tool set").
 *
 * Property 8 validates Requirements 4.1, 12.3.
 *
 * fast-check names used (fc.assert, fc.asyncProperty, fc.array, fc.record,
 * fc.constantFrom, fc.oneof, fc.integer, fc.constant, fc.boolean) were checked
 * against the installed fast-check node_modules/fast-check/lib/types/fast-check.d.ts
 * (re-exports of the arbitrary modules); no other arbitrary is used.
 *
 * All values are TEST ONLY: base URLs use the reserved `.invalid` domain, the
 * titles and DOI are fake, config values are written to a temporary directory
 * (never to app-config/). Seed: fixed at 20260101 (TEST ONLY). The clocks are
 * fake and virtual, the fetch functions are fakes. No network call.
 */
import fc from "fast-check";
import { beforeEach, describe, it } from "vitest";
import YAML from "yaml";

import { clearConfigCache } from "@/lib/config/loader";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { Clock } from "../../decision/decide";
import { FatalLatch } from "../../structured/tool-loop-call";
import { parseDataBlock } from "../data-block";
import {
  MemoryResearchStore,
  type ResearchStore,
  type ToolCallEntry,
} from "../research-store";
import { LITERATURE_TOOL_NAMES } from "../schemas";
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
  buildLiteratureTools,
  createSeqAllocator,
  createToolRecorder,
  type LiteratureToolName,
  type ToolDescriptions,
} from "../tools/tool-set";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const tempDirs = useTempDirs();

const BASE_URL_VARIABLE: Record<LiteratureApi, BaseUrlVariable> = {
  openalex: "OPENALEX_API_URL",
  crossref: "CROSSREF_API_URL",
  semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
};

const API_OF_TOOL: Record<LiteratureToolName, LiteratureApi> = {
  openalex_search_works: "openalex",
  crossref_lookup_doi: "crossref",
  semantic_scholar_search_papers: "semantic_scholar",
  semantic_scholar_get_paper: "semantic_scholar",
};

/** Virtual limiter clock: sleeping advances time at once. */
class FakeLimiterClock implements LimiterClock {
  now = 0;
  nowMs(): number {
    return this.now;
  }
  sleep(ms: number): Promise<void> {
    this.now += ms;
    return Promise.resolve();
  }
}

function fakeClock(): Clock {
  let t = 0;
  return {
    now: () => (t += 1),
    isoNow: () => "2030-01-01T00:00:00.000Z", // TEST ONLY
  };
}

type Mode =
  | { kind: "ok"; works: number }
  | { kind: "status"; status: 404 | 429 | 500 }
  | { kind: "bad_body" };

interface Step {
  tool: LiteratureToolName;
  validInput: boolean;
  badInput: unknown;
  mode: Mode;
}

const modeArb: fc.Arbitrary<Mode> = fc.oneof(
  fc.integer({ min: 0, max: 3 }).map((works): Mode => ({ kind: "ok", works })),
  fc
    .constantFrom(404, 429, 500)
    .map((status): Mode => ({ kind: "status", status })),
  fc.constant<Mode>({ kind: "bad_body" }),
);

const badInputArb = fc.constantFrom<unknown>(
  {},
  { query: "  " },
  { doi: 5 },
  { extra: "x" },
);

const stepArb: fc.Arbitrary<Step> = fc.record({
  tool: fc.constantFrom(...LITERATURE_TOOL_NAMES),
  validInput: fc.boolean(),
  badInput: badInputArb,
  mode: modeArb,
});

function validInputOf(tool: LiteratureToolName, n: number): unknown {
  switch (tool) {
    case "crossref_lookup_doi":
      return { doi: "10.1000/test-only" }; // TEST ONLY
    case "semantic_scholar_get_paper":
      return { paper_id: `fake-paper-${n}` };
    default:
      return { query: `fake query ${n}` };
  }
}

/** Body of a successful response with `count` distinct fake Works. */
function okBody(api: LiteratureApi, tool: LiteratureToolName, count: number, serial: () => number): unknown {
  const title = () => `Fake title ${serial()}`;
  if (api === "openalex") {
    return {
      results: Array.from({ length: count }, () => ({ display_name: title() })),
    };
  }
  if (api === "crossref") {
    return { message: { DOI: "10.1000/test-only", title: count > 0 ? [title()] : [] } };
  }
  if (tool === "semantic_scholar_get_paper") {
    return count > 0 ? { paperId: "fake-paper", title: title() } : {};
  }
  return { data: Array.from({ length: count }, () => ({ paperId: "p", title: title() })) };
}

/** A store that yields to the event loop before each write, so an unawaited write would show. */
class SlowStore implements ResearchStore {
  readonly inner = new MemoryResearchStore();
  appended: string[] = [];
  load = (runId: string) => this.inner.load(runId);
  async appendToolCall(runId: string, stageResultId: string | null, entry: ToolCallEntry) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await this.inner.appendToolCall(runId, stageResultId, entry);
    this.appended.push(entry.call.id);
  }
  saveDraft = this.inner.saveDraft.bind(this.inner);
  saveScaleMatch = this.inner.saveScaleMatch.bind(this.inner);
  saveKeyDecisionCheck = this.inner.saveKeyDecisionCheck.bind(this.inner);
  saveFrameworkRevision = this.inner.saveFrameworkRevision.bind(this.inner);
}

interface ResultView {
  tool_call_id: string | null;
  outcome: string;
  works: { work_key: string }[];
}

describe("Literature tool set recording", () => {
  beforeEach(() => {
    resetLimitersForTests();
    clearConfigCache();
  });

  // Feature: literature-agent, Property 8: Every tool call is recorded before its result is seen
  it("stores one record per call, in call order, with every returned Work_Key already stored", async () => {
    const runtimeData = YAML.parse(readCommittedConfigText("runtime")) as {
      literature_tools: Record<string, number | Record<string, number | null>>;
    };
    for (const api of ["openalex", "crossref", "semantic_scholar"] as const) {
      const section = runtimeData.literature_tools[api] as Record<string, number | null>;
      section.timeout_seconds = 5; // TEST ONLY
      section.min_interval_seconds = 1; // TEST ONLY
    }
    runtimeData.literature_tools.max_results_per_search = 3; // TEST ONLY
    const configDir = tempDirs.writeConfigDir({ runtime: runtimeData });
    const base = "https://test-only-api.invalid"; // TEST ONLY
    const envValues: Record<string, string> = {
      OPENALEX_API_URL: base,
      CROSSREF_API_URL: base,
      SEMANTIC_SCHOLAR_API_URL: base,
    };
    const env: HttpEnv = { get: (name) => envValues[name] };
    const descriptions = Object.fromEntries(
      LITERATURE_TOOL_NAMES.map((n) => [n, `TEST ONLY description of ${n}`]),
    ) as ToolDescriptions;

    let runCounter = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(stepArb, { minLength: 1, maxLength: 12 }),
        async (steps) => {
          runCounter += 1;
          const runId = `test-only-run-${runCounter}`;
          const store = new SlowStore();
          let serialNo = 0;
          const serial = () => (serialNo += 1);
          let current: { api: LiteratureApi; tool: LiteratureToolName; mode: Mode } | null = null;

          const clientFor = (api: LiteratureApi): HttpClient => {
            const fetchFn: FetchFn = () => {
              if (current === null) throw new Error("fetch called outside a scripted call");
              const { mode, tool } = current;
              if (mode.kind === "status") {
                return Promise.resolve(new Response("{}", { status: mode.status }));
              }
              if (mode.kind === "bad_body") {
                return Promise.resolve(new Response('{"unexpected":true}', { status: 200 }));
              }
              return Promise.resolve(
                new Response(JSON.stringify(okBody(api, tool, mode.works, serial)), { status: 200 }),
              );
            };
            const limiterClock = new FakeLimiterClock();
            return new HttpClient({
              api,
              baseUrlVariable: BASE_URL_VARIABLE[api],
              fetch: fetchFn,
              env,
              limiter: new RateLimiter(limiterClock),
              clock: limiterClock,
              config: { configDir },
            });
          };

          const initial = await store.load(runId);
          const latch = new FatalLatch();
          const set = buildLiteratureTools({
            clients: {
              openalex: clientFor("openalex"),
              crossref: clientFor("crossref"),
              semanticScholar: clientFor("semantic_scholar"),
            },
            env,
            recorder: createToolRecorder({
              store,
              runId,
              stageResultId: null,
              initial,
              seq: createSeqAllocator(initial),
            }),
            descriptions,
            latch,
            clock: fakeClock(),
            config: { configDir },
          });

          const seenIds: string[] = [];
          for (const [i, step] of steps.entries()) {
            const tool = set.tools.find((t) => t.name === step.tool);
            if (tool === undefined) throw new Error(`tool ${step.tool} missing`);
            current = { api: API_OF_TOOL[step.tool], tool: step.tool, mode: step.mode };
            const input = step.validInput ? validInputOf(step.tool, i) : step.badInput;
            const text = (await tool.invoke(input)) as string;
            const view = parseDataBlock("tool_result", text) as ResultView;

            if (latch.error !== null) {
              throw new Error(`step ${i} (${step.tool}): latch tripped: ${String(latch.error)}`);
            }
            const id = view.tool_call_id;
            if (id === null) throw new Error(`step ${i}: result has no tool_call_id: ${text}`);
            if (seenIds.includes(id)) throw new Error(`step ${i}: duplicate id ${id}`);
            seenIds.push(id);

            // At the moment the result is returned, the record is stored.
            if (!store.appended.includes(id)) {
              throw new Error(`step ${i}: result with ${id} returned before its record was stored`);
            }
            const stored = await store.load(runId);
            const record = stored.toolCalls.get(id);
            if (record === undefined) throw new Error(`step ${i}: ${id} not in the stored record`);
            if (record.tool !== step.tool) {
              throw new Error(`step ${i}: stored tool ${record.tool}, expected ${step.tool}`);
            }
            if (!step.validInput && (record.errorCode !== "invalid_arguments" || record.arguments !== null)) {
              throw new Error(`step ${i}: invalid input not recorded as invalid_arguments: ${JSON.stringify(record)}`);
            }
            if (stored.toolCalls.size !== i + 1) {
              throw new Error(`step ${i}: store holds ${stored.toolCalls.size} records, expected ${i + 1}`);
            }
            const returnedKeys = view.works.map((w) => w.work_key);
            if (JSON.stringify(returnedKeys) !== JSON.stringify(record.workKeys)) {
              throw new Error(`step ${i}: result keys ${JSON.stringify(returnedKeys)} differ from record keys ${JSON.stringify(record.workKeys)}`);
            }
            for (const key of returnedKeys) {
              const work = stored.works.get(key);
              if (work === undefined) throw new Error(`step ${i}: ${key} returned but not stored`);
              // Requirement 18: a Crossref lookup of a DOI the run already holds
              // reuses that Work_Key, so the stored Work belongs to an earlier call.
              const reusedByCrossref =
                step.tool === "crossref_lookup_doi" &&
                seenIds.slice(0, -1).includes(work.toolCallId);
              if (work.toolCallId !== id && !reusedByCrossref) {
                throw new Error(`step ${i}: ${key} stored under ${work.toolCallId}, returned by ${id}`);
              }
            }
          }

          // Call order: the store holds the records in call order with distinct ids.
          if (JSON.stringify([...(await store.load(runId)).toolCalls.keys()]) !== JSON.stringify(seenIds)) {
            throw new Error(`stored order ${JSON.stringify(seenIds)} differs`);
          }
          if (JSON.stringify(store.appended) !== JSON.stringify(seenIds)) {
            throw new Error(`append order ${JSON.stringify(store.appended)} differs from call order ${JSON.stringify(seenIds)}`);
          }
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
