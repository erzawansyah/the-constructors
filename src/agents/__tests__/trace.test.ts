/**
 * Unit tests for the Trace_Record schema (agent-foundation Requirements 7.1,
 * 7.2, 7.5). All values are TEST ONLY fixtures.
 */
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { traceRecordSchema, type TraceRecord } from "../trace/record";
import { TraceRecordInvalidError, validateTraceRecord } from "../trace/sink";

// TEST ONLY
function makeRecord(overrides: Partial<TraceRecord> = {}): TraceRecord {
  return {
    stage: "interviewer",
    judgeId: null,
    promptStage: "interviewer",
    promptVersion: "test-version",
    runId: randomUUID(),
    stageResultId: null,
    itemId: null,
    criterionKey: null,
    indicator: null,
    vendor: "test-vendor",
    modelId: "test-model",
    modelVersion: null,
    temperature: 0,
    generationSettings: { maxTokens: 1, timeoutSeconds: 1 },
    answer: "yes",
    fallbackUsed: false,
    latencyMs: 0,
    tokenUsage: null,
    errorMessage: null,
    finishedAt: "2000-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("traceRecordSchema", () => {
  it("accepts a complete record and keeps every field", () => {
    const record = makeRecord();
    const parsed = traceRecordSchema.parse(record);
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(record).sort());
    expect(parsed).toEqual(record);
  });

  it("rejects an extra top-level key (strict)", () => {
    const withExtra = { ...makeRecord(), rationale: "TEST ONLY" };
    expect(traceRecordSchema.safeParse(withExtra).success).toBe(false);
  });

  it("rejects an extra key inside generationSettings and tokenUsage", () => {
    const settings = makeRecord({
      generationSettings: {
        maxTokens: 1,
        timeoutSeconds: 1,
        extra: 1,
      } as never,
    });
    expect(traceRecordSchema.safeParse(settings).success).toBe(false);
    const usage = makeRecord({
      tokenUsage: { primary: null, fallback: null, extra: 1 } as never,
    });
    expect(traceRecordSchema.safeParse(usage).success).toBe(false);
  });

  it("rejects a missing required field and a non-UUID run id", () => {
    const { vendor: _vendor, ...withoutVendor } = makeRecord();
    expect(traceRecordSchema.safeParse(withoutVendor).success).toBe(false);
    expect(
      traceRecordSchema.safeParse(makeRecord({ runId: "not-a-uuid" })).success,
    ).toBe(false);
  });

  it("rejects a finishedAt with a non-Z offset", () => {
    const record = makeRecord({ finishedAt: "2000-01-01T00:00:00+02:00" });
    expect(traceRecordSchema.safeParse(record).success).toBe(false);
  });

  it("accepts null token usage and null usage per attempt (not reported)", () => {
    expect(
      traceRecordSchema.safeParse(makeRecord({ tokenUsage: null })).success,
    ).toBe(true);
    const partial = makeRecord({
      tokenUsage: { primary: null, fallback: null },
    });
    const parsed = traceRecordSchema.parse(partial);
    expect(parsed.tokenUsage).toEqual({ primary: null, fallback: null });
  });

  it("does not turn missing usage into zero counts", () => {
    const parsed = traceRecordSchema.parse(makeRecord({ tokenUsage: null }));
    expect(parsed.tokenUsage).toBeNull();
  });
});

describe("validateTraceRecord", () => {
  it("names the first failing field", () => {
    expect(() => validateTraceRecord(makeRecord({ runId: "bad" }))).toThrow(
      TraceRecordInvalidError,
    );
    try {
      validateTraceRecord({ ...makeRecord(), rationale: "TEST ONLY" });
      expect.unreachable();
    } catch (error) {
      expect((error as TraceRecordInvalidError).field).toBe("rationale");
    }
  });
});
