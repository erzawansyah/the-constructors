/**
 * Property test for the Existing_Scale_Gate through the Literature core.
 *
 * Feature: literature-agent, Property 15: The gate is asked exactly when a scale matches
 * **Validates: Requirements 8.3, 8.5, 8.6, 8.7, 8.14**
 *
 * The core runs with a Fake_Model that answers each Scale_Match_Decision from
 * the generated script (`true`, `false`, `uncertain`), the memory stores and
 * writers, and a temp config dir whose copy values are TEST ONLY. The
 * Research_Record holds a stored draft, so no Research_Loop and no
 * Literature_Tool runs; DOI_Status comes from stored Crossref calls.
 *
 * fast-check names used (fc.assert, fc.asyncProperty, fc.array, fc.record,
 * fc.constantFrom) were checked against the
 * installed fast-check 4.11.0 node_modules/fast-check/lib/fast-check.d.ts:
 * assert (1439/1452), asyncProperty (1319), array (1674), constantFrom (1795),
 * record (3577); Parameters has seed (897), numRuns (915) and
 * verbose (1030).
 *
 * Every config value, label and fixture here is TEST ONLY. Seed: 20260101
 * (TEST ONLY), the seed of the existing property tests.
 */
import fs from "node:fs";
import { randomUUID } from "node:crypto";

import type {
  Message,
  ModelStreamEvent,
  StreamOptions,
} from "@strands-agents/sdk";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import type { LoadOptions, PromptStage } from "@/lib/config";
import { configFilePath, useTempDirs } from "@/lib/config/__tests__/fixtures";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { InterviewBrief } from "../../interviewer/brief-schema";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import { FakeModel, step } from "../../__tests__/fake-model";
import { MemoryCatalogWriter } from "../catalog-writer";
import { MemoryDecisionWriter } from "../decision-writer";
import type { LiteratureInterruptRow } from "../interrupts";
import {
  createLiteratureCore,
  type AttemptResult,
  type LiteratureDeps,
} from "../literature";
import {
  MemoryResearchStore,
  type ToolCallEntry,
} from "../research-store";
import { resetLimitersForTests } from "../tools/rate-limiter";
import type { DraftReport, ToolCallRecord, Work } from "../schemas";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const RUN_ID = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY
const STAGE_RESULT_ID = "00000000-0000-4000-8000-0000000000b2"; // TEST ONLY

// TEST ONLY copy values.
const COPY = {
  existing_scale_question: "TEST ONLY question. Scales:\n{scale_list}\nTEST ONLY end.",
  scale_list_item_template:
    "{scale_name} | {citation} | {doi} | {doi_status} | {license_status}",
  option_use_existing_scale: "TEST ONLY use",
  option_build_new_scale: "TEST ONLY build",
  doi_verified_label: "TEST ONLY verified",
  doi_unverified_label: "TEST ONLY unverified",
  doi_missing_label: "TEST ONLY no doi",
} as const;
const LICENSE_UNKNOWN = "TEST ONLY license unknown";

type Doc = Record<string, Record<string, unknown>>;

function rewrite(
  dir: string,
  file: "procedure" | "copy" | "model" | "runtime",
  edit: (doc: Doc) => void,
): void {
  const path = configFilePath(dir, file);
  const doc = YAML.parse(fs.readFileSync(path, "utf8")) as Doc;
  edit(doc);
  fs.writeFileSync(path, YAML.stringify(doc), "utf8");
}

// ------------------------------------------------------------ model double

function systemText(system: StreamOptions["systemPrompt"]): string {
  if (system === undefined) return "";
  if (typeof system === "string") return system;
  return (system as readonly unknown[])
    .map((block) => {
      const text = (block as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("\n");
}

type Answer = "true" | "false" | "uncertain";

/** Answers a decision request from `answers`, keyed by the criterion key. */
class ScriptedDecisionModel extends FakeModel {
  readonly asked: string[] = [];
  /** Requests that are not a scripted decision (must stay empty). */
  readonly other: string[] = [];

  constructor(private readonly answers: Readonly<Record<string, Answer>>) {
    super([], {});
  }

  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const spec = options?.toolSpecs?.[0];
    const schema = spec?.inputSchema as
      | { properties?: Record<string, unknown> }
      | undefined;
    const keys = Object.keys(schema?.properties ?? {});
    const key = keys.length === 1 ? keys[0] : undefined;
    if (key === undefined || !(key in this.answers)) {
      this.other.push(systemText(options?.systemPrompt).slice(0, 80));
      throw new Error("ScriptedDecisionModel: a request that is not a scripted decision");
    }
    this.asked.push(key);
    const answer = this.answers[key] as Answer;
    yield* new FakeModel([step.tool({ [key]: { answer } })]).stream(messages, options);
  }
}

// --------------------------------------------------------------- arbitraries

type DoiVariant = "none" | "verified" | "unverified";

interface EntrySpec {
  readonly answer: Answer;
  readonly doi: DoiVariant;
  readonly nameTail: string;
  readonly titleTail: string;
}

/** Tool text with brace tokens that must never be filled (Requirement 8.6). */
const braceText = fc.constantFrom(
  "",
  "{scale_list}",
  "{doi}",
  "{scale_name} {citation}",
  "{{scale_list}}",
  "{",
  "}",
  "{unknown_token}",
  "$&",
  "{license_status}{doi_status}",
);

const entrySpec: fc.Arbitrary<EntrySpec> = fc.record({
  answer: fc.constantFrom<Answer>("true", "false", "uncertain"),
  doi: fc.constantFrom<DoiVariant>("none", "verified", "unverified"),
  nameTail: braceText,
  titleTail: braceText,
});

/** 0 to 4 entries, so every combination of answers up to length 4 occurs. */
const entrySpecs = fc.array(entrySpec, { minLength: 0, maxLength: 4 });

// ------------------------------------------------------------------- fixtures

const BRIEF: InterviewBrief = {
  requestText: "TEST ONLY request",
  creatorRole: "scientist",
  constructName: "TEST ONLY construct",
  checklist: {
    construct_definition: "TEST ONLY a",
    target_population: "TEST ONLY b",
    intended_dimensions: "TEST ONLY c",
    time_frame: "TEST ONLY d",
    context_of_use: "TEST ONLY e",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 1,
};

const STARTED_AT = "2030-01-01T00:00:00.000Z"; // TEST ONLY

function toolCall(n: number, over: Partial<ToolCallRecord>): ToolCallRecord {
  return {
    id: `t-${n}`,
    tool: "openalex_search_works",
    initiatedBy: "model",
    arguments: { query: "fake query" },
    startedAt: STARTED_AT,
    durationMs: 1,
    outcome: "ok",
    httpStatus: 200,
    errorCode: null,
    workKeys: [],
    droppedResults: 0,
    ...over,
  };
}

function baseWork(key: number, over: Partial<Work>): Work {
  return {
    workKey: `w-${key}`,
    toolCallId: "t-1",
    sourceTool: "openalex_search_works",
    sourceId: `fake-source-${key}`,
    title: `Fake title ${key}`,
    authors: [`Fakeauthor${key}`],
    year: 2000 + key,
    doi: null,
    rawDoi: null,
    containerTitle: `Fake Journal ${key}`,
    abstract: null,
    ...over,
  };
}

function statement(...citations: string[]) {
  return {
    text: "TEST ONLY statement",
    citations,
    model_knowledge: false,
    empty_search_basis: [],
  };
}

interface Built {
  readonly draft: DraftReport;
  readonly toolCalls: readonly ToolCallEntry[];
  /** Expected scale-list line per entry, independent of gate.ts. */
  readonly lines: readonly string[];
  /** DOI shown per entry (null = missing label). */
  readonly dois: readonly (string | null)[];
}

/** Builds the stored draft and tool calls for the specs. Entry i has id `es<i+1>`, Work `w-<i+2>`. */
function buildFixture(specs: readonly EntrySpec[]): Built {
  const works: Work[] = [baseWork(1, {})];
  const extra: ToolCallEntry[] = [];
  const lines: string[] = [];
  const dois: (string | null)[] = [];
  let seq = 2;
  specs.forEach((spec, i) => {
    const key = i + 2;
    const doi = spec.doi === "none" ? null : `10.0000/fake.${key}`;
    const work = baseWork(key, {
      title: `Fake title ${key}${spec.titleTail}`,
      doi,
      rawDoi: doi,
    });
    works.push(work);
    dois.push(doi);
    if (doi !== null) {
      const callNumber = i + 2;
      if (spec.doi === "verified") {
        const crossrefWork = baseWork(100 + i, {
          toolCallId: `t-${callNumber}`,
          sourceTool: "crossref_lookup_doi",
          doi,
          rawDoi: doi,
        });
        extra.push({
          kind: "tool_call",
          seq: seq++,
          call: toolCall(callNumber, {
            tool: "crossref_lookup_doi",
            initiatedBy: "code",
            arguments: { doi },
            workKeys: [crossrefWork.workKey],
          }),
          works: [crossrefWork],
        });
      } else {
        extra.push({
          kind: "tool_call",
          seq: seq++,
          call: toolCall(callNumber, {
            tool: "crossref_lookup_doi",
            initiatedBy: "code",
            arguments: { doi },
            outcome: "not_found",
            httpStatus: 404,
          }),
          works: [],
        });
      }
    }
    const label =
      doi === null
        ? COPY.doi_missing_label
        : doi;
    const status =
      spec.doi === "verified" ? COPY.doi_verified_label : COPY.doi_unverified_label;
    lines.push(
      `Fake Scale ${key}${spec.nameTail} | Fakeauthor${key}. (${2000 + key}). Fake title ${key}${spec.titleTail}. Fake Journal ${key} | ${label} | ${status} | ${LICENSE_UNKNOWN}`,
    );
  });
  const baseCall: ToolCallEntry = {
    kind: "tool_call",
    seq: 1,
    call: toolCall(1, { workKeys: works.map((w) => w.workKey) }),
    works,
  };
  const draft: DraftReport = {
    framework: {
      definition: statement("w-1"),
      dimensions: [
        {
          id: "d1",
          name: "Fake dimension",
          definition: statement("w-1"),
          indicators: [{ id: "d1.i1", description: statement("w-1") }],
        },
      ],
    },
    existing_scales: specs.map((spec, i) => ({
      id: `es${i + 1}`,
      name: `Fake Scale ${i + 2}${spec.nameTail}`,
      construct_measured: "Fake construct",
      work_key: `w-${i + 2}`,
    })),
    orbiting_constructs: [],
    theory_choices: [],
  };
  return { draft, toolCalls: [baseCall, ...extra], lines, dois };
}

// -------------------------------------------------------------------- harness

const temp = useTempDirs();

function makeConfig(): LoadOptions {
  const dir = temp.copyCommittedConfig(["procedure", "copy", "model", "runtime"]);
  rewrite(dir, "procedure", (doc) => {
    const lit = doc["literature"] as Record<string, unknown>;
    lit["max_iterations"] = 3; // TEST ONLY
    lit["min_citations_per_decision"] = 1; // TEST ONLY
    lit["max_theory_questions"] = 2; // TEST ONLY
    lit["criteria"] = {
      measures_construct: "TEST ONLY measures question",
      business_key_decision: "TEST ONLY key decision question",
    };
  });
  rewrite(dir, "copy", (doc) => {
    const lit = doc["literature"] as Record<string, unknown> & {
      license_status: Record<string, unknown>;
    };
    Object.assign(lit, COPY);
    lit.license_status["unknown"] = LICENSE_UNKNOWN;
  });
  rewrite(dir, "runtime", (doc) => {
    doc["literature_tools"] = {
      openalex: { timeout_seconds: 1, min_interval_seconds: 1 }, // TEST ONLY
      crossref: { timeout_seconds: 1, min_interval_seconds: 1 }, // TEST ONLY
      semantic_scholar: { timeout_seconds: 1, min_interval_seconds: 1 }, // TEST ONLY
      max_results_per_search: 1, // TEST ONLY
    };
  });
  return { configDir: dir };
}

interface Harness {
  readonly model: ScriptedDecisionModel;
  readonly catalog: MemoryCatalogWriter;
  readonly sink: MemorySink;
  readonly store: MemoryResearchStore;
  readonly run: (answer?: unknown) => Promise<AttemptResult>;
}

function harness(
  built: Built,
  answers: Readonly<Record<string, Answer>>,
  rows: readonly LiteratureInterruptRow[] = [],
  previous?: Harness,
): Promise<Harness> {
  return (async () => {
    const config = makeConfig();
    // A resumed attempt reuses the Research_Record of the first attempt.
    const store = previous?.store ?? new MemoryResearchStore();
    if (previous === undefined) {
      for (const call of built.toolCalls) {
        await store.appendToolCall(RUN_ID, STAGE_RESULT_ID, call);
      }
      await store.saveDraft(RUN_ID, STAGE_RESULT_ID, built.draft, 1000);
    }
    const model = new ScriptedDecisionModel(answers);
    const catalog = previous?.catalog ?? new MemoryCatalogWriter();
    const sink = new MemorySink();
    const modelBuilt: BuiltModel = {
      model,
      target: { kind: "stage", stage: "literature" },
      vendor: "test-only-vendor" as BuiltModel["vendor"], // TEST ONLY
      modelId: "test-only-fake-model",
      settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
    };
    const deps: LiteratureDeps = {
      buildModel: () => modelBuilt,
      loadPrompt: (stage: PromptStage, cfg?: LoadOptions) =>
        loadPrompt(stage, cfg === undefined ? {} : { config: cfg }),
      buildTools: () => {
        throw new Error("No Literature_Tool may be built: the draft is stored.");
      },
      sink,
      interrupts: { listLiteratureRows: async () => rows },
      research: store,
      catalog,
      decisions: new MemoryDecisionWriter(),
      clock: {
        now: () => performance.now(),
        isoNow: () => new Date().toISOString(),
      },
      config,
    };
    const core = createLiteratureCore(deps);
    return {
      model,
      catalog,
      sink,
      store,
      run: (answer?: unknown) =>
        core.runAttempt({
          runId: RUN_ID,
          creatorRole: "scientist",
          brief: BRIEF,
          stageResultId: STAGE_RESULT_ID,
          ...(answer === undefined ? {} : { answer }),
        }),
    };
  })();
}

function answersOf(specs: readonly EntrySpec[]): Record<string, Answer> {
  return Object.fromEntries(specs.map((s, i) => [`es${i + 1}`, s.answer]));
}

/** Gate text expected from the owner's question with only {scale_list} filled. */
function expectedGateText(lines: readonly string[]): string {
  return COPY.existing_scale_question.replace("{scale_list}", () => lines.join("\n"));
}

describe("Existing_Scale_Gate through the Literature core", () => {
  beforeEach(() => {
    resetRejectedPairsForTests();
    resetLimitersForTests();
  });

  // Feature: literature-agent, Property 15: The gate is asked exactly when a scale matches
  it("asks the gate exactly when an answer is true, with the owner's text, two options and one line per true entry", async () => {
    await fc.assert(
      fc.asyncProperty(entrySpecs, async (specs) => {
        const built = buildFixture(specs);
        const h = await harness(built, answersOf(specs));
        const result = await h.run();
        const trueIndexes = specs
          .map((s, i) => (s.answer === "true" ? i : -1))
          .filter((i) => i >= 0);

        // One Scale_Match_Decision per entry, no other model request.
        expect([...h.model.asked].sort()).toEqual(
          specs.map((_, i) => `es${i + 1}`).sort(),
        );
        expect(h.model.other).toEqual([]);

        if (trueIndexes.length === 0) {
          expect(result.kind).toBe("completed");
          if (result.kind === "completed") {
            expect(result.report.existingScaleGate).toEqual({
              asked: false,
              choice: null,
              interruptId: null,
            });
            expect(result.report.existingScales.map((e) => e.match)).toEqual(
              specs.map((s) => s.answer),
            );
          }
          return;
        }
        expect(result.kind).toBe("ask");
        if (result.kind !== "ask") return;
        expect(result.purpose).toBe("existing_scale_gate");
        expect(result.options).toEqual([
          COPY.option_use_existing_scale,
          COPY.option_build_new_scale,
        ]);
        expect(result.question).toBe(
          expectedGateText(trueIndexes.map((i) => built.lines[i])),
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: literature-agent, Property 15: The gate is asked exactly when a scale matches
  it("does not ask a second gate after the Creator answered it, and ends early on the first option", async () => {
    await fc.assert(
      fc.asyncProperty(
        entrySpecs.filter((s) => s.some((e) => e.answer === "true")),
        fc.constantFrom<"use" | "build">("use", "build"),
        async (specs, choice) => {
          const built = buildFixture(specs);
          const first = await harness(built, answersOf(specs));
          const asked = await first.run();
          expect(asked.kind).toBe("ask");
          if (asked.kind !== "ask") return;
          const answerText =
            choice === "use"
              ? COPY.option_use_existing_scale
              : COPY.option_build_new_scale;
          const row: LiteratureInterruptRow = {
            id: randomUUID(),
            stage: "literature",
            question: asked.question,
            options: asked.options,
            answer: answerText,
            purpose: asked.purpose,
            createdAt: STARTED_AT,
            answeredAt: STARTED_AT,
          };
          // Resume: same stores state is rebuilt, rows now hold the answered gate.
          const resumed = await harness(built, answersOf(specs), [row], first);
          const result = await resumed.run(answerText);
          const trueCount = specs.filter((s) => s.answer === "true").length;
          if (choice === "use") {
            expect(result.kind).toBe("end_early");
            if (result.kind === "end_early") {
              expect(result.basis.matching_scales).toHaveLength(trueCount);
            }
          } else {
            expect(result.kind).toBe("completed");
            if (result.kind === "completed") {
              expect(result.report.existingScaleGate).toEqual({
                asked: true,
                choice: "build_new",
                interruptId: row.id,
              });
            }
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
