// Feature: agent-foundation
/**
 * Property tests for the Structured_Call_Helper (design "Correctness
 * Properties"). Property 21 (task 8.4) is appended to this file as a further
 * `describe` block inside the outer `describe`; shared constants and helpers
 * live in the section below the imports.
 *
 * Property 20 writes a small pool of temp config directories once (positive
 * attempt values, and the three Null_Value forms of the key) and removes them
 * after the suite. No test reads or writes the committed `app-config/` files.
 * The model is a Fake_Model wrapped in a hand-built BuiltModel, so no provider
 * is constructed and no network call is made. The invoke options are observed
 * through a call-through spy on `Agent.prototype.invoke`.
 *
 * fast-check names used (`fc.constantFrom`, `fc.integer`, `fc.assert`,
 * `fc.property`, `fc.asyncProperty`) were checked against the installed
 * fast-check types.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY) so
 * failures reproduce.
 */
import { Agent } from "@strands-agents/sdk";
import fc from "fast-check";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

import { ConfigError, clearConfigCache } from "@/lib/config";
import {
  makeTempDir,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";
import {
  STAGE_KEYS,
  type BuiltModel,
  type ModelTarget,
} from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
  interpretAgentResult,
  runStructuredCall,
} from "../structured/structured-call";
import { FakeModel, step } from "./fake-model";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;

// ---------------------------------------------------------------------------
// Shared helpers (used by Property 20 and available to Property 21)
// ---------------------------------------------------------------------------

const STAGE_FIELDS = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;

type NullForm = "null" | "empty" | "absent";
const NULL_FORMS: readonly NullForm[] = ["null", "empty", "absent"];

/** TEST ONLY positive attempt values written into the pool. */
const ATTEMPT_VALUES: readonly number[] = [1, 2, 3, 5, 8, 13, 21];

/** A complete model config; `attempts` is a value, or a Null_Value form. */
function modelConfig(attempts: number | NullForm): Record<string, unknown> {
  const stage = (): Record<string, unknown> => ({
    vendor: "TEST ONLY vendor",
    model: "TEST ONLY model",
    temperature: 0.5, // TEST ONLY
    max_tokens: 100, // TEST ONLY
    timeout_seconds: 10, // TEST ONLY
  });
  const judge = (id: string, vendor: string): Record<string, unknown> => ({
    ...stage(),
    id,
    vendor,
  });
  const config: Record<string, unknown> = {
    stages: {
      interviewer: stage(),
      literature: stage(),
      item_writer: stage(),
      language_reviewer: stage(),
      content_panel: {
        judges: [
          judge("TEST ONLY judge 1", "TEST ONLY vendor a"),
          judge("TEST ONLY judge 2", "TEST ONLY vendor b"),
        ],
      },
      persona_simulator: stage(),
      reporter: stage(),
    },
    embedding: { provider: null, model: null, dimensions: null },
    prompt_versions: {
      interviewer: "0.1.0",
      interviewer_guidance_scientist: "0.1.0",
      interviewer_guidance_business: "0.1.0",
      interviewer_known: "0.1.0",
      interviewer_clinical: "0.1.0",
      interviewer_clinical_question: "0.1.0",
      interviewer_nearby: "0.1.0",
      interviewer_brief: "0.1.0",
      literature: "0.1.0",
      literature_tool_openalex_search: "0.1.0",
      literature_tool_crossref_lookup: "0.1.0",
      literature_tool_semantic_scholar_search: "0.1.0",
      literature_tool_semantic_scholar_paper: "0.1.0",
      literature_scale_match: "0.1.0",
      literature_key_decision: "0.1.0",
      literature_theory_question: "0.1.0",
      literature_guidance_scientist: "0.1.0",
      literature_guidance_business: "0.1.0",
      literature_committee_decision: "0.1.0",
      literature_framework_revision: "0.1.0",
      item_writer: "0.1.0",
      language_reviewer: "0.1.0",
      item_writer_examples: "0.1.0",
      item_writer_revision: "0.1.0",
      language_trigger: "0.1.0",
      language_flag_double_barreled: "0.1.0",
      language_flag_negation: "0.1.0",
      language_flag_ambiguous_reference: "0.1.0",
      language_flag_jargon: "0.1.0",
      language_flag_identity_bias: "0.1.0",
      language_flag_format_mismatch: "0.1.0",
      language_flag_direction: "0.1.0",
      language_flag_absolute_term: "0.1.0",
      language_flag_endorsement_extreme: "0.1.0",
      language_flag_colloquial_or_dated: "0.1.0",
      language_flag_wordy: "0.1.0",
      language_flag_reading_load: "0.1.0",
      language_flag_time_frame: "0.1.0",
      language_flag_negative_affect_term: "0.1.0",
      language_flag_evaluative_loading: "0.1.0",
      language_flag_affect_without_object: "0.1.0",
      language_flag_hypothetical: "0.1.0",
      language_flag_indicator_fit: "0.1.0",
      language_flag_surface_redundancy: "0.1.0",
      language_flag_direction_mixed: "0.1.0",
      content_panel_relevance: "0.1.0",
      content_panel_distinctiveness: "0.1.0",
      persona_simulator: "0.1.0",
      reporter: "0.1.0",
    },
  };
  if (typeof attempts === "number") {
    config.structured_output_attempts = attempts;
  } else if (attempts === "null") {
    config.structured_output_attempts = null;
  } else if (attempts === "empty") {
    config.structured_output_attempts = "";
  }
  // "absent": key omitted
  return config;
}

const ANSWER_SCHEMA = z.object({ answer: z.string() });

/** A BuiltModel backed by a Fake_Model that answers once with valid output. */
function builtWithFake(): { built: BuiltModel; fake: FakeModel } {
  const fake = new FakeModel([step.tool({ answer: "test only answer" })]);
  const built: BuiltModel = {
    model: fake,
    target: { kind: "stage", stage: "interviewer" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  return { built, fake };
}

describe("agent-foundation structured call properties", () => {
  // -------------------------------------------------------------------------
  // Property 20 (task 8.3)
  // -------------------------------------------------------------------------
  describe("Property 20: The attempt bound is passed unchanged or stops the call", () => {
    // Feature: agent-foundation, Property 20: The attempt bound is passed unchanged or stops the call
    // Validates: Requirements 17.3, 17.4, 17.6
    const valueDirs = new Map<number, string>();
    const nullDirs = new Map<NullForm, string>();

    beforeAll(() => {
      for (const value of ATTEMPT_VALUES) {
        const dir = makeTempDir();
        writeConfigFile(dir, "model", modelConfig(value));
        valueDirs.set(value, dir);
      }
      for (const form of NULL_FORMS) {
        const dir = makeTempDir();
        writeConfigFile(dir, "model", modelConfig(form));
        nullDirs.set(form, dir);
      }
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    afterAll(() => {
      clearConfigCache();
      for (const dir of [...valueDirs.values(), ...nullDirs.values()]) {
        removeDir(dir);
      }
    });

    it("passes exactly the configured positive integer as limits.structuredOutputAttempts", async () => {
      expect(STAGE_FIELDS.length).toBe(5);
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...ATTEMPT_VALUES),
          async (attempts) => {
            const dir = valueDirs.get(attempts);
            if (dir === undefined) throw new Error("pool entry missing");
            const spy = vi.spyOn(Agent.prototype, "invoke");
            const { built, fake } = builtWithFake();

            const result = await runStructuredCall({
              built,
              systemPrompt: "TEST ONLY system prompt",
              input: "TEST ONLY input",
              schema: ANSWER_SCHEMA,
              config: { configDir: dir },
            });

            expect(result.value).toEqual({ answer: "test only answer" });
            expect(fake.streamCount).toBeGreaterThan(0);
            expect(spy).toHaveBeenCalledTimes(1);
            const options = spy.mock.calls[0]?.[1];
            expect(options?.limits?.structuredOutputAttempts).toBe(attempts);
            expect(options?.structuredOutputSchema).toBe(ANSWER_SCHEMA);
            spy.mockRestore();
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });

    it("throws ConfigError 'unset' for every Null_Value form and makes no model request", async () => {
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...NULL_FORMS), async (form) => {
          const dir = nullDirs.get(form);
          if (dir === undefined) throw new Error("pool entry missing");
          const spy = vi.spyOn(Agent.prototype, "invoke");
          const { built, fake } = builtWithFake();

          let thrown: unknown;
          try {
            await runStructuredCall({
              built,
              systemPrompt: "TEST ONLY system prompt",
              input: "TEST ONLY input",
              schema: ANSWER_SCHEMA,
              config: { configDir: dir },
            });
          } catch (error) {
            thrown = error;
          }

          expect(thrown).toBeInstanceOf(ConfigError);
          const error = thrown as ConfigError;
          expect(error.reason).toBe("unset");
          expect(error.key).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
          expect(fake.streamCount).toBe(0);
          expect(spy).not.toHaveBeenCalled();
          spy.mockRestore();
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Property 21 (task 8.4)
  // -------------------------------------------------------------------------
  describe("Property 21: Agent results without valid structured output are failures that name the cause", () => {
    // Feature: agent-foundation, Property 21: Agent results without valid structured output are failures that name the cause
    // Validates: Requirements 6.9, 10.22, 17.8, 17.9
    // fast-check names used (fc.constantFrom, fc.integer, fc.string, fc.array,
    // fc.record, fc.oneof, fc.tuple, fc.option, fc.property) were checked
    // against the installed fast-check types.

    interface SchemaCase {
      readonly schema: z.ZodType;
      readonly valid: fc.Arbitrary<unknown>;
      readonly invalid: fc.Arbitrary<unknown>;
    }

    // A small schema family; every invalid arbitrary yields values the schema rejects.
    const SCHEMA_FAMILY: readonly SchemaCase[] = [
      {
        schema: z.string(),
        valid: fc.string(),
        invalid: fc.oneof(fc.integer(), fc.constant(null), fc.boolean()),
      },
      {
        schema: z.number().int(),
        valid: fc.integer(),
        invalid: fc.oneof(fc.string(), fc.constant(null), fc.boolean()),
      },
      {
        schema: z.object({ answer: z.string(), score: z.number().int() }),
        valid: fc.record({ answer: fc.string(), score: fc.integer() }),
        invalid: fc.oneof(
          fc.integer(),
          fc.constant(null),
          fc.record({ answer: fc.integer(), score: fc.integer() }),
          fc.record({ answer: fc.string() }),
        ),
      },
      {
        schema: z.array(z.string()),
        valid: fc.array(fc.string()),
        invalid: fc.oneof(
          fc.string(),
          fc.constant(null),
          fc.array(fc.integer(), { minLength: 1 }),
        ),
      },
    ];

    const STOP_REASONS: readonly string[] = [
      "endTurn",
      "toolUse",
      "maxTokens",
      "contentFiltered",
      "guardrailIntervened",
      "limitStructuredOutputAttempts",
      "limitTurns",
      "cancelled",
    ];

    const targetArb: fc.Arbitrary<ModelTarget> = fc.oneof(
      fc
        .constantFrom(...STAGE_KEYS)
        .map((stage): ModelTarget => ({ kind: "stage", stage })),
      fc
        .tuple(
          fc.stringMatching(/^[a-z][a-z0-9-]{0,15}$/),
          fc.integer({ min: 0, max: 5 }),
        )
        .map(([id, index]): ModelTarget => ({ kind: "judge", id, index })),
    );

    type Presence = "absent" | "match" | "mismatch";

    const scenarioArb = fc
      .tuple(
        targetArb,
        fc.integer({ min: 1, max: 50 }),
        fc.constantFrom(...STOP_REASONS),
        fc.constantFrom(...SCHEMA_FAMILY),
        fc.constantFrom<Presence>("absent", "match", "mismatch"),
      )
      .chain(([target, attempts, stopReason, schemaCase, presence]) => {
        const output: fc.Arbitrary<unknown> =
          presence === "absent"
            ? fc.constant(undefined)
            : presence === "match"
              ? schemaCase.valid
              : schemaCase.invalid;
        return output.map((structuredOutput) => ({
          target,
          attempts,
          stopReason,
          schemaCase,
          presence,
          structuredOutput,
        }));
      });

    it("returns the parsed value iff output is present and valid; otherwise throws a StructuredCallError naming target and stop reason", () => {
      fc.assert(
        fc.property(scenarioArb, (scenario) => {
          const {
            target,
            attempts,
            stopReason,
            schemaCase,
            presence,
            structuredOutput,
          } = scenario;
          const view = {
            stopReason,
            structuredOutput,
            usage: undefined,
          };
          const targetName =
            target.kind === "stage"
              ? `stage '${target.stage}'`
              : `judge '${target.id}'`;

          let thrown: unknown;
          let returned: ReturnType<typeof interpretAgentResult> | undefined;
          try {
            returned = interpretAgentResult(
              target,
              view,
              schemaCase.schema,
              attempts,
            );
          } catch (error) {
            thrown = error;
          }

          if (presence === "match") {
            expect(thrown).toBeUndefined();
            expect(returned?.value).toEqual(
              schemaCase.schema.parse(structuredOutput),
            );
            expect(returned?.stopReason).toBe(stopReason);
            expect(returned?.usage).toBeNull();
            return;
          }

          expect(returned).toBeUndefined();
          expect(thrown).toBeInstanceOf(StructuredCallError);
          const error = thrown as StructuredCallError;
          expect(error.message).toContain(targetName);
          expect(error.message).toContain(stopReason);
          expect(error.stopReason).toBe(stopReason);

          const isAttemptsLimit =
            presence === "absent" &&
            stopReason === "limitStructuredOutputAttempts";
          expect(error.configKey).toBe(
            isAttemptsLimit ? STRUCTURED_OUTPUT_ATTEMPTS_KEY : null,
          );
          expect(error.message.includes(STRUCTURED_OUTPUT_ATTEMPTS_KEY)).toBe(
            isAttemptsLimit,
          );
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });
});
