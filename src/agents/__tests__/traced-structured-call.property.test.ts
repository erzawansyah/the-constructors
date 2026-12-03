// Feature: interviewer-agent, Property 10: Every traced structured call writes one record
/**
 * Property 10 for `runTracedStructuredCall` (interviewer-agent design,
 * "Correctness Properties"). The model is a Fake_Model in a hand-built
 * BuiltModel and the sink is a MemorySink, so no provider is constructed and
 * no network call is made. The attempt bound comes from a temp config
 * directory; no committed `app-config/` file is read or written.
 *
 * Scripted outcomes: valid output, schema failure (invalid tool input on every
 * attempt, which ends in an Attempts_Limit_Stop), and a thrown provider error.
 *
 * fast-check names used (`fc.constantFrom`, `fc.record`, `fc.string`,
 * `fc.option`, `fc.integer`, `fc.asyncProperty`, `fc.assert`) were checked
 * against the installed fast-check types.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 *
 * **Validates: Requirements 9.4, 9.5**
 */
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { clearConfigCache } from "@/lib/config";
import {
  makeTempDir,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";
import type { RenderedPrompt } from "../prompt-registry/registry";
import type { BuiltModel } from "../models/targets";
import {
  runTracedStructuredCall,
  type StructuredCallKind,
} from "../structured/traced-structured-call";
import { MemorySink } from "../trace/sink";
import { FakeModel, step, type FakeStep } from "./fake-model";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;
const ATTEMPTS = 2; // TEST ONLY

const CALL_KINDS: readonly StructuredCallKind[] = [
  "interview_question",
  "nearby_construct",
  "interview_brief",
];

type Outcome = "valid" | "schemaFailure" | "providerError";
const OUTCOMES: readonly Outcome[] = [
  "valid",
  "schemaFailure",
  "providerError",
];

const SCHEMA = z.object({ answer: z.string() });

function modelConfig(): Record<string, unknown> {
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
  return {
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
    structured_output_attempts: ATTEMPTS,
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
}

function scriptFor(outcome: Outcome, text: string): FakeStep[] {
  switch (outcome) {
    case "valid":
      return [step.tool({ answer: text })];
    case "schemaFailure":
      // Invalid on every attempt (answer must be a string).
      return [step.tool({ answer: 1 })];
    case "providerError":
      return [step.error(new Error(`TEST ONLY provider error ${text}`))];
  }
}

describe("interviewer-agent traced structured call properties", () => {
  let dir = "";

  beforeAll(() => {
    dir = makeTempDir();
    writeConfigFile(dir, "model", modelConfig());
  });

  afterAll(() => {
    clearConfigCache();
    removeDir(dir);
  });

  describe("Property 10: Every traced structured call writes one record", () => {
    it("writes exactly one record with answer null, criterionKey = call kind, fallbackUsed false, errorMessage set iff the call failed", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...OUTCOMES),
          fc.constantFrom(...CALL_KINDS),
          fc.string({ maxLength: 20 }),
          fc.record({
            runId: fc.option(fc.uuid(), { nil: null }),
            stageResultId: fc.option(fc.uuid(), { nil: null }),
            itemId: fc.option(fc.uuid(), { nil: null }),
            indicator: fc.option(fc.string({ minLength: 1, maxLength: 12 }), {
              nil: null,
            }),
          }),
          async (outcome, callKind, text, context) => {
            const fake = new FakeModel(scriptFor(outcome, text), {
              repeatLast: true,
            });
            const built: BuiltModel = {
              model: fake,
              target: { kind: "stage", stage: "interviewer" },
              vendor: "anthropic",
              modelId: "test-only-fake-model",
              settings: {
                temperature: 0.5, // TEST ONLY
                maxTokens: 100, // TEST ONLY
                timeoutSeconds: 10, // TEST ONLY
              },
            };
            const prompt: RenderedPrompt = {
              stage: "interviewer",
              version: "0.1.0",
              text: "TEST ONLY system prompt",
            };
            const sink = new MemorySink();

            let thrown: unknown;
            let value: unknown;
            try {
              const result = await runTracedStructuredCall({
                built,
                prompt,
                input: "TEST ONLY input",
                schema: SCHEMA,
                callKind,
                context,
                sink,
                config: { configDir: dir },
              });
              value = result.value;
            } catch (error) {
              thrown = error;
            }

            const records = sink.records();
            expect(records).toHaveLength(1);
            const record = records[0];
            if (record === undefined) throw new Error("record missing");
            expect(record.answer).toBeNull();
            expect(record.criterionKey).toBe(callKind);
            expect(record.fallbackUsed).toBe(false);
            expect(record.runId).toBe(context.runId);
            expect(record.stageResultId).toBe(context.stageResultId);
            expect(record.itemId).toBe(context.itemId);
            expect(record.indicator).toBe(context.indicator);

            if (outcome === "valid") {
              expect(thrown).toBeUndefined();
              expect(value).toEqual({ answer: text });
              expect(record.errorMessage).toBeNull();
            } else {
              expect(thrown).toBeInstanceOf(Error);
              // The error is rethrown unchanged: the record carries its message.
              expect(record.errorMessage).toBe((thrown as Error).message);
              expect(record.errorMessage).not.toBe("");
            }
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS, verbose: true },
      );
    });
  });
});
