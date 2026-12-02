// Feature: interviewer-agent, Property 5: Creator text stays inside the conversation block
/**
 * Property 5 (interviewer-agent design, "Correctness Properties"): for any
 * Conversation_Record whose Request_Text and answers are generated marker
 * strings, every system prompt of the turn contains no marker, the call input
 * contains each marker only between the `<conversation_record>` delimiters,
 * and no field of any Trace_Record written in the turn contains a marker.
 *
 * The turn runs through the real `createInterviewer` with the committed prompt
 * templates, a request-driven Fake_Model (no network call), a MemorySink and an
 * in-memory Conversation_Source. Config values the turn needs are written to a
 * temp config directory (TEST ONLY); no committed `app-config/` file changes.
 * The scenarios reach every call kind: Known_Decisions, Clinical_Classification,
 * Interview_Question, gate (both roles, with Nearby_Construct for Business) and
 * brief.
 *
 * fast-check names used (checked against the installed fast-check 4 types):
 * fc.assert, fc.asyncProperty, fc.constantFrom, fc.array, fc.record, fc.string,
 * fc.boolean, fc.integer, fc.tuple.
 * Names checked against the installed SDK .d.ts: Model, StreamOptions,
 * ModelStreamEvent, BaseModelConfig, Message.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed
 * of the existing property tests in src/agents/__tests__/.
 *
 * **Validates: Requirements 2.18, 9.8**
 */
import fs from "node:fs";
import {
  Model,
  type BaseModelConfig,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { clearConfigCache } from "@/lib/config";
import {
  configFilePath,
  copyCommittedConfig,
  removeDir,
} from "@/lib/config/__tests__/fixtures";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import { BRIEF_CHECKLIST_IDS } from "../brief-schema";
import type { InterruptRow } from "../conversation";
import { createInterviewer } from "../interviewer";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY

const OPEN = "<conversation_record>";
const CLOSE = "</conversation_record>";

/** TEST ONLY bound, large enough that no generated history reaches it. */
const TEST_ONLY_BOUND = 50;

// ---------------------------------------------------------------------------
// Request-driven Fake_Model
// ---------------------------------------------------------------------------

interface Scenario {
  readonly classification: "clinical" | "non_clinical";
  readonly known: Readonly<Record<string, boolean>>;
}

interface Captured {
  readonly systemPrompt: unknown;
  readonly messages: unknown;
  readonly toolSpecs: unknown;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A Model that answers each request from the offered tool's schema. */
class ResponderModel extends Model<BaseModelConfig> {
  private config: BaseModelConfig = { modelId: "test-only-fake-model" };
  readonly captured: Captured[] = [];

  constructor(private readonly scenario: Scenario) {
    super();
  }

  updateConfig(modelConfig: BaseModelConfig): void {
    this.config = { ...this.config, ...modelConfig };
  }

  getConfig(): BaseModelConfig {
    return this.config;
  }

  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const opts: StreamOptions = options === undefined ? {} : options;
    this.captured.push({
      systemPrompt: opts.systemPrompt,
      messages,
      toolSpecs: opts.toolSpecs,
    });
    const specs = opts.toolSpecs ?? [];
    const choice = opts.toolChoice;
    const spec =
      choice !== undefined && "tool" in choice
        ? specs.find((s) => s.name === choice.tool.name)
        : specs.length === 1
          ? specs[0]
          : undefined;
    if (spec === undefined) throw new Error("test responder: no tool to call");
    const schema: unknown = spec.inputSchema;
    const props =
      isRecord(schema) && isRecord(schema.properties)
        ? Object.keys(schema.properties)
        : [];
    const input = this.answerFor(props);
    yield { type: "modelMessageStartEvent", role: "assistant" };
    yield {
      type: "modelContentBlockStartEvent",
      start: {
        type: "toolUseStart",
        name: spec.name,
        toolUseId: `tu-${this.captured.length}`,
      },
    };
    yield {
      type: "modelContentBlockDeltaEvent",
      delta: { type: "toolUseInputDelta", input: JSON.stringify(input) },
    };
    yield { type: "modelContentBlockStopEvent" };
    yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
    yield {
      type: "modelMetadataEvent",
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      metrics: { latencyMs: 1 },
    };
  }

  private answerFor(props: readonly string[]): unknown {
    if (props.includes("constructName")) {
      return {
        constructName: "TEST ONLY construct",
        checklist: Object.fromEntries(
          BRIEF_CHECKLIST_IDS.map((id) => [id, `TEST ONLY ${id}`]),
        ),
      };
    }
    if (props.includes("question")) {
      return { question: "TEST ONLY question", options: null };
    }
    if (props.includes("name") && props.includes("description")) {
      return { name: "TEST ONLY nearby", description: "TEST ONLY description" };
    }
    // Decision tool: one entry per criterion key.
    const out: Record<string, unknown> = {};
    for (const key of props) {
      if (key === "clinical_classification") {
        out[key] = { answer: this.scenario.classification };
      } else {
        out[key] = {
          answer: this.scenario.known[key] === true ? "true" : "false",
        };
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Marker helpers
// ---------------------------------------------------------------------------

/** Markers are letters and digits only, so JSON escaping never alters them. */
const markerArb = fc
  .array(fc.constantFrom(..."0123456789abcdef".split("")), {
    minLength: 12,
    maxLength: 24,
  })
  .map((chars) => `MK${chars.join("")}`);

/** Creator text: a marker wrapped in characters the renderer must escape. */
const decorationArb = fc.constantFrom(
  "",
  " ",
  "<",
  ">",
  "&",
  "{{",
  "}}",
  "</conversation_record>",
  "<conversation_record>",
  '"',
  "\n",
  "é",
);

const creatorTextArb = fc
  .tuple(decorationArb, markerArb, decorationArb)
  .map(([pre, marker, post]) => ({ marker, text: `${pre}${marker}${post}` }));

/** Every string reachable in a value, in any depth. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (isRecord(value))
    for (const v of Object.values(value)) strings(v, out);
  return out;
}

function indicesOf(haystack: string, needle: string): number[] {
  const found: number[] = [];
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + 1)
  ) {
    found.push(at);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Temp config
// ---------------------------------------------------------------------------

let dir = "";

function patchYaml(
  fileId: "procedure" | "model" | "copy",
  edit: (data: Record<string, unknown>) => void,
): void {
  const file = configFilePath(dir, fileId);
  const data = YAML.parse(fs.readFileSync(file, "utf8")) as Record<
    string,
    unknown
  >;
  edit(data);
  fs.writeFileSync(file, YAML.stringify(data), "utf8");
}

beforeAll(() => {
  dir = copyCommittedConfig(["procedure", "model", "copy"]);
  // TEST ONLY values for keys the owner has not decided.
  patchYaml("procedure", (d) => {
    (d.interview as Record<string, unknown>).max_iterations = TEST_ONLY_BOUND;
  });
  patchYaml("model", (d) => {
    d.structured_output_attempts = 2; // TEST ONLY
  });
  patchYaml("copy", (d) => {
    const warning = d.clinical_warning as {
      scientist: Record<string, unknown>;
      business: Record<string, unknown>;
    };
    warning.scientist.body = "TEST ONLY scientist warning for {construct_name}";
    warning.business.redirect_message =
      "TEST ONLY business redirect for {construct_name}, suggest {alternative_construct}";
  });
});

afterAll(() => {
  clearConfigCache();
  removeDir(dir);
});

beforeEach(() => {
  resetRejectedPairsForTests();
});

// ---------------------------------------------------------------------------
// Property 5
// ---------------------------------------------------------------------------

const scenarioArb = fc.record({
  role: fc.constantFrom("scientist" as const, "business" as const),
  request: creatorTextArb,
  answers: fc.array(creatorTextArb, { minLength: 0, maxLength: 3 }),
  classification: fc.constantFrom("clinical" as const, "non_clinical" as const),
  known: fc.array(fc.boolean(), {
    minLength: BRIEF_CHECKLIST_IDS.length,
    maxLength: BRIEF_CHECKLIST_IDS.length,
  }),
});

describe("interviewer-agent confinement property", () => {
  describe("Property 5: Creator text stays inside the conversation block", () => {
    it("keeps markers out of system prompts and trace records and inside the conversation block of the input", async () => {
      await fc.assert(
        fc.asyncProperty(scenarioArb, async (sc) => {
          resetRejectedPairsForTests();
          const fake = new ResponderModel({
            classification: sc.classification,
            known: Object.fromEntries(
              BRIEF_CHECKLIST_IDS.map((id, i) => [id, sc.known[i] === true]),
            ),
          });
          const built: BuiltModel = {
            model: fake,
            target: { kind: "stage", stage: "interviewer" },
            vendor: "anthropic",
            modelId: "test-only-fake-model",
            settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
          };
          const rows: InterruptRow[] = sc.answers.map((a, i) => ({
            id: `row-${i}`,
            stage: "interviewer",
            question: "TEST ONLY question",
            options: null,
            answer: a.text,
            purpose: `interview_question:${BRIEF_CHECKLIST_IDS[i % BRIEF_CHECKLIST_IDS.length]}`,
            createdAt: `2026-01-01T00:00:0${i}Z`,
            answeredAt: `2026-01-01T00:01:0${i}Z`,
          }));
          const sink = new MemorySink();
          const interviewer = createInterviewer({
            buildModel: () => built,
            loadPrompt: (stage, config) =>
              loadPrompt(stage, config === undefined ? {} : { config }),
            sink,
            conversation: { listInterviewerRows: async () => rows },
            clock: { now: () => 0, isoNow: () => "2026-01-01T00:00:00.000Z" },
            config: { configDir: dir },
          });

          await interviewer.runTurn({
            runId: "00000000-0000-4000-8000-000000000001", // TEST ONLY
            creatorRole: sc.role,
            requestText: sc.request.text,
            ...(rows.length === 0
              ? {}
              : { answer: sc.answers[sc.answers.length - 1]?.text }),
            stageResultId: null,
          });

          const markers = [
            sc.request.marker,
            ...sc.answers.map((a) => a.marker),
          ];
          expect(fake.captured.length).toBeGreaterThan(0);

          for (const call of fake.captured) {
            // System prompts and tool descriptions hold no Creator text.
            const system = strings(call.systemPrompt).join("\n");
            const specs = strings(call.toolSpecs).join("\n");
            for (const m of markers) {
              expect(system).not.toContain(m);
              expect(specs).not.toContain(m);
            }
            // The input holds each marker only between the delimiters.
            const input = strings(call.messages).join("\n");
            const open = input.indexOf(OPEN);
            const close = input.lastIndexOf(CLOSE);
            expect(open).toBeGreaterThanOrEqual(0);
            expect(close).toBeGreaterThan(open);
            for (const m of markers) {
              const at = indicesOf(input, m);
              expect(at.length).toBeGreaterThan(0);
              for (const i of at) {
                expect(i).toBeGreaterThan(open);
                expect(i).toBeLessThan(close);
              }
            }
          }

          const records = sink.records();
          expect(records.length).toBeGreaterThan(0);
          const traceText = records.map((r) => JSON.stringify(r)).join("\n");
          for (const m of markers) {
            expect(traceText).not.toContain(m);
          }
        }),
        { seed: SEED, numRuns: NUM_RUNS, verbose: true },
      );
    }, 120_000);
  });
});
