/**
 * Unit tests for the literature tool set and ToolRecorder (literature-agent
 * Requirements 2.14, 4.1, 6.1, 12.3, 12.4).
 *
 * All values are TEST ONLY: fake base URLs on the reserved `.invalid` TLD, fake
 * keys, a fake contact address, fake works. Config comes from a temporary
 * directory; `app-config/` is never modified. The limiter clock is virtual and
 * no real network call is made.
 */
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import type { FunctionTool } from "@strands-agents/sdk";
import { ConfigError } from "@/lib/config/errors";
import type { LoadOptions } from "@/lib/config/paths";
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
import { LITERATURE_TOOL_NAMES, type ToolCallRecord } from "../schemas";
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
import { fakeCall, fakeWork } from "./fixtures";

const RUN_ID = "run-test-only";
const START_MS = 1_700_000_000_000; // TEST ONLY
const OPENALEX_KEY = "TEST-ONLY-openalex-key-1"; // TEST ONLY
const S2_KEY = "TEST-ONLY-s2-key-2"; // TEST ONLY
const CONTACT = "contact-test-only@example.invalid"; // TEST ONLY
const ENV_VALUES: Record<string, string> = {
  OPENALEX_API_URL: "https://openalex.test-only.invalid/", // TEST ONLY
  CROSSREF_API_URL: "https://crossref.test-only.invalid/", // TEST ONLY
  SEMANTIC_SCHOLAR_API_URL: "https://s2.test-only.invalid/", // TEST ONLY
  OPENALEX_API_KEY: OPENALEX_KEY,
  SEMANTIC_SCHOLAR_API_KEY: S2_KEY,
  LITERATURE_CONTACT_EMAIL: CONTACT,
};

const DESCRIPTIONS: ToolDescriptions = {
  openalex_search_works: "TEST ONLY description of openalex body",
  crossref_lookup_doi: "TEST ONLY description of crossref body",
  semantic_scholar_search_papers: "TEST ONLY description of s2 search body",
  semantic_scholar_get_paper: "TEST ONLY description of s2 paper body",
};

const temp = useTempDirs();

interface FakeClock extends LimiterClock, Clock {
  t: number;
}

function fakeClock(): FakeClock {
  const c: FakeClock = {
    t: START_MS,
    nowMs: () => c.t,
    now: () => c.t,
    isoNow: () => new Date(c.t).toISOString(),
    sleep: (ms) => {
      c.t += ms;
      return Promise.resolve();
    },
  };
  return c;
}

function runtimeConfig(maxResults: number | null = 7): LoadOptions {
  const data = YAML.parse(readCommittedConfigText("runtime")) as {
    literature_tools: Record<string, unknown>;
  };
  for (const api of ["openalex", "crossref", "semantic_scholar"]) {
    data.literature_tools[api] = {
      timeout_seconds: 5, // TEST ONLY
      min_interval_seconds: 1, // TEST ONLY
    };
  }
  data.literature_tools.max_results_per_search = maxResults; // TEST ONLY
  return { configDir: temp.writeConfigDir({ runtime: data }) };
}

function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

const OPENALEX_OK = {
  results: [
    {
      id: "https://openalex.test-only.invalid/W1",
      display_name: "Fake title A",
    },
    {
      id: "https://openalex.test-only.invalid/W2",
      display_name: "Fake title B",
    },
  ],
};
const CROSSREF_OK = {
  message: { DOI: "10.0000/fake.1", title: ["Fake crossref title"] },
};
const S2_PAPER_OK = { paperId: "fakepaper1", title: "Fake paper title" };

interface Setup {
  tools: Map<string, FunctionTool>;
  lookupDoi: (doi: string) => Promise<ToolCallRecord>;
  store: ResearchStore;
  latch: FatalLatch;
  urls: string[];
  call: (name: LiteratureToolName, input: unknown) => Promise<string>;
}

async function setup(opts: {
  respond: (url: URL) => Response | Promise<Response>;
  store?: ResearchStore;
  env?: Record<string, string>;
  config?: LoadOptions;
  initialStore?: MemoryResearchStore;
}): Promise<Setup> {
  const clock = fakeClock();
  const store = opts.store ?? opts.initialStore ?? new MemoryResearchStore();
  const urls: string[] = [];
  const fetch: FetchFn = (url) => {
    urls.push(url.toString());
    return Promise.resolve(opts.respond(url));
  };
  const envValues = opts.env ?? ENV_VALUES;
  const env: HttpEnv = { get: (n) => envValues[n] };
  const config = opts.config ?? runtimeConfig();
  const variable: Record<LiteratureApi, BaseUrlVariable> = {
    openalex: "OPENALEX_API_URL",
    crossref: "CROSSREF_API_URL",
    semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
  };
  const mk = (api: LiteratureApi) =>
    new HttpClient({
      api,
      baseUrlVariable: variable[api],
      fetch,
      env,
      limiter: new RateLimiter(clock),
      clock,
      config,
    });
  const latch = new FatalLatch();
  const initial = await (opts.initialStore ?? new MemoryResearchStore()).load(
    RUN_ID,
  );
  const recorder = createToolRecorder({
    store,
    runId: RUN_ID,
    stageResultId: null,
    initial,
    seq: createSeqAllocator(initial),
  });
  const set = buildLiteratureTools({
    clients: {
      openalex: mk("openalex"),
      crossref: mk("crossref"),
      semanticScholar: mk("semantic_scholar"),
    },
    env,
    recorder,
    descriptions: DESCRIPTIONS,
    latch,
    clock,
    config,
  });
  const tools = new Map(set.tools.map((t) => [t.name, t]));
  return {
    tools,
    lookupDoi: set.lookupDoi,
    store,
    latch,
    urls,
    call: async (name, input) => {
      const tool = tools.get(name);
      if (tool === undefined) throw new Error(`no tool ${name}`);
      return (await tool.invoke(input)) as string;
    },
  };
}

interface ParsedResult {
  tool_call_id: string | null;
  outcome: string;
  http_status: number | null;
  error: { code: string; message: string } | null;
  works: { work_key: string; title: string }[];
}

function parse(text: string): ParsedResult {
  return parseDataBlock("tool_result", text) as ParsedResult;
}

const VALID_INPUT: Record<LiteratureToolName, unknown> = {
  openalex_search_works: { query: "fake query" },
  crossref_lookup_doi: { doi: "10.0000/fake.1" },
  semantic_scholar_search_papers: { query: "fake query" },
  semantic_scholar_get_paper: { paper_id: "fakepaper1" },
};

beforeEach(() => {
  resetLimitersForTests();
});

describe("tool descriptions", () => {
  it("come from the given fragment bodies, one tool per name", async () => {
    const s = await setup({ respond: () => json({}) });
    expect([...s.tools.keys()].sort()).toEqual(
      [...LITERATURE_TOOL_NAMES].sort(),
    );
    for (const name of LITERATURE_TOOL_NAMES) {
      expect(s.tools.get(name)?.description).toBe(DESCRIPTIONS[name]);
    }
  });
});

describe("successful calls", () => {
  it("returns a tool_result block with Work_Keys and records the call first", async () => {
    const s = await setup({ respond: () => json(OPENALEX_OK) });
    const result = parse(
      await s.call("openalex_search_works", { query: "fake query" }),
    );
    expect(result).toMatchObject({
      tool_call_id: "t-1",
      outcome: "ok",
      http_status: 200,
      error: null,
    });
    expect(result.works.map((w) => w.work_key)).toEqual(["w-1", "w-2"]);
    const record = await s.store.load(RUN_ID);
    expect([...record.toolCalls.keys()]).toEqual(["t-1"]);
    expect(record.toolCalls.get("t-1")).toMatchObject({
      initiatedBy: "model",
      arguments: { query: "fake query" },
      workKeys: ["w-1", "w-2"],
    });
    expect(s.latch.tripped).toBe(false);
  });

  it("returns a not_found result for an unknown DOI as a normal result", async () => {
    const s = await setup({ respond: () => new Response("", { status: 404 }) });
    const result = parse(
      await s.call("crossref_lookup_doi", { doi: "10.0000/fake.1" }),
    );
    expect(result).toMatchObject({
      outcome: "not_found",
      http_status: 404,
      error: null,
      works: [],
    });
    expect(s.latch.tripped).toBe(false);
  });
});

describe("client errors become tool error results", () => {
  type Case = {
    label: string;
    tool: LiteratureToolName;
    input: unknown;
    respond: () => Response | Promise<Response>;
    env?: Record<string, string>;
    code: string;
    status: number | null;
  };
  const cases: Case[] = [
    {
      label: "base_url_unset",
      tool: "openalex_search_works",
      input: VALID_INPUT.openalex_search_works,
      respond: () => json(OPENALEX_OK),
      env: { ...ENV_VALUES, OPENALEX_API_URL: "" },
      code: "base_url_unset",
      status: null,
    },
    {
      label: "timeout",
      tool: "crossref_lookup_doi",
      input: VALID_INPUT.crossref_lookup_doi,
      respond: () => {
        throw Object.assign(new Error("fake abort"), { name: "TimeoutError" });
      },
      code: "timeout",
      status: null,
    },
    {
      label: "network",
      tool: "semantic_scholar_search_papers",
      input: VALID_INPUT.semantic_scholar_search_papers,
      respond: () => {
        throw new Error("fake network failure");
      },
      code: "network",
      status: null,
    },
    {
      label: "http_status (OpenAlex refusal)",
      tool: "openalex_search_works",
      input: VALID_INPUT.openalex_search_works,
      respond: () => new Response("", { status: 403 }),
      code: "http_status",
      status: 403,
    },
    {
      label: "http_status 500",
      tool: "semantic_scholar_get_paper",
      input: VALID_INPUT.semantic_scholar_get_paper,
      respond: () => new Response("", { status: 500 }),
      code: "http_status",
      status: 500,
    },
    {
      label: "rate_limited (429)",
      tool: "openalex_search_works",
      input: VALID_INPUT.openalex_search_works,
      respond: () =>
        new Response("", { status: 429, headers: { "retry-after": "2" } }),
      code: "rate_limited",
      status: 429,
    },
    {
      label: "invalid_body (not JSON)",
      tool: "crossref_lookup_doi",
      input: VALID_INPUT.crossref_lookup_doi,
      respond: () => new Response("not json", { status: 200 }),
      code: "invalid_body",
      status: 200,
    },
    {
      label: "invalid_body (wrong shape)",
      tool: "openalex_search_works",
      input: VALID_INPUT.openalex_search_works,
      respond: () => json({ results: "nope" }),
      code: "invalid_body",
      status: 200,
    },
    {
      label: "invalid_arguments (dot path segment)",
      tool: "semantic_scholar_get_paper",
      input: { paper_id: ".." },
      respond: () => json(S2_PAPER_OK),
      code: "invalid_arguments",
      status: null,
    },
    {
      label: "invalid_arguments (schema)",
      tool: "openalex_search_works",
      input: { query: "" },
      respond: () => json(OPENALEX_OK),
      code: "invalid_arguments",
      status: null,
    },
  ];

  for (const c of cases) {
    it(`${c.label}: error result in a tool_result block, record stored, loop continues`, async () => {
      let failing = true;
      const s = await setup({
        env: c.env,
        respond: (url) => {
          if (failing) return c.respond();
          return url.host.startsWith("crossref")
            ? json(CROSSREF_OK)
            : json(OPENALEX_OK);
        },
      });
      const text = await s.call(c.tool, c.input);
      expect(text.startsWith("<tool_result>\n")).toBe(true);
      expect(text.endsWith("\n</tool_result>")).toBe(true);
      const result = parse(text);
      expect(result.outcome).toBe("error");
      expect(result.http_status).toBe(c.status);
      expect(result.error?.code).toBe(c.code);
      expect(result.error?.message.length).toBeGreaterThan(0);
      expect(result.works).toEqual([]);
      expect(result.tool_call_id).toBe("t-1");

      const stored = (await s.store.load(RUN_ID)).toolCalls.get("t-1");
      expect(stored).toMatchObject({
        outcome: "error",
        errorCode: c.code,
        httpStatus: c.status,
      });
      expect(s.latch.tripped).toBe(false);

      // The loop can continue: a following valid call is recorded as t-2.
      failing = false;
      // Crossref is used because the base_url_unset case leaves OpenAlex unset.
      const next = parse(
        await s.call("crossref_lookup_doi", VALID_INPUT.crossref_lookup_doi),
      );
      expect(next.outcome).toBe("ok");
      expect(next.tool_call_id).toBe("t-2");
      expect(s.latch.tripped).toBe(false);
    });
  }

  it("invalid arguments make no HTTP request and store arguments: null", async () => {
    const s = await setup({ respond: () => json(OPENALEX_OK) });
    await s.call("openalex_search_works", { query: "q", extra: "x" });
    expect(s.urls).toEqual([]);
    expect(
      (await s.store.load(RUN_ID)).toolCalls.get("t-1")?.arguments,
    ).toBeNull();
  });

  it("holds no key, contact address or URL in the result or the record", async () => {
    const s = await setup({ respond: () => new Response("", { status: 500 }) });
    const text = await s.call("openalex_search_works", { query: "q" });
    const stored = JSON.stringify([
      ...(await s.store.load(RUN_ID)).toolCalls.values(),
    ]);
    for (const secret of [OPENALEX_KEY, S2_KEY, CONTACT, "test-only.invalid"]) {
      expect(text).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
  });
});

describe("fatal failures trip the latch", () => {
  class FailingStore extends MemoryResearchStore {
    readonly failure = new Error("fake store failure");
    override async appendToolCall(): Promise<void> {
      throw this.failure;
    }
  }

  it("a Research_Store failure trips the latch and returns a short error result", async () => {
    const store = new FailingStore();
    const s = await setup({ respond: () => json(OPENALEX_OK), store });
    const text = await s.call("openalex_search_works", { query: "q" });
    expect(s.latch.tripped).toBe(true);
    expect(s.latch.error).toBe(store.failure);
    const result = parse(text);
    expect(result).toMatchObject({
      tool_call_id: null,
      outcome: "error",
      works: [],
    });
    expect(result.error?.code).toBe("internal");
    expect(text).not.toContain("fake store failure");
  });

  it("a null config value trips the latch with the ConfigError", async () => {
    const s = await setup({
      respond: () => json(OPENALEX_OK),
      config: runtimeConfig(null),
    });
    const text = await s.call("openalex_search_works", { query: "q" });
    expect(s.latch.tripped).toBe(true);
    expect(s.latch.error).toBeInstanceOf(ConfigError);
    expect(s.urls).toEqual([]);
    expect(parse(text).error?.code).toBe("internal");
    expect((await s.store.load(RUN_ID)).toolCalls.size).toBe(0);
  });

  it("lookupDoi rethrows the latched store failure", async () => {
    const store = new FailingStore();
    const s = await setup({ respond: () => json(CROSSREF_OK), store });
    await expect(s.lookupDoi("10.0000/fake.1")).rejects.toBe(store.failure);
    expect(s.latch.tripped).toBe(true);
  });
});

describe("lookupDoi", () => {
  it("writes one record with initiatedBy code", async () => {
    const s = await setup({ respond: () => json(CROSSREF_OK) });
    const record = await s.lookupDoi("10.0000/fake.1");
    expect(record).toMatchObject({
      id: "t-1",
      tool: "crossref_lookup_doi",
      initiatedBy: "code",
      outcome: "ok",
      arguments: { doi: "10.0000/fake.1" },
      workKeys: ["w-1"],
    });
    const stored = await s.store.load(RUN_ID);
    expect(stored.toolCalls.size).toBe(1);
    expect(stored.toolCalls.get("t-1")?.initiatedBy).toBe("code");
    expect(stored.entries.filter((e) => e.kind === "tool_call")).toHaveLength(
      1,
    );
    expect(s.urls).toHaveLength(1);
  });

  it("returns an error record for a failed lookup without tripping the latch", async () => {
    const s = await setup({ respond: () => new Response("", { status: 500 }) });
    const record = await s.lookupDoi("10.0000/fake.1");
    expect(record).toMatchObject({
      outcome: "error",
      errorCode: "http_status",
      initiatedBy: "code",
    });
    expect(s.latch.tripped).toBe(false);
  });
});

describe("numbering continues after the stored record", () => {
  it("Work_Keys, call ids and seq continue after the largest stored number", async () => {
    const initial = new MemoryResearchStore();
    // Gaps on purpose: largest call number 4, largest work number 7.
    const seed = (id: number, seq: number, works: number[]): ToolCallEntry => ({
      kind: "tool_call",
      seq,
      call: fakeCall(id, { workKeys: works.map((n) => `w-${n}`) }),
      works: works.map((n) => fakeWork(n, { toolCallId: `t-${id}` })),
    });
    await initial.appendToolCall(RUN_ID, null, seed(2, 1, [3]));
    await initial.appendToolCall(RUN_ID, null, seed(4, 5, [7]));

    const s = await setup({
      respond: () => json(OPENALEX_OK),
      initialStore: initial,
    });
    const result = parse(await s.call("openalex_search_works", { query: "q" }));
    expect(result.tool_call_id).toBe("t-5");
    expect(result.works.map((w) => w.work_key)).toEqual(["w-8", "w-9"]);

    const record = await s.store.load(RUN_ID);
    const seqs = record.entries.map((e) => e.seq);
    expect(Math.max(...seqs)).toBe(6);
    expect(new Set(seqs).size).toBe(seqs.length);
  });
});
