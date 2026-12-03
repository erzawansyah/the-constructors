/**
 * Unit tests for SupabaseSink (agent-foundation Requirements 8.3, 8.4, 8.5,
 * 8.7, 8.8, 8.9). The fake client records every `from(...)` call. All values
 * are TEST ONLY fixtures.
 */
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { TraceRecord } from "../trace/record";
import { toAgentCallRow } from "../trace/row";
import {
  SupabaseSink,
  SupabaseSinkError,
  type AgentCallRow,
} from "../trace/supabase-sink";

interface FakeClient {
  fromCalls: string[];
  inserts: AgentCallRow[];
  from(relation: "agent_calls"): {
    insert(
      row: AgentCallRow,
    ): PromiseLike<{ error: { message: string } | null }>;
  };
}

function makeFakeClient(error: { message: string } | null = null): FakeClient {
  const fake: FakeClient = {
    fromCalls: [],
    inserts: [],
    from(relation) {
      fake.fromCalls.push(relation);
      return {
        insert(row) {
          fake.inserts.push(row);
          return Promise.resolve({ error });
        },
      };
    },
  };
  return fake;
}

// TEST ONLY
function makeRecord(overrides: Partial<TraceRecord> = {}): TraceRecord {
  return {
    stage: "interviewer",
    judgeId: null,
    promptStage: "interviewer",
    promptVersion: "test-version",
    runId: randomUUID(),
    stageResultId: randomUUID(),
    itemId: "test-item",
    criterionKey: "test-criterion",
    indicator: null,
    vendor: "test-vendor",
    modelId: "test-model",
    modelVersion: null,
    temperature: 0,
    generationSettings: { maxTokens: 1, timeoutSeconds: 1 },
    answer: "yes",
    fallbackUsed: false,
    latencyMs: 0,
    tokenUsage: {
      primary: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      fallback: null,
    },
    errorMessage: null,
    finishedAt: "2000-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("SupabaseSink", () => {
  it("inserts exactly one row into agent_calls with the exact row object", async () => {
    const client = makeFakeClient();
    const record = makeRecord();
    await new SupabaseSink(client).write(record);

    expect(client.fromCalls).toEqual(["agent_calls"]);
    expect(client.inserts).toHaveLength(1);
    expect(client.inserts[0]).toEqual(toAgentCallRow(record));
    expect(client.inserts[0]).toMatchObject({
      run_id: record.runId,
      stage_result_id: record.stageResultId,
      prompt_version: "test-version",
      token_usage: {
        primary: { input_tokens: 1, output_tokens: 2, total_tokens: 3 },
        fallback: null,
      },
      generation_settings: { max_tokens: 1, timeout_seconds: 1 },
    });
    expect(client.inserts[0]).not.toHaveProperty("id");
    expect(client.inserts[0]).not.toHaveProperty("created_at");
  });

  it("gives an error naming run_id and makes no database call when the run id is missing", async () => {
    const client = makeFakeClient();
    const sink = new SupabaseSink(client);
    const error = await sink
      .write(makeRecord({ runId: null }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SupabaseSinkError);
    expect((error as Error).message).toContain("run_id");
    expect(client.fromCalls).toEqual([]);
    expect(client.inserts).toEqual([]);
  });

  it("wraps a client error with agent_calls and the client message", async () => {
    const client = makeFakeClient({ message: "TEST ONLY failure" });
    const error = await new SupabaseSink(client)
      .write(makeRecord())
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SupabaseSinkError);
    expect((error as Error).message).toContain("agent_calls");
    expect((error as Error).message).toContain("TEST ONLY failure");
    expect(client.inserts).toHaveLength(1);
  });

  it("makes no database call for an invalid record", async () => {
    const client = makeFakeClient();
    const bad = { ...makeRecord(), rationale: "TEST ONLY" } as TraceRecord;
    await expect(new SupabaseSink(client).write(bad)).rejects.toThrow();
    expect(client.fromCalls).toEqual([]);
  });

  it("makes no database call at construction", () => {
    const client = makeFakeClient();
    new SupabaseSink(client);
    expect(client.fromCalls).toEqual([]);
  });
});
