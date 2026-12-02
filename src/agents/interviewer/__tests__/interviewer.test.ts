/**
 * Unit tests for the Interviewer core (src/agents/interviewer/interviewer.ts).
 *
 * Feature: interviewer-agent.
 * Validates: Requirements 3.10, 3.12, 4.4, 4.5, 5.2, 6.8, 6.13, 6.16, 9.9, 11.3.
 *
 * The model is a Fake_Model (FakeModel subclass that routes a request by what
 * the request asks for, so the concurrent decisions do not depend on call
 * order). The sink is a MemorySink, the Conversation_Source is in memory and
 * every config value is a TEST ONLY value written to a temp directory. No
 * network call is made and no committed `app-config/` file is written.
 */
import fs from "node:fs";

import type {
  Message,
  ModelStreamEvent,
  StreamOptions,
} from "@strands-agents/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { ConfigError, type LoadOptions, type PromptStage } from "@/lib/config";
import { configFilePath, useTempDirs } from "@/lib/config/__tests__/fixtures";

import { TraceWriteError } from "../../decision/decide";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt, renderPrompt } from "../../prompt-registry/registry";
import { StructuredCallError } from "../../structured/structured-call";
import type { TraceRecord } from "../../trace/record";
import { MemorySink, type TraceSink } from "../../trace/sink";
import { FakeModel, step, type FakeStep } from "../../__tests__/fake-model";
import { BRIEF_CHECKLIST_IDS } from "../brief-schema";
import type { InterruptRow } from "../conversation";
import {
  createInterviewer,
  type InterviewerDeps,
  type TurnInput,
  type TurnResult,
} from "../interviewer";
import { ROLE_GUIDANCE_STAGES } from "../prompts";
import type { ChecklistId } from "../purpose";

// ---------------------------------------------------------------- fixtures

const RUN_ID = "00000000-0000-4000-8000-0000000000a1"; // TEST ONLY
const STAGE_RESULT_ID = "00000000-0000-4000-8000-0000000000a2"; // TEST ONLY
const REQUEST_TEXT = "TEST ONLY request text";
const BOUND = 3; // TEST ONLY
const ATTEMPTS = 2; // TEST ONLY
const REVISE_QUESTION = "TEST ONLY revise question";
const SCIENTIST_BODY = "TEST ONLY scientist gate for {construct_name}";
const BUSINESS_MESSAGE =
  "TEST ONLY business redirect {construct_name} to {alternative_construct}";
const BUTTONS = {
  proceed: "TEST ONLY proceed",
  cancel: "TEST ONLY cancel",
  accept: "TEST ONLY accept",
  revise: "TEST ONLY revise",
} as const;
const SCIENTIST_OPTIONS = [BUTTONS.proceed, BUTTONS.cancel] as const;
const BUSINESS_OPTIONS = [BUTTONS.accept, BUTTONS.revise] as const;
const NEARBY = { name: "TEST ONLY nearby", description: "TEST ONLY description" };

const IDS: readonly ChecklistId[] = BRIEF_CHECKLIST_IDS;

interface ConfigSettings {
  bound: number | null;
  reviseQuestion: string | null;
  scientistBody: string | null;
  businessMessage: string | null;
}

const DEFAULT_SETTINGS: ConfigSettings = {
  bound: BOUND,
  reviseQuestion: REVISE_QUESTION,
  scientistBody: SCIENTIST_BODY,
  businessMessage: BUSINESS_MESSAGE,
};

type Doc = Record<string, Record<string, unknown>>;

function rewrite(dir: string, file: "procedure" | "copy" | "model", edit: (doc: Doc) => void): void {
  const path = configFilePath(dir, file);
  const doc = YAML.parse(fs.readFileSync(path, "utf8")) as Doc;
  edit(doc);
  fs.writeFileSync(path, YAML.stringify(doc), "utf8");
}

// ----------------------------------------------------------- routing model

interface Request {
  readonly kind: "decision" | "structured";
  /** Decision key (criterion key) for a decision; null for a structured call. */
  readonly key: string | null;
  readonly system: string;
}

/** Plain text of a system prompt, whatever form the SDK passes it in. */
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

/**
 * Fake_Model that answers a decision request from `decisions` (by the criterion
 * key in the forced tool's input schema) and any other request from the
 * scripted `structured` steps, in order.
 */
class RoutingModel extends FakeModel {
  readonly requests: Request[] = [];

  constructor(
    private readonly decisions: Readonly<Record<string, string>>,
    structured: readonly FakeStep[],
  ) {
    super(structured, { repeatLast: true });
  }

  private decisionKey(options: StreamOptions | undefined): string | null {
    const spec = options?.toolSpecs?.[0];
    const schema = spec?.inputSchema as { properties?: Record<string, unknown> } | undefined;
    const keys = Object.keys(schema?.properties ?? {});
    const only = keys.length === 1 ? keys[0] : undefined;
    return only !== undefined && only in this.decisions ? only : null;
  }

  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const system = systemText(options?.systemPrompt);
    const key = this.decisionKey(options);
    if (key === null) {
      this.requests.push({ kind: "structured", key: null, system });
      yield* super.stream(messages, options);
      return;
    }
    this.requests.push({ kind: "decision", key, system });
    const answer = this.decisions[key] as string;
    yield* new FakeModel([step.tool({ [key]: { answer } })]).stream(messages, options);
  }

  get structuredRequests(): readonly Request[] {
    return this.requests.filter((r) => r.kind === "structured");
  }

  get decisionRequests(): readonly Request[] {
    return this.requests.filter((r) => r.kind === "decision");
  }
}

/** Decision answers: every item `false` and non-clinical unless overridden. */
function decisions(
  known: Partial<Record<ChecklistId, string>> = {},
  clinical = "non_clinical",
): Record<string, string> {
  const out: Record<string, string> = { clinical_classification: clinical };
  for (const id of IDS) out[id] = known[id] ?? "false";
  return out;
}

const ALL_TRUE: Partial<Record<ChecklistId, string>> = Object.fromEntries(
  IDS.map((id) => [id, "true"]),
);

const QUESTION_STEP = step.tool({ question: "TEST ONLY next question", options: null });
const BRIEF_STEP = step.tool({
  constructName: "TEST ONLY construct",
  checklist: Object.fromEntries(IDS.map((id) => [id, `TEST ONLY ${id}`])),
});
const NEARBY_STEP = step.tool(NEARBY);

function row(
  id: string,
  purpose: string | null,
  answer: unknown,
  options: readonly string[] | null = null,
): InterruptRow {
  return {
    id,
    stage: "interviewer",
    question: `TEST ONLY question of ${id}`,
    options,
    answer,
    purpose,
    createdAt: `2000-01-01T00:00:0${id.length}.000Z`,
    answeredAt: answer === null ? null : "2000-01-01T01:00:00.000Z",
  };
}

const qRow = (id: string, item: ChecklistId, answer: string): InterruptRow =>
  row(id, `interview_question:${item}`, answer);

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: { kind: "stage", stage: "interviewer" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
}

// ------------------------------------------------------------------- tests

describe("Interviewer core", () => {
  const temp = useTempDirs();

  beforeEach(() => {
    resetRejectedPairsForTests();
  });

  function configWith(overrides: Partial<ConfigSettings> = {}): LoadOptions {
    const settings = { ...DEFAULT_SETTINGS, ...overrides };
    const dir = temp.copyCommittedConfig(["procedure", "copy", "model"]);
    rewrite(dir, "procedure", (doc) => {
      const interview = doc["interview"] as Record<string, unknown>;
      interview["max_iterations"] = settings.bound;
      interview["completeness_criteria"] = Object.fromEntries(
        IDS.map((id) => [id, `TEST ONLY criterion of ${id}`]),
      );
    });
    rewrite(dir, "copy", (doc) => {
      (doc["interview"] as Record<string, unknown>)["revise_request_question"] =
        settings.reviseQuestion;
      const warning = doc["clinical_warning"] as Record<string, Record<string, unknown>>;
      Object.assign(warning["scientist"] as object, {
        body: settings.scientistBody,
        proceed_button: BUTTONS.proceed,
        cancel_button: BUTTONS.cancel,
      });
      Object.assign(warning["business"] as object, {
        redirect_message: settings.businessMessage,
        accept_button: BUTTONS.accept,
        revise_button: BUTTONS.revise,
      });
    });
    rewrite(dir, "model", (doc) => {
      (doc as Record<string, unknown>)["structured_output_attempts"] = ATTEMPTS;
    });
    return { configDir: dir };
  }

  interface Scenario {
    role?: "scientist" | "business";
    rows?: readonly InterruptRow[];
    answer?: unknown;
    decisions?: Record<string, string>;
    structured?: readonly FakeStep[];
    config?: Partial<ConfigSettings>;
    sink?: TraceSink;
  }

  function setup(s: Scenario = {}) {
    const config = configWith(s.config);
    const model = new RoutingModel(s.decisions ?? decisions(), s.structured ?? [QUESTION_STEP]);
    const memory = new MemorySink();
    const rows = s.rows ?? [];
    let builds = 0;
    let loads = 0;
    const deps: InterviewerDeps = {
      buildModel: () => {
        builds += 1;
        return builtFor(model);
      },
      loadPrompt: (stage: PromptStage, cfg?: LoadOptions) => {
        loads += 1;
        return loadPrompt(stage, cfg === undefined ? {} : { config: cfg });
      },
      sink: s.sink ?? memory,
      conversation: { listInterviewerRows: async () => rows },
      clock: {
        now: () => performance.now(),
        isoNow: () => new Date().toISOString(),
      },
      config,
    };
    const input: TurnInput = {
      runId: RUN_ID,
      creatorRole: s.role ?? "scientist",
      requestText: REQUEST_TEXT,
      stageResultId: STAGE_RESULT_ID,
      ...(s.answer === undefined ? {} : { answer: s.answer }),
    };
    const interviewer = createInterviewer(deps);
    return {
      model,
      memory,
      config,
      run: (): Promise<TurnResult> => interviewer.runTurn(input),
      builds: () => builds,
      loads: () => loads,
    };
  }

  async function failure(promise: Promise<unknown>): Promise<Error> {
    try {
      await promise;
    } catch (error) {
      return error as Error;
    }
    throw new Error("expected the turn to reject");
  }

  function records(memory: MemorySink): readonly TraceRecord[] {
    return memory.records();
  }

  // ---------------------------------------------------------- one question

  it("asks exactly one question per turn and makes decisions before the one structured call", async () => {
    const t = setup();
    const result = await t.run();

    expect(result).toEqual({
      kind: "ask",
      question: "TEST ONLY next question",
      options: null,
      purpose: "interview_question:construct_definition",
    });
    // Classification plus one Known_Decision per item, then one question call.
    expect(t.model.decisionRequests).toHaveLength(1 + IDS.length);
    expect(t.model.structuredRequests).toHaveLength(1);
    const firstStructured = t.model.requests.findIndex((r) => r.kind === "structured");
    expect(firstStructured).toBe(t.model.decisionRequests.length);
    expect(t.builds()).toBe(1);
  });

  // ------------------------------------------------------------ Stop_Rule

  it.each(IDS.map((id, index) => [id, index] as const))(
    "asks about %s when it is Uncertain and every other item is known",
    async (id) => {
      const known = { ...ALL_TRUE, [id]: "uncertain" };
      const t = setup({ decisions: decisions(known) });
      const result = await t.run();
      expect(result).toMatchObject({
        kind: "ask",
        purpose: `interview_question:${id}`,
      });
    },
  );

  it("asks about the first item not known when several are not known", async () => {
    const t = setup({
      decisions: decisions({ construct_definition: "true", target_population: "uncertain" }),
    });
    expect(await t.run()).toMatchObject({
      purpose: "interview_question:target_population",
    });
  });

  it("builds the brief when every item is known", async () => {
    const t = setup({ decisions: decisions(ALL_TRUE), structured: [BRIEF_STEP] });
    const result = await t.run();
    expect(result.kind).toBe("completed");
  });

  // ------------------------------------------------------------- bound

  it("stops with ConfigError and no model call when interview.max_iterations is null", async () => {
    const t = setup({ config: { bound: null } });
    const error = await failure(t.run());
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("interview.max_iterations");
    expect(t.model.requests).toHaveLength(0);
    expect(t.builds()).toBe(0);
    expect(records(t.memory)).toHaveLength(0);
  });

  it("returns a Bound_Failure listing the not-known ids in Checklist order", async () => {
    const t = setup({
      config: { bound: 1 },
      rows: [qRow("row-1", "construct_definition", "TEST ONLY answer")],
      answer: "TEST ONLY answer",
      decisions: decisions({ construct_definition: "true", target_population: "uncertain" }),
    });
    expect(await t.run()).toEqual({
      kind: "bound_failure",
      notKnown: [
        "target_population",
        "intended_dimensions",
        "time_frame",
        "context_of_use",
      ],
    });
    expect(t.model.structuredRequests).toHaveLength(0);
  });

  it("does not count the gate question against the bound", async () => {
    const t = setup({
      config: { bound: 1 },
      rows: [row("row-1", "clinical_gate", BUTTONS.proceed, SCIENTIST_OPTIONS)],
      answer: BUTTONS.proceed,
    });
    expect(await t.run()).toMatchObject({
      kind: "ask",
      purpose: "interview_question:construct_definition",
    });
  });

  // ------------------------------------------------------- Scientist gate

  it.each([["clinical"], ["uncertain"]])(
    "asks the Scientist gate question when the classification is %s",
    async (classification) => {
      const t = setup({ decisions: decisions({}, classification) });
      const result = await t.run();
      expect(result).toEqual({
        kind: "ask",
        question: `TEST ONLY scientist gate for ${REQUEST_TEXT}`,
        options: [...SCIENTIST_OPTIONS],
        purpose: "clinical_gate",
      });
      expect(t.model.structuredRequests).toHaveLength(0);
    },
  );

  it("continues the interview after the Scientist proceeds, without classifying again", async () => {
    const t = setup({
      rows: [row("row-1", "clinical_gate", BUTTONS.proceed, SCIENTIST_OPTIONS)],
      answer: BUTTONS.proceed,
    });
    const result = await t.run();
    expect(result).toMatchObject({ kind: "ask", purpose: "interview_question:construct_definition" });
    expect(t.model.decisionRequests.map((r) => r.key)).toEqual([...IDS]);
  });

  it("asks the revise question without a model call when the Scientist cancels", async () => {
    const t = setup({
      rows: [row("row-1", "clinical_gate", BUTTONS.cancel, SCIENTIST_OPTIONS)],
      answer: BUTTONS.cancel,
    });
    expect(await t.run()).toEqual({
      kind: "ask",
      question: REVISE_QUESTION,
      options: null,
      purpose: "interview_question:construct_definition",
    });
    expect(t.model.requests).toHaveLength(0);
    expect(t.builds()).toBe(0);
  });

  it("stops with ConfigError naming the key when the revise question is null", async () => {
    const t = setup({
      config: { reviseQuestion: null },
      rows: [row("row-1", "clinical_gate", BUTTONS.cancel, SCIENTIST_OPTIONS)],
      answer: BUTTONS.cancel,
    });
    const error = await failure(t.run());
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("interview.revise_request_question");
    expect(t.model.requests).toHaveLength(0);
  });

  it("returns a Bound_Failure for construct_definition when a revise turn meets the bound", async () => {
    const t = setup({
      config: { bound: 1 },
      rows: [
        qRow("row-1", "construct_definition", "TEST ONLY answer"),
        row("row-2", "clinical_gate", BUTTONS.cancel, SCIENTIST_OPTIONS),
      ],
      answer: BUTTONS.cancel,
    });
    expect(await t.run()).toEqual({ kind: "bound_failure", notKnown: ["construct_definition"] });
    expect(t.model.requests).toHaveLength(0);
  });

  it("stops with ConfigError naming the key when the Scientist gate wording is null", async () => {
    const t = setup({
      config: { scientistBody: null },
      decisions: decisions({}, "clinical"),
    });
    const error = await failure(t.run());
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("clinical_warning.scientist.body");
    expect(t.model.structuredRequests).toHaveLength(0);
  });

  // -------------------------------------------------------- Business gate

  it("asks the Business gate question with the Nearby_Construct", async () => {
    const t = setup({
      role: "business",
      decisions: decisions({}, "clinical"),
      structured: [NEARBY_STEP],
    });
    expect(await t.run()).toEqual({
      kind: "ask",
      question: `TEST ONLY business redirect ${REQUEST_TEXT} to ${NEARBY.name}: ${NEARBY.description}`,
      options: [...BUSINESS_OPTIONS],
      purpose: "clinical_gate",
    });
    expect(t.model.structuredRequests).toHaveLength(1);
  });

  it("makes no Nearby_Construct call when the Business wording is null", async () => {
    const t = setup({
      role: "business",
      config: { businessMessage: null },
      decisions: decisions({}, "clinical"),
      structured: [NEARBY_STEP],
    });
    const error = await failure(t.run());
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("clinical_warning.business.redirect_message");
    expect(t.model.structuredRequests).toHaveLength(0);
    expect(records(t.memory).some((r) => r.criterionKey === "nearby_construct")).toBe(false);
  });

  it("continues the interview after the Business Creator accepts", async () => {
    const t = setup({
      role: "business",
      rows: [row("row-1", "clinical_gate", BUTTONS.accept, BUSINESS_OPTIONS)],
      answer: BUTTONS.accept,
    });
    expect(await t.run()).toMatchObject({ kind: "ask", purpose: "interview_question:construct_definition" });
  });

  it("asks the revise question without a model call when the Business Creator revises", async () => {
    const t = setup({
      role: "business",
      rows: [row("row-1", "clinical_gate", BUTTONS.revise, BUSINESS_OPTIONS)],
      answer: BUTTONS.revise,
    });
    expect(await t.run()).toMatchObject({ kind: "ask", question: REVISE_QUESTION, options: null });
    expect(t.model.requests).toHaveLength(0);
  });

  // ------------------------------------------------- history mismatches

  describe("conversation mismatches stop the turn before any model call", () => {
    const cases: readonly [string, Scenario, string][] = [
      [
        "an earlier row without an answer",
        {
          rows: [row("row-1", "interview_question:construct_definition", null), qRow("row-2", "time_frame", "b")],
          answer: "b",
        },
        "row-1",
      ],
      [
        "a resume answer that differs from the latest row",
        { rows: [qRow("row-1", "construct_definition", "a")], answer: "other" },
        "row-1",
      ],
      [
        "a latest row with no resume answer",
        { rows: [qRow("row-1", "construct_definition", "a")] },
        "row-1",
      ],
      [
        "a resume answer with no rows",
        { answer: "a" },
        "no Interrupt_Row",
      ],
      [
        "an option answer outside the stored options",
        { rows: [row("row-1", "clinical_gate", "not an option", SCIENTIST_OPTIONS)], answer: "not an option" },
        "row-1",
      ],
      [
        "a row without a purpose",
        { rows: [row("row-1", null, "a")], answer: "a" },
        "row-1",
      ],
    ];

    it.each(cases)("%s", async (_name, scenario, expected) => {
      const t = setup(scenario);
      const error = await failure(t.run());
      expect(error.message).toContain(expected);
      expect(t.model.requests).toHaveLength(0);
      expect(t.builds()).toBe(0);
      expect(records(t.memory)).toHaveLength(0);
    });
  });

  // -------------------------------------------------------- Role_Guidance

  it.each([
    ["scientist", "business"],
    ["business", "scientist"],
  ] as const)("puts the %s guidance in the question prompt and not the %s guidance", async (role, other) => {
    const t = setup({ role });
    await t.run();
    const config = t.config;
    const body = (r: "scientist" | "business"): string =>
      renderPrompt(loadPrompt(ROLE_GUIDANCE_STAGES[r], { config }), {}).text.trim();
    const question = t.model.structuredRequests[0];
    expect(question).toBeDefined();
    expect(body(role).length).toBeGreaterThan(0);
    expect(question?.system).toContain(body(role));
    expect(question?.system).not.toContain(body(other));
  });

  // ---------------------------------------------------------------- trace

  it("writes one Trace_Record per call with prompt version and criterion key", async () => {
    const t = setup();
    await t.run();
    const written = records(t.memory);
    expect(written).toHaveLength(1 + IDS.length + 1);
    expect(written.map((r) => r.criterionKey).sort()).toEqual(
      ["clinical_classification", ...IDS, "interview_question"].sort(),
    );
    const stageOf = (key: string | null): string =>
      key === "clinical_classification"
        ? "interviewer_clinical"
        : key === "interview_question"
          ? "interviewer"
          : "interviewer_known";
    for (const record of written) {
      expect(record.promptStage).toBe(stageOf(record.criterionKey));
      const template = loadPrompt(record.promptStage as string, { config: t.config });
      expect(record.promptVersion).toBe(template.version);
      expect(record.runId).toBe(RUN_ID);
      expect(record.stageResultId).toBe(STAGE_RESULT_ID);
      expect(record.itemId).toBeNull();
      expect(record.indicator).toBeNull();
    }
  });

  // ---------------------------------------------------------- Attempts_Limit

  it("fails the turn when the question call ends in an Attempts_Limit_Stop", async () => {
    const t = setup({ structured: [step.tool({ question: 1, options: null })] });
    const error = await failure(t.run());
    expect(error).toBeInstanceOf(StructuredCallError);
    const failed = records(t.memory).find((r) => r.criterionKey === "interview_question");
    expect(failed?.errorMessage).toBe(error.message);
  });

  // ---------------------------------------------------------------- brief

  it("fills the brief from the model output and the clinical record", async () => {
    const t = setup({
      rows: [
        row("row-1", "clinical_gate", BUTTONS.proceed, SCIENTIST_OPTIONS),
        qRow("row-2", "construct_definition", "a"),
      ],
      answer: "a",
      decisions: decisions(ALL_TRUE),
      structured: [BRIEF_STEP],
    });
    const result = await t.run();
    expect(result).toEqual({
      kind: "completed",
      brief: {
        requestText: REQUEST_TEXT,
        creatorRole: "scientist",
        constructName: "TEST ONLY construct",
        checklist: Object.fromEntries(IDS.map((id) => [id, `TEST ONLY ${id}`])),
        clinical: { classification: "clinical", gateChoice: "proceed", constructSource: "request" },
        interviewTurns: 3,
      },
    });
  });

  it("records a non-clinical request with no gate choice", async () => {
    const t = setup({ decisions: decisions(ALL_TRUE), structured: [BRIEF_STEP] });
    const result = await t.run();
    expect(result).toMatchObject({
      kind: "completed",
      brief: {
        clinical: { classification: "non_clinical", gateChoice: null, constructSource: "request" },
        interviewTurns: 1,
      },
    });
  });

  it("records the Nearby_Construct as the construct in use after a Business accept", async () => {
    const t = setup({
      role: "business",
      rows: [row("row-1", "clinical_gate", BUTTONS.accept, BUSINESS_OPTIONS)],
      answer: BUTTONS.accept,
      decisions: decisions(ALL_TRUE),
      structured: [BRIEF_STEP],
    });
    const result = await t.run();
    expect(result).toMatchObject({
      kind: "completed",
      brief: {
        creatorRole: "business",
        clinical: { classification: "clinical", gateChoice: "accept", constructSource: "nearby_construct" },
        interviewTurns: 2,
      },
    });
  });

  // ------------------------------------------------------------- sink

  describe("a sink failure ends the turn with TraceWriteError", () => {
    it("when a decision record cannot be written", async () => {
      const sink: TraceSink = {
        write: async () => {
          throw new Error("TEST ONLY sink failure");
        },
      };
      const t = setup({ sink });
      const error = await failure(t.run());
      expect(error).toBeInstanceOf(TraceWriteError);
      expect(t.model.structuredRequests).toHaveLength(0);
    });

    it("when the question record cannot be written", async () => {
      const memory = new MemorySink();
      const sink: TraceSink = {
        write: async (record) => {
          if (record.criterionKey === "interview_question") {
            throw new Error("TEST ONLY sink failure");
          }
          await memory.write(record);
        },
      };
      const t = setup({ sink });
      const error = await failure(t.run());
      expect(error).toBeInstanceOf(TraceWriteError);
      expect(memory.records()).toHaveLength(1 + IDS.length);
    });
  });

  // ----------------------------------------------------- config before calls

  it("loads the templates before any model request", async () => {
    const t = setup();
    await t.run();
    expect(t.loads()).toBeGreaterThan(0);
  });
});
