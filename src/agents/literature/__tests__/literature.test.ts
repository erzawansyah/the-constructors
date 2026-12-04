/**
 * Unit tests for the Literature core (src/agents/literature/literature.ts).
 *
 * Feature: literature-agent (task 14.3).
 * Validates: Requirements 3.4, 3.6, 3.8, 4.4, 4.5, 4.6, 4.8, 6.2, 6.3, 6.5,
 * 7.3, 8.2, 8.3, 8.5, 8.10, 8.11, 9.2, 9.4, 10.5, 10.6, 10.7, 10.8, 10.11,
 * 11.2, 11.4, 12.1, 12.4, 15.5.
 *
 * Models are scripted Fake_Models behind a router (a request is routed by the
 * tools it offers, so concurrent decisions do not depend on call order). HTTP
 * goes through fake fetch functions and real HttpClients on a virtual clock.
 * Stores and writers are the memory implementations. Every config value is a
 * TEST ONLY value written to a temp directory; `app-config/` is never
 * modified. All works, DOIs, titles and authors are fake.
 */
import type {
  Message,
  ModelStreamEvent,
  StreamOptions,
} from "@strands-agents/sdk";
import { Uncertain } from "@strands-agents/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { ConfigError, type LoadOptions, type PromptStage } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";

import { FakeModel, step, type FakeStep } from "../../__tests__/fake-model";
import { TraceWriteError } from "../../decision/decide";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
} from "../../structured/structured-call";
import type { TraceRecord } from "../../trace/record";
import { MemorySink, type TraceSink } from "../../trace/sink";
import { MemoryCatalogWriter } from "../catalog-writer";
import { MemoryDecisionWriter } from "../decision-writer";
import {
  MemoryLiteratureInterruptSource,
  type LiteratureInterruptSource,
} from "../interrupt-source";
import {
  createLiteratureCore,
  LiteratureBoundFailure,
  type AttemptResult,
  type LiteratureDeps,
} from "../literature";
import {
  MemoryResearchStore,
  type ResearchStore,
  type ToolCallEntry,
} from "../research-store";
import { assignDraftIds } from "../research-loop";
import type { BriefField, DraftModelOutput, Statement } from "../schemas";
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
import { buildLiteratureTools } from "../tools/tool-set";
import { formatCitationText, verificationNoteSchema } from "../verification";
import { cited, modelKnowledge } from "./fixtures";

// ---------------------------------------------------------------- constants

const RUN_ID = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY
const STAGE_RESULT_ID = "00000000-0000-4000-8000-0000000000b2"; // TEST ONLY
const START_MS = 1_700_000_000_000; // TEST ONLY
const STRUCTURED_TOOL = "strands_structured_output"; // SDK 1.26.0
const OPENALEX_HOST = "openalex.test-only.invalid";
const CROSSREF_HOST = "crossref.test-only.invalid";
const S2_HOST = "s2.test-only.invalid";
const LICENSE_URL = "https://license.test-only.invalid/open"; // TEST ONLY
const SINK_FAILURE = "TEST ONLY sink failure";

const ENV_VALUES: Record<string, string> = {
  OPENALEX_API_URL: `https://${OPENALEX_HOST}/`,
  CROSSREF_API_URL: `https://${CROSSREF_HOST}/`,
  SEMANTIC_SCHOLAR_API_URL: `https://${S2_HOST}/`,
};

const GATE_USE = "TEST ONLY use existing";
const GATE_BUILD = "TEST ONLY build new";
const LICENSE_UNKNOWN_TEXT = "TEST ONLY license unknown";

const THEORY_OPTIONS = ["TEST ONLY alternative A", "TEST ONLY alternative B"];

type Role = "scientist" | "business";
type Docs = Record<
  "procedure" | "runtime" | "copy" | "model",
  Record<string, unknown>
>;

// ------------------------------------------------------------------- config

function setPath(doc: Record<string, unknown>, dotted: string, value: unknown) {
  const parts = dotted.split(".");
  let node = doc;
  for (const part of parts.slice(0, -1)) {
    node = node[part] as Record<string, unknown>;
  }
  node[parts[parts.length - 1] as string] = value;
}

const temp = useTempDirs();

/** TEST ONLY values for every key the core reads, then `mutate`. */
function buildConfig(mutate?: (docs: Docs) => void): LoadOptions {
  const docs = {} as Docs;
  for (const id of ["procedure", "runtime", "copy", "model"] as const) {
    docs[id] = YAML.parse(readCommittedConfigText(id)) as Record<
      string,
      unknown
    >;
  }
  setPath(docs.procedure, "literature.max_iterations", 6);
  setPath(docs.procedure, "literature.min_citations_per_decision", 2);
  setPath(docs.procedure, "literature.max_theory_questions", 2);
  setPath(
    docs.procedure,
    "literature.criteria.measures_construct",
    "TEST ONLY measures question",
  );
  setPath(
    docs.procedure,
    "literature.criteria.business_key_decision",
    "TEST ONLY key decision question",
  );
  setPath(docs.model, STRUCTURED_OUTPUT_ATTEMPTS_KEY, 2);
  for (const api of ["openalex", "crossref", "semantic_scholar"]) {
    setPath(docs.runtime, `literature_tools.${api}`, {
      timeout_seconds: 5,
      min_interval_seconds: 1,
    });
  }
  setPath(docs.runtime, "literature_tools.max_results_per_search", 7);
  setPath(
    docs.copy,
    "literature.existing_scale_question",
    "TEST ONLY gate question\n{scale_list}",
  );
  setPath(
    docs.copy,
    "literature.scale_list_item_template",
    "{scale_name}|{citation}|{doi}|{doi_status}|{license_status}",
  );
  setPath(docs.copy, "literature.option_use_existing_scale", GATE_USE);
  setPath(docs.copy, "literature.option_build_new_scale", GATE_BUILD);
  setPath(docs.copy, "literature.license_status.unknown", LICENSE_UNKNOWN_TEXT);
  setPath(docs.copy, "literature.doi_verified_label", "TEST ONLY verified");
  setPath(docs.copy, "literature.doi_unverified_label", "TEST ONLY unverified");
  setPath(docs.copy, "literature.doi_missing_label", "TEST ONLY no doi");
  mutate?.(docs);
  return { configDir: temp.writeConfigDir(docs) };
}

// ------------------------------------------------------------ fake services

interface FakeClock extends LimiterClock {
  t: number;
  now(): number;
  isoNow(): string;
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function openAlexResult(n: number, doi: string | null) {
  return {
    id: `https://${OPENALEX_HOST}/W${n}`,
    display_name: `Fake title ${n}`,
    ...(doi === null ? {} : { doi }),
    publication_year: 2000 + n,
    authorships: [{ author: { display_name: `Fakeauthor ${n}` } }],
    primary_location: { source: { display_name: `Fake Journal ${n}` } },
  };
}

/** w-1 and w-4 share a DOI; w-3 has none. */
const OPENALEX_RESULTS = [
  openAlexResult(1, "https://doi.org/10.0000/FAKE.1"),
  openAlexResult(2, "10.0000/fake.2"),
  openAlexResult(3, null),
  openAlexResult(4, "10.0000/fake.1"),
  openAlexResult(5, "10.0000/fake.5"),
  openAlexResult(6, "10.0000/fake.6"),
];

function crossrefOk(doi: string, title: string, extra: object = {}) {
  return {
    message: {
      DOI: doi,
      title: [title],
      author: [{ given: "Fake", family: "Crossrefauthor" }],
      "container-title": ["Fake Crossref Journal"],
      issued: { "date-parts": [[2001]] },
      ...extra,
    },
  };
}

function respond(url: URL): Response {
  if (url.host === OPENALEX_HOST) {
    const query = url.searchParams.get("search");
    if (query === "boom") return json({}, 500);
    if (query === "nothing here") return json({ results: [] });
    return json({ results: OPENALEX_RESULTS });
  }
  if (url.host === CROSSREF_HOST) {
    const doi = decodeURIComponent(url.pathname.split("/").pop() as string);
    switch (doi) {
      case "10.0000/fake.1":
        return json(
          crossrefOk(doi, "Fake crossref title 1", {
            license: [{ URL: LICENSE_URL, "content-version": "vor" }],
          }),
        );
      case "10.0000/fake.2":
        return json(crossrefOk(doi, "Fake crossref title 2"));
      case "10.0000/fake.5":
        return json({}, 404);
      default:
        return json({}, 500);
    }
  }
  throw new Error(`unexpected host ${url.host}`);
}

// --------------------------------------------------------------- routing

type RequestKind =
  | "research"
  | "decision"
  | "theory"
  | "committee"
  | "revision";

/**
 * Fake_Model that routes a request by the tools it offers: the research tools
 * go to the research script; a single `es<n>` or `tc<n>` property is a closed
 * decision answered from `answers` (default `false`); `question` is a
 * Theory_Question; `alternative_index` is a Committee_Decision.
 */
class Router extends FakeModel {
  readonly requests: { kind: RequestKind; key: string | null }[] = [];
  /** The messages of every Committee_Decision request, as JSON text. */
  readonly committeeInputs: string[] = [];
  /** The messages of every Framework_Revision request, as JSON text. */
  readonly revisionInputs: string[] = [];
  private readonly revision: FakeModel;
  private readonly research: FakeModel;
  private readonly theory: FakeModel;
  private readonly committee: FakeModel;

  constructor(
    research: readonly FakeStep[],
    theory: readonly FakeStep[],
    committee: readonly FakeStep[],
    private readonly answers: Readonly<Record<string, string>>,
    revision: readonly FakeStep[],
  ) {
    super([]);
    this.revision = new FakeModel(revision, { repeatLast: true });
    this.research = new FakeModel(research, { repeatLast: true });
    this.theory = new FakeModel(theory, { repeatLast: true });
    this.committee = new FakeModel(committee, { repeatLast: true });
  }

  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const specs = options?.toolSpecs ?? [];
    if (specs.some((s) => s.name === "openalex_search_works")) {
      this.requests.push({ kind: "research", key: null });
      yield* this.research.stream(messages, options);
      return;
    }
    const schema = specs[0]?.inputSchema as
      | { properties?: Record<string, unknown> }
      | undefined;
    const props = Object.keys(schema?.properties ?? {});
    if (props.includes("framework") && props.includes("orbiting_constructs")) {
      this.requests.push({ kind: "revision", key: null });
      this.revisionInputs.push(JSON.stringify(messages));
      yield* this.revision.stream(messages, options);
      return;
    }
    if (props.includes("option")) {
      this.requests.push({ kind: "committee", key: null });
      this.committeeInputs.push(JSON.stringify(messages));
      yield* this.committee.stream(messages, options);
      return;
    }
    if (props.includes("question")) {
      this.requests.push({ kind: "theory", key: null });
      yield* this.theory.stream(messages, options);
      return;
    }
    const key = props.length === 1 ? (props[0] as string) : "";
    if (/^(es|tc)[1-9][0-9]*$/.test(key)) {
      this.requests.push({ kind: "decision", key });
      const answer = this.answers[key] ?? "false";
      yield* new FakeModel([step.tool({ [key]: { answer } })]).stream(
        messages,
        options,
      );
      return;
    }
    throw new Error(
      `Router: unrouted request with properties [${props.join(", ")}]`,
    );
  }

  count(kind: RequestKind): number {
    return this.requests.filter((r) => r.kind === kind).length;
  }

  decisionKeys(): string[] {
    return this.requests
      .filter((r) => r.kind === "decision")
      .map((r) => r.key as string);
  }
}

// ---------------------------------------------------------------- scripts

const SEARCH = step.tool(
  { query: "fake query" },
  { toolName: "openalex_search_works" },
);
const SEARCH_EMPTY = step.tool(
  { query: "nothing here" },
  { toolName: "openalex_search_works" },
);
const SEARCH_BOOM = step.tool(
  { query: "boom" },
  { toolName: "openalex_search_works" },
);
const LOOKUP_FAKE2 = step.tool(
  { doi: "10.0000/fake.2" },
  { toolName: "crossref_lookup_doi" },
);
const FINAL = (draftOutput: DraftModelOutput) =>
  step.tool(draftOutput, { toolName: STRUCTURED_TOOL });
/** The model keys each option text by its alternative's label. */
const THEORY_STEP = step.tool({
  question: "TEST ONLY theory question",
  options: { A: THEORY_OPTIONS[0], B: THEORY_OPTIONS[1] },
});
/** The framework revision that changes nothing: the default research framework. */
const REVISION_UNCHANGED = step.tool({
  framework: framework(),
  orbiting_constructs: [],
});
const COMMITTEE_STEP = step.tool({
  option: "B",
  rationale: "TEST ONLY rationale",
});

function framework(
  parts: {
    definition?: Statement;
    dimension?: Statement;
    indicator?: Statement;
  } = {},
): DraftModelOutput["framework"] {
  return {
    definition: parts.definition ?? cited("w-1", "w-2"),
    dimensions: [
      {
        name: "TEST ONLY dimension",
        definition: parts.dimension ?? cited("w-1", "w-2"),
        indicators: [{ description: parts.indicator ?? cited("w-1") }],
      },
    ],
  };
}

function draft(over: Partial<DraftModelOutput> = {}): DraftModelOutput {
  return {
    framework: framework(),
    existing_scales: [],
    orbiting_constructs: [],
    theory_choices: [],
    ...over,
  };
}

function scale(n: number, workKey: string) {
  return {
    name: `Fake scale ${n}`,
    construct_measured: `Fake construct ${n}`,
    work_key: workKey,
  };
}

function theoryChoices(count: number): DraftModelOutput["theory_choices"] {
  return Array.from({ length: count }, (_, i) => ({
    point: `TEST ONLY point ${i + 1}`,
    brief_field: null,
    alternatives: [
      { ...cited("w-1"), follows_brief: false },
      { ...cited("w-2"), follows_brief: false },
    ],
  }));
}

function briefFor(role: Role) {
  return {
    requestText: "TEST ONLY request",
    creatorRole: role,
    constructName: "TEST ONLY construct",
    checklist: {
      construct_definition: "TEST ONLY definition",
      target_population: "TEST ONLY population",
      intended_dimensions: "TEST ONLY dimensions",
      time_frame: "TEST ONLY time frame",
      context_of_use: "TEST ONLY context",
    },
    clinical: {
      classification: "non_clinical" as const,
      gateChoice: null,
      constructSource: "request" as const,
    },
    interviewTurns: 1,
  };
}

// ---------------------------------------------------------------- harness

interface Opts {
  research?: readonly FakeStep[];
  theory?: readonly FakeStep[];
  committee?: readonly FakeStep[];
  revision?: readonly FakeStep[];
  answers?: Record<string, string>;
  mutate?: (docs: Docs) => void;
  role?: Role;
  sink?: TraceSink;
  store?: ResearchStore;
  decisionWriter?: MemoryDecisionWriter;
}

function setup(o: Opts = {}) {
  const config = buildConfig(o.mutate);
  const clock = fakeClock();
  const router = new Router(
    o.research ?? [SEARCH, FINAL(draft())],
    o.theory ?? [THEORY_STEP],
    o.committee ?? [COMMITTEE_STEP],
    o.answers ?? {},
    o.revision ?? [REVISION_UNCHANGED],
  );
  const memory = new MemorySink();
  const sink = o.sink ?? memory;
  const store = o.store ?? new MemoryResearchStore();
  const catalog = new MemoryCatalogWriter();
  const decisions = o.decisionWriter ?? new MemoryDecisionWriter();
  let tick = 0;
  const rawInterrupts = new MemoryLiteratureInterruptSource(
    () => new Date(START_MS + tick++ * 1000),
  );
  const interrupts: LiteratureInterruptSource = rawInterrupts;
  const fetchLog: URL[] = [];
  const fetch: FetchFn = (url) => {
    fetchLog.push(url);
    return Promise.resolve(respond(url));
  };
  const env: HttpEnv = { get: (n) => ENV_VALUES[n] };
  const variable: Record<LiteratureApi, BaseUrlVariable> = {
    openalex: "OPENALEX_API_URL",
    crossref: "CROSSREF_API_URL",
    semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
  };
  const client = (api: LiteratureApi) =>
    new HttpClient({
      api,
      baseUrlVariable: variable[api],
      fetch,
      env,
      limiter: new RateLimiter(clock),
      clock,
      config,
    });
  let builds = 0;
  const built: BuiltModel = {
    model: router,
    target: { kind: "stage", stage: "literature" },
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  const deps: LiteratureDeps = {
    buildModel: () => {
      builds += 1;
      return built;
    },
    loadPrompt: (stage: PromptStage, cfg?: LoadOptions) =>
      loadPrompt(stage, cfg === undefined ? {} : { config: cfg }),
    buildTools: (recorder, latch, descriptions) =>
      buildLiteratureTools({
        clients: {
          openalex: client("openalex"),
          crossref: client("crossref"),
          semanticScholar: client("semantic_scholar"),
        },
        env,
        recorder,
        descriptions,
        latch,
        clock,
        config,
      }),
    sink,
    interrupts,
    research: store,
    catalog,
    decisions,
    clock,
    config,
  };
  const core = createLiteratureCore(deps);
  const role = o.role ?? "scientist";

  return {
    config,
    router,
    memory,
    store,
    catalog,
    decisions,
    fetchLog,
    builds: () => builds,
    run: (over: { role?: Role; answer?: unknown } = {}) => {
      const r = over.role ?? role;
      return core.runAttempt({
        runId: RUN_ID,
        creatorRole: r,
        brief: briefFor(r),
        stageResultId: STAGE_RESULT_ID,
        ...(over.answer === undefined ? {} : { answer: over.answer }),
      });
    },
    /** Opens a literature row, optionally answered; returns its (UUID) id. */
    openRow(
      question: string,
      options: readonly string[] | null,
      purpose: string | null,
      answer?: string,
    ): string {
      const row = rawInterrupts.open(RUN_ID, question, options, purpose);
      if (answer !== undefined) rawInterrupts.answer(row.id, answer);
      return row.id;
    },
    /** Opens and answers the row of an `ask` result; returns the answer text and row id. */
    answerAsk(result: AttemptResult, optionIndex: number) {
      const asked = ask(result);
      const answer = asked.options[optionIndex] as string;
      const rowId = this_openRow(rawInterrupts, asked, answer);
      return { answer, rowId };
    },
    crossrefDois: () =>
      fetchLog
        .filter((u) => u.host === CROSSREF_HOST)
        .map((u) => decodeURIComponent(u.pathname.split("/").pop() as string)),
  };
}

function this_openRow(
  source: MemoryLiteratureInterruptSource,
  asked: Extract<AttemptResult, { kind: "ask" }>,
  answer: string,
): string {
  const row = source.open(RUN_ID, asked.question, asked.options, asked.purpose);
  source.answer(row.id, answer);
  return row.id;
}

type Harness = ReturnType<typeof setup>;

// ---------------------------------------------------------------- helpers

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function ask(result: AttemptResult) {
  if (result.kind !== "ask")
    throw new Error(`expected ask, got ${result.kind}`);
  return result;
}

function completed(result: AttemptResult) {
  if (result.kind !== "completed") {
    throw new Error(`expected completed, got ${result.kind}`);
  }
  return result.report;
}

function endedEarly(result: AttemptResult) {
  if (result.kind !== "end_early") {
    throw new Error(`expected end_early, got ${result.kind}`);
  }
  return result.basis;
}

/** Fails a sink write when the predicate matches the record. */
class FailingSink implements TraceSink {
  readonly written: TraceRecord[] = [];
  constructor(
    private readonly failOn: (record: TraceRecord, index: number) => boolean,
    readonly error: Error = new Error(SINK_FAILURE),
  ) {}
  async write(record: TraceRecord): Promise<void> {
    if (this.failOn(record, this.written.length)) throw this.error;
    this.written.push(record);
  }
}

function promptVersionOf(h: Harness, stage: PromptStage): string {
  return loadPrompt(stage, { config: h.config }).version;
}

/** One Trace_Record per model request, with prompt stage, version and criterionKey. */
function expectTraceMatchesRequests(h: Harness): void {
  const expected = h.router.requests.map((r) => {
    switch (r.kind) {
      case "research":
        return "literature_research_turn";
      case "decision":
        return r.key as string;
      case "theory":
        return "theory_question";
      case "committee":
        return "committee_decision";
      case "revision":
        return "framework_revision";
    }
  });
  const records = h.memory.records();
  expect(records.map((r) => r.criterionKey).sort()).toEqual(
    [...expected].sort(),
  );
  const stageOf: Record<string, PromptStage> = {
    literature_research_turn: "literature",
    theory_question: "literature_theory_question",
    committee_decision: "literature_committee_decision",
    framework_revision: "literature_framework_revision",
  };
  for (const record of records) {
    const key = record.criterionKey as string;
    const promptStage: PromptStage =
      stageOf[key] ??
      (key.startsWith("es")
        ? "literature_scale_match"
        : "literature_key_decision");
    expect(record.stage).toBe("literature");
    expect(record.promptStage).toBe(promptStage);
    expect(record.promptVersion).toBe(promptVersionOf(h, promptStage));
    expect(record.promptVersion).not.toBeNull();
    expect(record.runId).toBe(RUN_ID);
    expect(record.stageResultId).toBe(STAGE_RESULT_ID);
    expect(record.modelId).toBe("test-only-model-id");
  }
}

beforeEach(() => {
  resetRejectedPairsForTests();
  resetLimitersForTests();
});

// ------------------------------------------------------------------ tests

describe("Literature core: config read before the first model call", () => {
  const NULL_KEYS: readonly (readonly [keyof Docs, string])[] = [
    ["procedure", "literature.max_iterations"],
    ["procedure", "literature.min_citations_per_decision"],
    ["procedure", "literature.max_theory_questions"],
    ["procedure", "literature.criteria.measures_construct"],
    ["procedure", "literature.criteria.business_key_decision"],
    ["model", STRUCTURED_OUTPUT_ATTEMPTS_KEY],
    ["runtime", "literature_tools.openalex.timeout_seconds"],
    ["runtime", "literature_tools.openalex.min_interval_seconds"],
    ["runtime", "literature_tools.crossref.timeout_seconds"],
    ["runtime", "literature_tools.crossref.min_interval_seconds"],
    ["runtime", "literature_tools.semantic_scholar.timeout_seconds"],
    ["runtime", "literature_tools.semantic_scholar.min_interval_seconds"],
    ["runtime", "literature_tools.max_results_per_search"],
    ["copy", "literature.existing_scale_question"],
    ["copy", "literature.scale_list_item_template"],
    ["copy", "literature.option_use_existing_scale"],
    ["copy", "literature.option_build_new_scale"],
    ["copy", "literature.license_status.unknown"],
    ["copy", "literature.doi_verified_label"],
    ["copy", "literature.doi_unverified_label"],
    ["copy", "literature.doi_missing_label"],
  ];

  it.each(NULL_KEYS)(
    "%s key %s null: ConfigError naming the key, no model request",
    async (file, key) => {
      const h = setup({ mutate: (docs) => setPath(docs[file], key, null) });
      const error = await rejection(h.run());
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toContain(key);
      expect(h.router.requests).toHaveLength(0);
      expect(h.builds()).toBe(0);
      expect(h.memory.records()).toHaveLength(0);
      expect(h.fetchLog).toHaveLength(0);
      expect((await h.store.load(RUN_ID)).entries).toHaveLength(0);
    },
  );
});

describe("Literature core: turn bound", () => {
  it("throws LiteratureBoundFailure and persists no report or draft", async () => {
    const h = setup({
      research: [SEARCH],
      mutate: (docs) => setPath(docs.procedure, "literature.max_iterations", 3),
    });
    const error = await rejection(h.run());
    expect(error).toBeInstanceOf(LiteratureBoundFailure);
    const bound = error as LiteratureBoundFailure;
    expect(bound.code).toBe("literature_incomplete");
    expect(bound.copyKey).toBe("pipeline_run.failed_literature_incomplete");
    expect(bound.details).toEqual({
      literature_bound_key: "literature.max_iterations",
    });
    const requests = h.router.count("research");
    expect(requests).toBeGreaterThan(0);
    expect(requests).toBeLessThanOrEqual(3);
    const record = await h.store.load(RUN_ID);
    expect(record.draft).toBeNull();
    expect(record.entries.every((e) => e.kind === "tool_call")).toBe(true);
    expect(h.catalog.rows()).toHaveLength(0);
    expect(h.decisions.rows()).toHaveLength(0);
    expect(h.memory.records()).toHaveLength(requests);
  });
});

describe("Literature core: grounding", () => {
  async function expectRejectedDraft(research: readonly FakeStep[]) {
    const h = setup({ research });
    const error = await rejection(h.run());
    expect(error).toBeInstanceOf(StructuredCallError);
    expect((await h.store.load(RUN_ID)).draft).toBeNull();
    expect(h.catalog.rows()).toHaveLength(0);
    expect(h.decisions.rows()).toHaveLength(0);
  }

  it("rejects a citation to an unknown Work_Key and stores no draft", async () => {
    await expectRejectedDraft([
      SEARCH,
      FINAL(
        draft({ framework: framework({ definition: cited("w-1", "w-99") }) }),
      ),
    ]);
  });

  it("accepts the corrected draft after an unknown Work_Key was rejected", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({ framework: framework({ definition: cited("w-1", "w-99") }) }),
        ),
        FINAL(draft()),
      ],
    });
    const report = completed(await h.run());
    expect(h.router.count("research")).toBe(3);
    expect(report.framework.definition.citations).toEqual(["w-1", "w-2"]);
    expect(JSON.stringify(report)).not.toContain("w-99");
  });

  describe("citation minimum counts distinct identities", () => {
    it.each([
      [
        "definition cites two works with the same DOI",
        framework({ definition: cited("w-1", "w-4") }),
      ],
      ["definition cites one work", framework({ definition: cited("w-1") })],
      [
        "dimension definition cites one work",
        framework({ dimension: cited("w-2") }),
      ],
    ] as const)("rejects: %s", async (_name, fw) => {
      await expectRejectedDraft([SEARCH, FINAL(draft({ framework: fw }))]);
    });

    it("accepts a DOI work and a work without a DOI as two identities", async () => {
      const h = setup({
        research: [
          SEARCH,
          FINAL(
            draft({
              framework: framework({ definition: cited("w-1", "w-3") }),
            }),
          ),
        ],
      });
      const report = completed(await h.run());
      expect(report.framework.definition.citations).toEqual(["w-1", "w-3"]);
    });
  });

  describe("Model_Knowledge_Statement", () => {
    it("accepts a basis search that returned no Works", async () => {
      const h = setup({
        research: [
          SEARCH,
          SEARCH_EMPTY,
          FINAL(
            draft({
              framework: framework({ indicator: modelKnowledge("t-2") }),
            }),
          ),
        ],
      });
      const report = completed(await h.run());
      const statement =
        report.framework.dimensions[0]?.indicators[0]?.description;
      expect(statement).toMatchObject({
        modelKnowledge: true,
        citations: [],
        emptySearchBasis: ["t-2"],
      });
    });

    it("rejects a basis that is not a search call", async () => {
      await expectRejectedDraft([
        SEARCH,
        LOOKUP_FAKE2,
        FINAL(
          draft({ framework: framework({ indicator: modelKnowledge("t-2") }) }),
        ),
      ]);
    });

    it("rejects a basis that is a failed call", async () => {
      await expectRejectedDraft([
        SEARCH,
        SEARCH_BOOM,
        FINAL(
          draft({ framework: framework({ indicator: modelKnowledge("t-2") }) }),
        ),
      ]);
    });

    it("rejects a basis call that returned Works", async () => {
      await expectRejectedDraft([
        SEARCH,
        FINAL(
          draft({ framework: framework({ indicator: modelKnowledge("t-1") }) }),
        ),
      ]);
    });
  });
});

describe("Literature core: DOI verification and catalog", () => {
  const FIVE_SCALES = [
    scale(1, "w-1"), // DOI ok in Crossref
    scale(2, "w-2"), // DOI the model already looked up
    scale(3, "w-5"), // DOI not found
    scale(4, "w-6"), // Crossref error
    scale(5, "w-3"), // no DOI
  ];

  async function runFive() {
    const h = setup({
      research: [
        SEARCH,
        LOOKUP_FAKE2,
        FINAL(draft({ existing_scales: FIVE_SCALES })),
      ],
    });
    const report = completed(await h.run());
    return { h, report };
  }

  it("records every DOI outcome and writes catalog rows for verified entries only", async () => {
    const { h, report } = await runFive();
    const byId = new Map(report.existingScales.map((e) => [e.id, e]));
    const rows = h.catalog.rows();

    expect(rows.map((r) => r.doi)).toEqual([
      "10.0000/fake.1",
      "10.0000/fake.2",
    ]);
    expect(byId.get("es1")).toMatchObject({
      doi: "10.0000/fake.1",
      doiStatus: "verified",
      crossrefTitle: "Fake crossref title 1",
      catalogScaleId: rows[0]?.id,
      match: "false",
    });
    expect(byId.get("es2")).toMatchObject({
      doi: "10.0000/fake.2",
      doiStatus: "verified",
      crossrefTitle: "Fake crossref title 2",
      catalogScaleId: rows[1]?.id,
    });
    expect(byId.get("es3")).toMatchObject({
      doi: "10.0000/fake.5",
      doiStatus: "unverified",
      crossrefTitle: null,
      catalogScaleId: null,
    });
    expect(byId.get("es4")).toMatchObject({
      doi: "10.0000/fake.6",
      doiStatus: "unverified",
      catalogScaleId: null,
    });
    expect(byId.get("es5")).toMatchObject({
      doi: null,
      doiStatus: "unverified",
      catalogScaleId: null,
    });

    const record = await h.store.load(RUN_ID);
    const crossref = [...record.toolCalls.values()].filter(
      (c) => c.tool === "crossref_lookup_doi",
    );
    const by = new Map(crossref.map((c) => [c.arguments?.doi, c]));
    expect(by.get("10.0000/fake.1")).toMatchObject({
      initiatedBy: "code",
      outcome: "ok",
    });
    expect(by.get("10.0000/fake.2")).toMatchObject({
      initiatedBy: "model",
      outcome: "ok",
    });
    expect(by.get("10.0000/fake.5")).toMatchObject({
      initiatedBy: "code",
      outcome: "not_found",
    });
    expect(by.get("10.0000/fake.6")).toMatchObject({
      initiatedBy: "code",
      outcome: "error",
      errorCode: "http_status",
    });
    expect(by.has(undefined)).toBe(false);
  });

  it("does not look up again a DOI the model already looked up", async () => {
    const { h } = await runFive();
    const dois = h.crossrefDois();
    expect(dois.filter((d) => d === "10.0000/fake.2")).toHaveLength(1);
    expect([...dois].sort()).toEqual([
      "10.0000/fake.1",
      "10.0000/fake.2",
      "10.0000/fake.5",
      "10.0000/fake.6",
    ]);
  });

  it("keeps License_Status unknown although the Crossref body has a license field", async () => {
    const { h, report } = await runFive();
    expect(
      report.existingScales.every((e) => e.licenseStatus === "unknown"),
    ).toBe(true);
    expect(h.catalog.rows().every((r) => r.license_status === "unknown")).toBe(
      true,
    );
    expect(JSON.stringify(report)).not.toContain(LICENSE_URL);
    expect(JSON.stringify(h.catalog.rows())).not.toContain(LICENSE_URL);
    expect(
      JSON.stringify([...(await h.store.load(RUN_ID)).toolCalls.values()]),
    ).not.toContain(LICENSE_URL);
  });

  it("adds rows with status draft and a verification_note of exactly five keys", async () => {
    const { h } = await runFive();
    const record = await h.store.load(RUN_ID);
    const row = h.catalog.rows()[0];
    if (row === undefined) throw new Error("no catalog row");
    expect(row).toMatchObject({
      source_type: "external",
      status: "draft",
      name: "Fake scale 1",
      construct_name: "Fake construct 1",
      doi: "10.0000/fake.1",
      pipeline_run_id: RUN_ID,
      data_policy: "research",
      license_status: "unknown",
    });
    expect(row.items).toEqual([]);
    expect(row.citation).toBe(
      formatCitationText(record.works.get("w-1") as never),
    );
    const note = JSON.parse(row.verification_note) as Record<string, unknown>;
    expect(Object.keys(note).sort()).toEqual(
      ["doi", "kind", "run_id", "source", "verified_at"].sort(),
    );
    const parsed = verificationNoteSchema.parse(note);
    const call = [...record.toolCalls.values()].find(
      (c) =>
        c.tool === "crossref_lookup_doi" &&
        c.arguments?.doi === "10.0000/fake.1",
    );
    expect(parsed).toEqual({
      kind: "doi_verification",
      source: "crossref",
      doi: "10.0000/fake.1",
      verified_at: call?.startedAt,
      run_id: RUN_ID,
    });
  });

  it("writes one catalog row for two entries with the same DOI", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(draft({ existing_scales: [scale(1, "w-1"), scale(2, "w-4")] })),
      ],
    });
    const report = completed(await h.run());
    expect(h.catalog.rows()).toHaveLength(1);
    expect(h.crossrefDois()).toEqual(["10.0000/fake.1"]);
    const ids = report.existingScales.map((e) => e.catalogScaleId);
    expect(ids).toEqual([h.catalog.rows()[0]?.id, h.catalog.rows()[0]?.id]);
  });
});

describe("Literature core: Existing_Scale_Gate", () => {
  const TWO_MATCHES = {
    research: [
      SEARCH,
      FINAL(draft({ existing_scales: [scale(1, "w-1"), scale(2, "w-2")] })),
    ] as readonly FakeStep[],
    answers: { es1: "true", es2: "true" },
  };

  function counters(h: Harness) {
    return {
      research: h.router.count("research"),
      decisions: h.router.decisionKeys().length,
      crossref: h.crossrefDois().length,
    };
  }

  it("asks the gate with the Matching_Scales, the copy options and the gate purpose", async () => {
    const h = setup(TWO_MATCHES);
    const asked = ask(await h.run());
    expect(asked.purpose).toBe("existing_scale_gate");
    expect(asked.options).toEqual([GATE_USE, GATE_BUILD]);
    expect(asked.question).toContain("TEST ONLY gate question");
    expect(asked.question).toContain("Fake scale 1|");
    expect(asked.question).toContain("Fake scale 2|");
    expect(asked.question).toContain("10.0000/fake.1");
    expect(asked.question).toContain("TEST ONLY verified");
    expect(asked.question).toContain(LICENSE_UNKNOWN_TEXT);
    expect(h.catalog.rows()).toHaveLength(2);
    expect(h.router.decisionKeys().sort()).toEqual(["es1", "es2"]);
  });

  it("ends early with the matching scales when the Creator chooses the existing scale", async () => {
    const h = setup(TWO_MATCHES);
    const first = await h.run();
    const before = counters(h);
    const { answer } = h.answerAsk(first, 0);

    const basis = endedEarly(await h.run({ answer }));

    const rows = h.catalog.rows();
    expect(basis.matching_scales).toEqual([
      { work_key: "w-1", doi: "10.0000/fake.1", catalog_scale_id: rows[0]?.id },
      { work_key: "w-2", doi: "10.0000/fake.2", catalog_scale_id: rows[1]?.id },
    ]);
    expect(rows).toHaveLength(2);
    // Resume: no new Research_Loop, Crossref lookup or Scale_Match_Decision.
    expect(counters(h)).toEqual(before);
  });

  it("continues and records the gate when the Creator chooses to build a new scale", async () => {
    const h = setup(TWO_MATCHES);
    const first = await h.run();
    const before = counters(h);
    const { answer, rowId } = h.answerAsk(first, 1);

    const report = completed(await h.run({ answer }));

    expect(report.existingScaleGate).toEqual({
      asked: true,
      choice: "build_new",
      interruptId: rowId,
    });
    expect(report.existingScales.map((e) => e.match)).toEqual(["true", "true"]);
    expect(counters(h)).toEqual(before);
  });

  it("asks no gate when every match is false or Uncertain, and keeps the Uncertain in the Trace_Record", async () => {
    const h = setup({
      research: TWO_MATCHES.research,
      answers: { es1: "false", es2: "uncertain" },
    });
    const report = completed(await h.run());
    expect(report.existingScaleGate).toEqual({
      asked: false,
      choice: null,
      interruptId: null,
    });
    expect(report.existingScales.map((e) => e.match)).toEqual([
      "false",
      "uncertain",
    ]);
    const trace = h.memory.records().find((r) => r.criterionKey === "es2");
    expect(trace?.answer).toBeInstanceOf(Uncertain);
    expect((await h.store.load(RUN_ID)).scaleMatches.get("es2")).toBe(
      "uncertain",
    );
  });
});

describe("Literature core: theory", () => {
  it("Scientist: asks in turn, stops at the bound, and the committee decides the rest", async () => {
    const h = setup({
      research: [SEARCH, FINAL(draft({ theory_choices: theoryChoices(3) }))],
    });

    const q1 = ask(await h.run());
    expect(q1).toMatchObject({
      question: "TEST ONLY theory question",
      options: THEORY_OPTIONS,
      purpose: "theory_choice:tc1",
    });
    const a1 = h.answerAsk(q1, 1);
    const q2 = ask(await h.run({ answer: a1.answer }));
    expect(q2.purpose).toBe("theory_choice:tc2");
    const a2 = h.answerAsk(q2, 0);
    const report = completed(await h.run({ answer: a2.answer }));

    expect(h.router.count("theory")).toBe(2);
    expect(h.router.count("committee")).toBe(1);
    expect(h.router.decisionKeys()).toEqual([]);
    const decisions = await h.decisions.findCommitteeDecisions(RUN_ID);
    expect(decisions).toHaveLength(1);
    expect(report.theoryChoices.map((c) => c.resolution)).toEqual([
      { by: "creator", alternativeIndex: 1, interruptId: a1.rowId },
      { by: "creator", alternativeIndex: 0, interruptId: a2.rowId },
      { by: "committee", alternativeIndex: 1, decisionId: decisions[0]?.id },
    ]);
    const row = h.decisions.rows()[0];
    expect(row).toMatchObject({
      runId: RUN_ID,
      theoryChoiceId: "tc3",
      alternativeIndex: 1,
      decision: "Fake statement.",
      rationale: "TEST ONLY rationale",
    });
    expect(row?.details).toMatchObject({
      model_id: "test-only-model-id",
      prompt_stage: "literature_committee_decision",
      prompt_version: promptVersionOf(h, "literature_committee_decision"),
      stage_result_id: STAGE_RESULT_ID,
    });
    expectTraceMatchesRequests(h);
  });

  it("Business: checks every choice once, asks only a true key decision within the bound, the committee decides the rest", async () => {
    const h = setup({
      role: "business",
      research: [SEARCH, FINAL(draft({ theory_choices: theoryChoices(4) }))],
      answers: { tc1: "true", tc2: "true", tc3: "false", tc4: "uncertain" },
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });

    const q1 = ask(await h.run());
    expect(q1.purpose).toBe("theory_choice:tc1");
    expect(h.router.decisionKeys().sort()).toEqual([
      "tc1",
      "tc2",
      "tc3",
      "tc4",
    ]);
    const stored = (await h.store.load(RUN_ID)).keyChecks;
    expect([...stored.entries()]).toEqual([
      ["tc1", "true"],
      ["tc2", "true"],
      ["tc3", "false"],
      ["tc4", "uncertain"],
    ]);
    const uncertain = h.memory.records().find((r) => r.criterionKey === "tc4");
    expect(uncertain?.answer).toBeInstanceOf(Uncertain);

    const a1 = h.answerAsk(q1, 1);
    const report = completed(await h.run({ answer: a1.answer }));

    // tc2 is a key decision but the bound is reached; tc3 is not key; tc4 is Uncertain.
    expect(h.router.count("theory")).toBe(1);
    expect(h.router.count("committee")).toBe(3);
    expect(h.router.decisionKeys()).toHaveLength(4);
    expect(h.decisions.rows().map((r) => r.theoryChoiceId)).toEqual([
      "tc2",
      "tc3",
      "tc4",
    ]);
    expect(report.theoryChoices.map((c) => c.resolution.by)).toEqual([
      "creator",
      "committee",
      "committee",
      "committee",
    ]);
    expectTraceMatchesRequests(h);
  });

  it("writes one agent_decisions row per Committee_Decision and none after a retry", async () => {
    const h = setup({
      research: [SEARCH, FINAL(draft({ theory_choices: theoryChoices(2) }))],
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    const q1 = ask(await h.run());
    const { answer } = h.answerAsk(q1, 0);

    const first = completed(await h.run({ answer }));
    expect(h.decisions.rows()).toHaveLength(1);
    expect(h.router.count("committee")).toBe(1);

    const retry = completed(await h.run({ answer }));
    expect(h.decisions.rows()).toHaveLength(1);
    expect(h.router.count("committee")).toBe(1);
    expect(retry).toEqual(first);
  });
});

describe("Literature core: interrupt mismatch (Requirement 11.4)", () => {
  const GATE = "existing_scale_gate";

  const cases: readonly {
    name: string;
    prepare: (
      h: Harness,
    ) =>
      | { answer?: string; rowId?: string }
      | Promise<{ answer?: string; rowId?: string }>;
    message: string;
  }[] = [
    {
      name: "an answer without any Interrupt_Row",
      prepare: () => ({ answer: "x" }),
      message: "carries an answer but the run has no Interrupt_Row",
    },
    {
      name: "the latest row without an answer in the context",
      prepare: (h) => ({ rowId: h.openRow("q", ["a", "b"], GATE, "a") }),
      message: "is the latest row but the stage context carries no answer",
    },
    {
      name: "an answer that differs from the row",
      prepare: (h) => ({
        answer: "b",
        rowId: h.openRow("q", ["a", "b"], GATE, "a"),
      }),
      message: "differs from the answer of Interrupt_Row",
    },
    {
      name: "an unanswered row that is not the latest",
      prepare: (h) => {
        const rowId = h.openRow("q1", ["a", "b"], GATE);
        h.openRow("q2", ["a", "b"], "theory_choice:tc1", "a");
        return { answer: "a", rowId };
      },
      message: "has no answer but is not the latest row",
    },
    {
      name: "an unrecognised purpose",
      prepare: (h) => ({
        answer: "a",
        rowId: h.openRow("q", ["a", "b"], "bogus", "a"),
      }),
      message: "unrecognised purpose",
    },
    {
      name: "an answer that is not one of the stored options",
      prepare: (h) => ({
        answer: "c",
        rowId: h.openRow("q", ["a", "b"], GATE, "c"),
      }),
      message: "not one of its stored options",
    },
    {
      name: "rows without a stored draft",
      prepare: (h) => ({
        answer: "a",
        rowId: h.openRow("q", ["a", "b"], GATE, "a"),
      }),
      message: "holds no draft",
    },
  ];

  it.each(cases)("fails with no model call for $name", async (c) => {
    const h = setup();
    const { answer, rowId } = await c.prepare(h);
    const error = await rejection(
      h.run(answer === undefined ? {} : { answer }),
    );
    expect((error as Error).message).toContain(c.message);
    if (rowId !== undefined) expect((error as Error).message).toContain(rowId);
    expect(h.router.requests).toHaveLength(0);
    expect(h.memory.records()).toHaveLength(0);
    expect(h.fetchLog).toHaveLength(0);
  });

  it("fails for a theory row naming a Theory_Choice that is not in the stored draft", async () => {
    const store = new MemoryResearchStore();
    await store.saveDraft(RUN_ID, null, assignDraftIds(draft()), 1);
    const h = setup({ store });
    const rowId = h.openRow("q", ["a", "b"], "theory_choice:tc1", "a");
    const error = await rejection(h.run({ answer: "a" }));
    expect((error as Error).message).toContain("Theory_Choice tc1");
    expect((error as Error).message).toContain("not in the stored draft");
    expect((error as Error).message).toContain(rowId);
    expect(h.router.requests).toHaveLength(0);
    expect(h.memory.records()).toHaveLength(0);
  });
});

describe("Literature core: traceability", () => {
  it("writes one Trace_Record per model request with prompt version and criterionKey", async () => {
    const h = setup({
      role: "business",
      research: [
        SEARCH,
        FINAL(
          draft({
            existing_scales: [scale(1, "w-1"), scale(2, "w-2")],
            theory_choices: theoryChoices(2),
          }),
        ),
      ],
      answers: { tc1: "true" },
    });
    ask(await h.run());
    expect(h.router.count("research")).toBe(2);
    expect(h.router.decisionKeys().sort()).toEqual([
      "es1",
      "es2",
      "tc1",
      "tc2",
    ]);
    expect(h.router.count("theory")).toBe(1);
    expectTraceMatchesRequests(h);
  });
});

describe("Literature core: failures end the attempt", () => {
  it("a Trace_Sink failure in the Research_Loop ends the attempt with that error", async () => {
    const sink = new FailingSink(() => true);
    const h = setup({ sink });
    const error = await rejection(h.run());
    expect(error).toBe(sink.error);
    expect(h.router.count("research")).toBe(1);
    expect((await h.store.load(RUN_ID)).draft).toBeNull();
  });

  it("a Trace_Sink failure on a Scale_Match_Decision ends the attempt with a TraceWriteError", async () => {
    const sink = new FailingSink((r) => r.criterionKey === "es1");
    const h = setup({
      sink,
      research: [SEARCH, FINAL(draft({ existing_scales: [scale(1, "w-1")] }))],
    });
    const error = await rejection(h.run());
    expect(error).toBeInstanceOf(TraceWriteError);
    expect((error as Error).message).toContain(SINK_FAILURE);
  });

  it("a Trace_Sink failure on a Theory_Question ends the attempt with a TraceWriteError", async () => {
    const sink = new FailingSink((r) => r.criterionKey === "theory_question");
    const h = setup({
      sink,
      research: [SEARCH, FINAL(draft({ theory_choices: theoryChoices(1) }))],
    });
    const error = await rejection(h.run());
    expect(error).toBeInstanceOf(TraceWriteError);
  });

  it("a Research_Store failure on a tool call ends the loop with that error", async () => {
    const storeError = new Error("TEST ONLY store failure");
    class FailingStore extends MemoryResearchStore {
      override async appendToolCall(
        _runId: string,
        _stageResultId: string | null,
        _entry: ToolCallEntry,
      ): Promise<void> {
        throw storeError;
      }
    }
    const h = setup({ store: new FailingStore() });
    const error = await rejection(h.run());
    expect(error).toBe(storeError);
    expect(h.router.count("research")).toBe(1);
  });

  it("a Research_Store failure on the draft ends the attempt with that error", async () => {
    const storeError = new Error("TEST ONLY draft store failure");
    class FailingDraftStore extends MemoryResearchStore {
      override async saveDraft(): Promise<void> {
        throw storeError;
      }
    }
    const h = setup({ store: new FailingDraftStore() });
    const error = await rejection(h.run());
    expect(error).toBe(storeError);
    expect(h.catalog.rows()).toHaveLength(0);
  });

  it("a Decision_Writer failure ends the attempt with that error", async () => {
    const writeError = new Error("TEST ONLY decision writer failure");
    class FailingWriter extends MemoryDecisionWriter {
      override async write(): Promise<string> {
        throw writeError;
      }
    }
    const h = setup({
      role: "business",
      decisionWriter: new FailingWriter(),
      research: [SEARCH, FINAL(draft({ theory_choices: theoryChoices(1) }))],
      answers: { tc1: "uncertain" },
    });
    const error = await rejection(h.run());
    expect(error).toBe(writeError);
    expect(h.decisions.rows()).toHaveLength(0);
  });
});

// ----------------------------------------------- live-run fixes (Req. 17 to 21)

/** A theory choice with a brief mark; `cites[i]` are the Work_Keys of alternative i. */
function markedChoice(
  n: number,
  field: BriefField | null,
  followsIndex: number | null,
  cites: readonly (readonly string[])[],
): DraftModelOutput["theory_choices"][number] {
  return {
    point: `TEST ONLY point ${n}`,
    brief_field: field,
    alternatives: cites.map((keys, i) => ({
      ...cited(...keys),
      follows_brief: followsIndex === i,
    })),
  };
}

/** Alternative 0 follows the brief with one work; alternative 1 has two other works. */
const DEPARTING: readonly (readonly string[])[] = [["w-1"], ["w-2", "w-3"]];
const OPEN: readonly (readonly string[])[] = [["w-1"], ["w-2"]];

describe("Literature core: brief-settled choices (Requirements 17 and 19)", () => {
  it("Scientist: asks the choice that departs from the brief first, then the others in draft order", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, null, null, OPEN),
              markedChoice(2, "time_frame", 0, DEPARTING),
              markedChoice(3, null, null, OPEN),
            ],
          }),
        ),
      ],
    });
    const q1 = ask(await h.run());
    expect(q1.purpose).toBe("theory_choice:tc2");
    const a1 = h.answerAsk(q1, 0);
    const q2 = ask(await h.run({ answer: a1.answer }));
    expect(q2.purpose).toBe("theory_choice:tc1");
    const a2 = h.answerAsk(q2, 0);
    const report = completed(await h.run({ answer: a2.answer }));
    expect(h.router.count("theory")).toBe(2);
    expect(report.theoryChoices.map((c) => c.resolution.by)).toEqual([
      "creator",
      "creator",
      "committee",
    ]);
  });

  it("Business: asks only key decisions, the departing one first, within the bound", async () => {
    const h = setup({
      role: "business",
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, null, null, OPEN),
              markedChoice(2, "time_frame", 0, DEPARTING),
              markedChoice(3, null, null, OPEN),
            ],
          }),
        ),
      ],
      answers: { tc1: "true", tc2: "true", tc3: "false" },
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    const q1 = ask(await h.run());
    expect(q1.purpose).toBe("theory_choice:tc2");
    const a1 = h.answerAsk(q1, 0);
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("theory")).toBe(1);
    expect(report.theoryChoices.map((c) => c.resolution.by)).toEqual([
      "committee",
      "creator",
      "committee",
    ]);
  });

  it("an unasked brief-settled choice follows the brief in code, with no committee call, even when the model would pick the other option", async () => {
    // The committee script answers option B (index 1) for every call it gets.
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, "time_frame", 0, DEPARTING),
              markedChoice(2, "target_population", 0, [
                ["w-5"],
                ["w-2", "w-6"],
              ]),
            ],
          }),
        ),
      ],
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    const q1 = ask(await h.run());
    expect(q1.purpose).toBe("theory_choice:tc1");
    const a1 = h.answerAsk(q1, 1);
    const first = completed(await h.run({ answer: a1.answer }));

    expect(h.router.count("committee")).toBe(0);
    expect(h.decisions.rows()).toHaveLength(1);
    const row = h.decisions.rows()[0];
    expect(row).toMatchObject({ theoryChoiceId: "tc2", alternativeIndex: 0 });
    expect(row?.details).toMatchObject({
      decided_by: "code",
      rule: "follows_brief",
      brief_field: "target_population",
      stage_result_id: STAGE_RESULT_ID,
    });
    expect(row?.details).not.toHaveProperty("model_id");
    expect(row?.rationale).toContain("interview brief");
    expect(row?.rationale).toContain("w-2, w-6");

    expect(first.theoryChoices[1]?.resolution).toMatchObject({
      by: "committee",
      alternativeIndex: 0,
      followedBrief: true,
      rationale: row?.rationale,
    });
    expect(first.theoryChoices[1]).toMatchObject({
      briefField: "target_population",
      briefAlternativeIndex: 0,
    });
    expect(first.theoryChoices[0]).toMatchObject({
      briefField: "time_frame",
      briefAlternativeIndex: 0,
    });

    // A retry finds the stored decision and builds the same report.
    const retry = completed(await h.run({ answer: a1.answer }));
    expect(h.decisions.rows()).toHaveLength(1);
    expect(retry).toEqual(first);
  });

  it("Business: a brief-settled choice that is not a key decision follows the brief", async () => {
    const h = setup({
      role: "business",
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, null, null, OPEN),
              markedChoice(2, "time_frame", 0, DEPARTING),
            ],
          }),
        ),
      ],
      answers: { tc1: "true", tc2: "false" },
    });
    const q1 = ask(await h.run());
    expect(q1.purpose).toBe("theory_choice:tc1");
    const a1 = h.answerAsk(q1, 0);
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("committee")).toBe(0);
    expect(report.theoryChoices[1]?.resolution).toMatchObject({
      by: "committee",
      alternativeIndex: 0,
      followedBrief: true,
    });
  });
});

// ------------------------------------------- framework revision (Requirement 22)
/** A revised framework with two dimensions, every statement grounded. */
function twoDimensionRevision(over: { definition?: Statement } = {}) {
  return {
    framework: {
      definition: over.definition ?? cited("w-1", "w-2"),
      dimensions: ["TEST ONLY facet one", "TEST ONLY facet two"].map((name) => ({
        name,
        definition: cited("w-1", "w-2"),
        indicators: [{ description: cited("w-1") }],
      })),
    },
    orbiting_constructs: [],
  };
}

describe("Literature core: framework revision (Requirement 22)", () => {
  it("makes no model call when every resolution follows the brief", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, "intended_dimensions", 0, OPEN),
              markedChoice(2, "time_frame", 0, OPEN),
            ],
          }),
        ),
      ],
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 0); // option 0 follows the brief; tc2 follows it in code
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(0);
    expect(report.framework).not.toHaveProperty("revisedAfterTheory");
    expect((await h.store.load(RUN_ID)).frameworkRevision).toBeNull();
    expectTraceMatchesRequests(h);
  });

  it("runs one revision when the Creator changed a brief-settled point, and the report uses the revised framework", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [markedChoice(1, "intended_dimensions", 0, OPEN)],
          }),
        ),
      ],
      revision: [step.tool(twoDimensionRevision())],
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1); // option 1 does not follow the brief
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(1);
    expect(report.framework.revisedAfterTheory).toBe(true);
    expect(report.framework.dimensions.map((d) => [d.id, d.name])).toEqual([
      ["d1", "TEST ONLY facet one"],
      ["d2", "TEST ONLY facet two"],
    ]);
    expect(report.framework.dimensions[1]?.indicators[0]?.id).toBe("d2.i1");
    expect(report.theoryChoices[0]?.resolution.by).toBe("creator");
    // The call saw the resolution as data: who decided, the chosen text, brief changed.
    const seen = h.router.revisionInputs[0] ?? "";
    expect(seen).toContain("theory_resolutions");
    expect(seen).toContain("changed");
    expect(seen).toContain("intended_dimensions");
    // Its Trace_Record names its own prompt stage and version 0.1.0.
    const record = h.memory
      .records()
      .find((r) => r.criterionKey === "framework_revision");
    expect(record?.promptStage).toBe("literature_framework_revision");
    expect(record?.promptVersion).toBe("0.1.0");
    expect(record?.stage).toBe("literature");
    expect((await h.store.load(RUN_ID)).frameworkRevision).not.toBeNull();
    expectTraceMatchesRequests(h);
  });

  it("runs one revision for a choice that has no brief_field, decided by the committee", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(draft({ theory_choices: [markedChoice(1, null, null, OPEN)] })),
      ],
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    // The committee only decides what the Creator was not asked: bound 1 asks tc1.
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 0);
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(1);
    expect(report.framework.revisedAfterTheory).toBe(true);
  });

  it("fails grounding for a revision that cites an unknown Work_Key and never writes the unrevised framework", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [markedChoice(1, "intended_dimensions", 0, OPEN)],
          }),
        ),
      ],
      revision: [
        step.tool(twoDimensionRevision({ definition: cited("w-1", "w-99") })),
      ],
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1);
    const error = await rejection(h.run({ answer: a1.answer }));
    expect(error).toBeInstanceOf(StructuredCallError);
    // The retry path ran (two attempts), and nothing was stored.
    expect(h.router.count("revision")).toBe(2);
    expect((await h.store.load(RUN_ID)).frameworkRevision).toBeNull();
  });

  it("accepts the corrected revision after an unknown Work_Key was rejected (existing retry path)", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [markedChoice(1, "intended_dimensions", 0, OPEN)],
          }),
        ),
      ],
      revision: [
        step.tool(twoDimensionRevision({ definition: cited("w-1", "w-99") })),
        step.tool(twoDimensionRevision()),
      ],
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1);
    const report = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(2);
    expect(JSON.stringify(report)).not.toContain("w-99");
    expect(report.framework.dimensions).toHaveLength(2);
  });

  it("a retry after a stored revision makes no second call and builds the same report", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [markedChoice(1, "intended_dimensions", 0, OPEN)],
          }),
        ),
      ],
      revision: [step.tool(twoDimensionRevision())],
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1);
    const first = completed(await h.run({ answer: a1.answer }));
    const retry = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(1);
    expect(retry).toEqual(first);
  });

  it("a retry after a timeout right after the revision was stored reuses it and makes no second call", async () => {
    /** Stores the revision, then fails as a worker timeout would. */
    class TimeoutAfterRevisionStore extends MemoryResearchStore {
      armed = true;
      override async saveFrameworkRevision(
        ...args: Parameters<MemoryResearchStore["saveFrameworkRevision"]>
      ): Promise<void> {
        await super.saveFrameworkRevision(...args);
        if (this.armed) {
          this.armed = false;
          throw new Error("TEST ONLY timeout after the revision was stored");
        }
      }
    }
    const store = new TimeoutAfterRevisionStore();
    const h = setup({
      store,
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [markedChoice(1, "intended_dimensions", 0, OPEN)],
          }),
        ),
      ],
      revision: [step.tool(twoDimensionRevision())],
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1);
    const failure = await rejection(h.run({ answer: a1.answer }));
    expect(String((failure as Error).message)).toContain("TEST ONLY timeout");
    expect(h.router.count("revision")).toBe(1);
    expect((await store.load(RUN_ID)).frameworkRevision?.framework.dimensions).toHaveLength(2);
    const second = completed(await h.run({ answer: a1.answer }));
    expect(h.router.count("revision")).toBe(1);
    expect(second.framework.revisedAfterTheory).toBe(true);
    expect(second.framework.dimensions).toHaveLength(2);
  });
});

describe("Literature core: committee input and option labels (Requirement 20)", () => {
  it("shows the committee the brief, the Creator's answers and labelled options, and maps the label back", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            theory_choices: [
              markedChoice(1, null, null, OPEN),
              markedChoice(2, null, null, OPEN),
            ],
          }),
        ),
      ],
      committee: [step.tool({ option: "A", rationale: "TEST ONLY rationale" })],
      mutate: (docs) =>
        setPath(docs.procedure, "literature.max_theory_questions", 1),
    });
    const q1 = ask(await h.run());
    const a1 = h.answerAsk(q1, 1);
    completed(await h.run({ answer: a1.answer }));

    expect(h.router.committeeInputs).toHaveLength(1);
    const input = h.router.committeeInputs[0] as string;
    expect(input).toContain("interview_brief");
    expect(input).toContain("TEST ONLY time frame"); // the brief checklist
    expect(input).toContain("creator_answers");
    expect(input).toContain("TEST ONLY point 1"); // the Creator's earlier answer
    expect(input).toContain("chosen_label");
    expect(input).toContain("label");
    expect(input).not.toContain("index"); // no 0-based index is shown
    // Label A maps back to alternative index 0.
    expect(h.decisions.rows()[0]).toMatchObject({
      theoryChoiceId: "tc2",
      alternativeIndex: 0,
    });
  });
});

describe("Literature core: one Work_Key per DOI (Requirement 18)", () => {
  it("merges the Work_Keys of one DOI in the draft and the report", async () => {
    // w-1 and w-4 share a DOI in the fake OpenAlex answer.
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            framework: framework({ indicator: cited("w-1", "w-4") }),
            existing_scales: [scale(1, "w-4")],
          }),
        ),
      ],
    });
    const report = completed(await h.run());
    expect(
      report.framework.dimensions[0]?.indicators[0]?.description.citations,
    ).toEqual(["w-1"]);
    expect(report.existingScales[0]?.workKey).toBe("w-1");
    expect(report.works.map((w) => w.workKey)).not.toContain("w-4");
    const doiCount = new Map<string, number>();
    for (const w of report.works) {
      if (w.doi !== null) doiCount.set(w.doi, (doiCount.get(w.doi) ?? 0) + 1);
    }
    expect([...doiCount.values()].every((n) => n === 1)).toBe(true);
    expect(
      (await h.store.load(RUN_ID)).draft?.existing_scales[0]?.work_key,
    ).toBe("w-1");
  });

  it("a Crossref lookup of a DOI already in the record reuses its Work_Key", async () => {
    const h = setup({ research: [SEARCH, LOOKUP_FAKE2, FINAL(draft())] });
    completed(await h.run());
    const record = await h.store.load(RUN_ID);
    const lookup = [...record.toolCalls.values()].find(
      (c) => c.tool === "crossref_lookup_doi",
    );
    expect(lookup?.workKeys).toEqual(["w-2"]);
    expect(record.works.size).toBe(OPENALEX_RESULTS.length);
    expect(record.works.get("w-2")?.sourceTool).toBe("openalex_search_works");
  });
});

describe("Literature core: clean scale names (Requirement 21)", () => {
  // The Business run: es1 and es3 carried the committee's assessment in the name.
  const ES1_NAME = "Work-Related Rumination Questionnaire";
  const ES1_NOTE =
    "Related but not specific to the weekend-to-workweek transition";
  const ES3_NAME = "Self-report instrument for work prospection";
  const ES3_NOTE = "Described in a doctoral thesis";

  it("keeps the published name in the name fields and the assessment in the note", async () => {
    const h = setup({
      research: [
        SEARCH,
        FINAL(
          draft({
            existing_scales: [
              {
                name: ES1_NAME,
                construct_measured: "Work-related rumination",
                work_key: "w-1",
                note: ES1_NOTE,
              },
              {
                name: ES3_NAME,
                construct_measured: "Work prospection",
                work_key: "w-2",
                note: ES3_NOTE,
              },
            ],
          }),
        ),
      ],
    });
    const report = completed(await h.run());

    expect(report.existingScales.map((e) => e.name)).toEqual([
      ES1_NAME,
      ES3_NAME,
    ]);
    expect(report.existingScales.map((e) => e.constructMeasured)).toEqual([
      "Work-related rumination",
      "Work prospection",
    ]);
    expect(report.existingScales.map((e) => e.note)).toEqual([
      ES1_NOTE,
      ES3_NOTE,
    ]);

    // The catalog rows hold the names and constructs only.
    const rows = h.catalog.rows();
    expect(rows.map((r) => r.name).sort()).toEqual([ES1_NAME, ES3_NAME].sort());
    expect(rows.map((r) => r.construct_name).sort()).toEqual(
      ["Work prospection", "Work-related rumination"].sort(),
    );
    for (const row of rows) {
      expect(JSON.stringify(row)).not.toContain(ES1_NOTE);
      expect(JSON.stringify(row)).not.toContain(ES3_NOTE);
    }
  });

  it("an entry without a note has no note field", async () => {
    const h = setup({
      research: [SEARCH, FINAL(draft({ existing_scales: [scale(1, "w-1")] }))],
    });
    const report = completed(await h.run());
    expect(report.existingScales[0]).not.toHaveProperty("note");
  });
});

describe("Literature prompts changed by the live-run fixes", () => {
  it("carry a new version and the new rules", () => {
    const h = setup();
    const load = (stage: PromptStage) =>
      loadPrompt(stage, { config: h.config });
    for (const stage of [
      "literature",
      "literature_committee_decision",
      "literature_theory_question",
    ] as const) {
      expect(load(stage).version).not.toBe("0.1.0");
    }
    expect(load("literature").body).toContain("brief_field");
    expect(load("literature").body).toContain("follows_brief");
    expect(load("literature").body).toContain("note");
    expect(load("literature_committee_decision").body).toContain("label");
    expect(load("literature_committee_decision").body).toContain(
      "creator_answers",
    );
    expect(load("literature_scale_match").version).toBe("0.1.0");
    expect(load("literature_key_decision").version).toBe("0.1.0");
  });
});
