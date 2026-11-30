// Feature: agent-foundation
/**
 * Property tests for the Trace_Record schema and sinks (design "Correctness
 * Properties"). Property 5 (task 5.5) is the first block. Properties 6 to 8
 * (tasks 5.6 to 5.8) are appended as further top-level `describe` blocks;
 * they reuse `validTraceRecordArb` and `SEED` / `NUM_RUNS` from the shared
 * section below.
 *
 * Names verified against the installed packages: fast-check 4.11
 * (`fc.uuid({ version })`, `fc.date({ min, max, noInvalidDate })`,
 * `fc.double({ min, minExcluded, noNaN, noDefaultInfinity })`, `fc.oneof`,
 * `fc.option`, `fc.constantFrom`, `fc.record`, `fc.assert`, `fc.property`)
 * and zod 4.6 (`z.uuid()` accepts RFC variants with version digit 1 to 8).
 * `fc.uuid({ version: 4 })` produces such values; a record that fails
 * `traceRecordSchema.parse` would make the property fail, so the generator is
 * itself checked by the round trip.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import { Uncertain } from "@strands-agents/sdk";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { PROMPT_STAGES } from "@/lib/config/prompt-stages";

import { STAGE_KEYS } from "../models/targets";
import { toAgentCallRow } from "../trace/row";
import {
  answerSchema,
  traceRecordSchema,
  type TraceAnswer,
  type TraceRecord,
} from "../trace/record";
import {
  MemorySink,
  TraceRecordInvalidError,
  validateTraceRecord,
} from "../trace/sink";
import {
  SupabaseSink,
  SupabaseSinkError,
  type AgentCallsClient,
} from "../trace/supabase-sink";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

// ---------------------------------------------------------------------------
// Shared arbitraries (used by Property 5 and available to Properties 6 to 8)
// ---------------------------------------------------------------------------

const uuidArb = fc.uuid({ version: 4 });
const nullableStringArb = fc.option(fc.string(), { nil: null });

/** An answer: boolean, any string (also "uncertain"), null, or Uncertain with or without a reason. */
export const answerArb: fc.Arbitrary<TraceAnswer> = fc.oneof(
  fc.boolean(),
  fc.string(),
  fc.constant("uncertain"),
  fc.constant(null),
  fc.constant(null).map(() => new Uncertain()),
  fc.string().map((reason) => new Uncertain(reason)),
);

const usage3Arb = fc.record({
  inputTokens: fc.nat(),
  outputTokens: fc.nat(),
  totalTokens: fc.nat(),
});

/** ISO 8601 UTC with a `Z` suffix, years 0000 to 9999. */
const finishedAtArb = fc
  .date({
    min: new Date("0000-01-01T00:00:00.000Z"),
    max: new Date("9999-12-31T23:59:59.999Z"),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

/** A valid Trace_Record: every field within the schema's constraints. */
export const validTraceRecordArb: fc.Arbitrary<TraceRecord> = fc.record({
  stage: fc.constantFrom(...STAGE_KEYS, "content_panel" as const),
  judgeId: nullableStringArb,
  promptStage: fc.option(fc.constantFrom(...PROMPT_STAGES), { nil: null }),
  promptVersion: nullableStringArb,
  runId: fc.option(uuidArb, { nil: null }),
  stageResultId: fc.option(uuidArb, { nil: null }),
  itemId: nullableStringArb,
  criterionKey: nullableStringArb,
  indicator: nullableStringArb,
  vendor: fc.string({ minLength: 1 }),
  modelId: fc.string({ minLength: 1 }),
  modelVersion: nullableStringArb,
  temperature: fc.double({ min: 0, noNaN: true, noDefaultInfinity: true }),
  generationSettings: fc.record({
    maxTokens: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
    timeoutSeconds: fc.double({
      min: 0,
      minExcluded: true,
      noNaN: true,
      noDefaultInfinity: true,
    }),
  }),
  answer: answerArb,
  fallbackUsed: fc.boolean(),
  latencyMs: fc.nat(),
  tokenUsage: fc.option(
    fc.record({
      primary: fc.option(usage3Arb, { nil: null }),
      fallback: fc.option(usage3Arb, { nil: null }),
    }),
    { nil: null },
  ),
  errorMessage: nullableStringArb,
  finishedAt: finishedAtArb,
});

// ---------------------------------------------------------------------------
// Property 5 (task 5.5)
// ---------------------------------------------------------------------------

describe("Property 5: Trace records survive a JSON round trip", () => {
  // Feature: agent-foundation, Property 5: Trace records survive a JSON round trip
  // Validates: Requirements 7.7, 7.10, 11.11
  it("parse(JSON.parse(JSON.stringify(record))) equals the record, restoring Uncertain answers", () => {
    fc.assert(
      fc.property(validTraceRecordArb, (record) => {
        const json = JSON.stringify(record);
        const parsed = traceRecordSchema.parse(JSON.parse(json));

        // Every field except the answer is equal.
        const { answer: originalAnswer, ...originalRest } = record;
        const { answer: parsedAnswer, ...parsedRest } = parsed;
        expect(parsedRest).toEqual(originalRest);

        // The answer is an Uncertain exactly when the original was one,
        // with the same reason.
        if (originalAnswer instanceof Uncertain) {
          expect(parsedAnswer).toBeInstanceOf(Uncertain);
          expect((parsedAnswer as Uncertain).reason).toBe(
            originalAnswer.reason,
          );
        } else {
          expect(parsedAnswer instanceof Uncertain).toBe(false);
          expect(parsedAnswer).toBe(originalAnswer);
        }

        // JSON form: an Uncertain answer is an object, a string answer a string.
        const jsonAnswer = (JSON.parse(json) as { answer: unknown }).answer;
        if (originalAnswer instanceof Uncertain) {
          expect(typeof jsonAnswer).toBe("object");
          expect(jsonAnswer).not.toBeNull();
        }
        if (typeof originalAnswer === "string") {
          expect(typeof jsonAnswer).toBe("string");
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 6 (task 5.6)
// ---------------------------------------------------------------------------

/**
 * One single-field corruption of a valid record. `field` is the dotted path
 * `validateTraceRecord` must report. Values are TEST ONLY and are examples of
 * invalid input, not configured values.
 */
interface Corruption {
  readonly field: string;
  readonly apply: (record: Record<string, unknown>) => Record<string, unknown>;
}

function replaceTop(field: string, value: unknown): Corruption {
  return { field, apply: (r) => ({ ...r, [field]: value }) };
}

function addExtra(key: string): Corruption {
  return { field: key, apply: (r) => ({ ...r, [key]: "TEST ONLY" }) };
}

function replaceUsage(key: string, value: unknown): Corruption {
  return {
    field: `tokenUsage.primary.${key}`,
    apply: (r) => ({
      ...r,
      tokenUsage: {
        primary: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          [key]: value,
        },
        fallback: null,
      },
    }),
  };
}

function replaceSetting(key: string, value: unknown): Corruption {
  return {
    field: `generationSettings.${key}`,
    apply: (r) => ({
      ...r,
      generationSettings: {
        maxTokens: 1,
        timeoutSeconds: 1,
        [key]: value,
      },
    }),
  };
}

const corruptionArb: fc.Arbitrary<Corruption> = fc.constantFrom(
  // Negative latency, non-integer latency, wrong type.
  replaceTop("latencyMs", -1),
  replaceTop("latencyMs", 1.5),
  replaceTop("latencyMs", "12"),
  // Negative temperature, wrong type.
  replaceTop("temperature", -1),
  replaceTop("temperature", "0"),
  // Non-UTC and malformed timestamps.
  replaceTop("finishedAt", "2026-01-01T00:00:00+02:00"),
  replaceTop("finishedAt", "not a timestamp"),
  replaceTop("finishedAt", 0),
  // Empty and wrongly typed required strings.
  replaceTop("vendor", ""),
  replaceTop("modelId", ""),
  replaceTop("vendor", 7),
  // Wrong types and values on enum, boolean and uuid fields.
  replaceTop("fallbackUsed", "yes"),
  replaceTop("stage", "not_a_stage"),
  replaceTop("runId", "not-a-uuid"),
  replaceTop("errorMessage", 5),
  // Nested numeric rules.
  replaceSetting("maxTokens", 0),
  replaceSetting("maxTokens", 1.5),
  replaceSetting("timeoutSeconds", 0),
  replaceUsage("inputTokens", -1),
  replaceUsage("outputTokens", 1.5),
  replaceUsage("totalTokens", "3"),
  // Extra fields the schema forbids.
  addExtra("rationale"),
  addExtra("confidence"),
  addExtra("probabilities"),
);

/** A sink client that only counts insert calls. */
function countingClient(): { client: AgentCallsClient; inserts: () => number } {
  let count = 0;
  const client: AgentCallsClient = {
    from() {
      return {
        insert() {
          count += 1;
          return Promise.resolve({ error: null });
        },
      };
    },
  };
  return { client, inserts: () => count };
}

describe("Property 6: Invalid trace records are rejected with the failing field", () => {
  // Feature: agent-foundation, Property 6: Invalid trace records are rejected with the failing field
  // Validates: Requirements 5.7, 5.10, 7.2, 7.9
  it("validateTraceRecord throws TraceRecordInvalidError naming the field, and both sinks store nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        validTraceRecordArb,
        corruptionArb,
        async (record, corruption) => {
          const bad = corruption.apply({ ...record });

          let thrown: unknown;
          try {
            validateTraceRecord(bad);
          } catch (e) {
            thrown = e;
          }
          expect(thrown).toBeInstanceOf(TraceRecordInvalidError);
          expect((thrown as TraceRecordInvalidError).field).toBe(
            corruption.field,
          );

          const memory = new MemorySink();
          await expect(memory.write(bad as TraceRecord)).rejects.toBeInstanceOf(
            TraceRecordInvalidError,
          );
          expect(memory.records()).toHaveLength(0);

          const { client, inserts } = countingClient();
          const supabase = new SupabaseSink(client);
          await expect(
            supabase.write(bad as TraceRecord),
          ).rejects.toBeInstanceOf(TraceRecordInvalidError);
          expect(inserts()).toBe(0);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 7 (task 5.7)
// ---------------------------------------------------------------------------

describe("Property 7: Memory sink preserves order and values", () => {
  // Feature: agent-foundation, Property 7: Memory sink preserves order and values
  // Validates: Requirements 8.2
  it("records() returns the written records in write order with equivalent values", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(validTraceRecordArb, { maxLength: 20 }),
        async (written) => {
          const sink = new MemorySink();
          for (const record of written) {
            await sink.write(record);
          }

          const stored = sink.records();
          expect(stored).toHaveLength(written.length);

          written.forEach((original, index) => {
            const kept = stored[index];
            // Equivalent as in Property 5: every field except the answer is equal.
            const { answer: originalAnswer, ...originalRest } = original;
            const { answer: keptAnswer, ...keptRest } = kept;
            expect(keptRest).toEqual(originalRest);

            // The answer is an Uncertain exactly when the original was one,
            // with the same reason.
            if (originalAnswer instanceof Uncertain) {
              expect(keptAnswer).toBeInstanceOf(Uncertain);
              expect((keptAnswer as Uncertain).reason).toBe(
                originalAnswer.reason,
              );
            } else {
              expect(keptAnswer instanceof Uncertain).toBe(false);
              expect(keptAnswer).toBe(originalAnswer);
            }
          });
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 8 (task 5.8)
// ---------------------------------------------------------------------------

/** Rows of the fake client, to show that a rejected record makes no insert. */
function recordingClient(): {
  client: AgentCallsClient;
  inserted: unknown[];
} {
  const inserted: unknown[] = [];
  const client: AgentCallsClient = {
    from() {
      return {
        insert(row) {
          inserted.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  };
  return { client, inserted };
}

/** Decodes a jsonb column value the way Postgres would hand it back. */
function viaJsonb(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

describe("Property 8: Trace-to-row mapping is complete and guarded", () => {
  // Feature: agent-foundation, Property 8: Trace-to-row mapping is complete and guarded
  // Validates: Requirements 8.4, 8.6, 8.7
  it("maps every column when run_id, prompt_version and prompt_stage are set, otherwise throws SupabaseSinkError naming the column and inserts nothing", async () => {
    await fc.assert(
      fc.asyncProperty(validTraceRecordArb, async (record) => {
        const { client, inserted } = recordingClient();
        const sink = new SupabaseSink(client);

        // The guard covers three `not null` columns: run_id, prompt_version and
        // prompt_stage (design.md, "agent_calls row" table). prompt_stage is
        // guarded like prompt_version, so a null promptStage is also rejected.
        if (
          record.runId !== null &&
          record.promptVersion !== null &&
          record.promptStage !== null
        ) {
          const row = toAgentCallRow(record);

          expect(row.run_id).toBe(record.runId);
          expect(row.stage_result_id).toBe(record.stageResultId);
          expect(row.stage).toBe(record.stage);
          expect(row.judge_id).toBe(record.judgeId);
          expect(row.prompt_stage).toBe(record.promptStage);
          expect(row.prompt_version).toBe(record.promptVersion);
          expect(row.item_id).toBe(record.itemId);
          expect(row.criterion_key).toBe(record.criterionKey);
          expect(row.indicator).toBe(record.indicator);
          expect(row.vendor).toBe(record.vendor);
          expect(row.model_id).toBe(record.modelId);
          expect(row.model_version).toBe(record.modelVersion);
          expect(row.temperature).toBe(record.temperature);
          expect(row.fallback_used).toBe(record.fallbackUsed);
          expect(row.latency_ms).toBe(record.latencyMs);
          expect(row.error_message).toBe(record.errorMessage);
          expect(row.finished_at).toBe(record.finishedAt);

          // jsonb columns: snake_case keys, decoded values equal the record's.
          expect(viaJsonb(row.generation_settings)).toEqual({
            max_tokens: record.generationSettings.maxTokens,
            timeout_seconds: record.generationSettings.timeoutSeconds,
          });

          const usageJson = (
            u: {
              inputTokens: number;
              outputTokens: number;
              totalTokens: number;
            } | null,
          ) =>
            u === null
              ? null
              : {
                  input_tokens: u.inputTokens,
                  output_tokens: u.outputTokens,
                  total_tokens: u.totalTokens,
                };
          if (record.tokenUsage === null) {
            expect(row.token_usage).toBeNull();
          } else {
            expect(viaJsonb(row.token_usage)).toEqual({
              primary: usageJson(record.tokenUsage.primary),
              fallback: usageJson(record.tokenUsage.fallback),
            });
          }

          // answer column: JSON string, boolean, uncertain object or null,
          // and decoding gives back the record's answer.
          const decoded = answerSchema.parse(viaJsonb(row.answer));
          if (record.answer instanceof Uncertain) {
            expect(decoded).toBeInstanceOf(Uncertain);
            expect((decoded as Uncertain).reason).toBe(record.answer.reason);
            expect(viaJsonb(row.answer)).toMatchObject({ uncertain: true });
          } else {
            expect(decoded instanceof Uncertain).toBe(false);
            expect(decoded).toBe(record.answer);
          }

          await sink.write(record);
          expect(inserted).toHaveLength(1);
        } else {
          // With several null fields the code reports the first in this order.
          const column =
            record.runId === null
              ? "run_id"
              : record.promptVersion === null
                ? "prompt_version"
                : "prompt_stage";

          let thrown: unknown;
          try {
            toAgentCallRow(record);
          } catch (e) {
            thrown = e;
          }
          expect(thrown).toBeInstanceOf(SupabaseSinkError);
          expect((thrown as SupabaseSinkError).message).toContain(column);

          await expect(sink.write(record)).rejects.toBeInstanceOf(
            SupabaseSinkError,
          );
          expect(inserted).toHaveLength(0);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
