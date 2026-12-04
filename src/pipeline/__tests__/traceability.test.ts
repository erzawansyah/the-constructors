/**
 * Unit tests for the RPC wrappers (`createStageRunners`). A fake client
 * records every `rpc` call; no database is used. Every value is TEST ONLY.
 */
import { describe, expect, it } from "vitest";

import { createStageRunners, type PipelineClient } from "../traceability";
import type { ResumeState } from "../resume-state";
import { initialResumeState } from "../resume-state";

const RUN = "TEST ONLY run id";
const WORKER = "TEST ONLY worker id";

interface RpcCall {
  name: string;
  args: Record<string, unknown>;
}

function fakeRpcClient(
  reply: (name: string) => { data: unknown; error: { message: string } | null },
) {
  const calls: RpcCall[] = [];
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve(reply(name));
    },
    from: () => {
      throw new Error("TEST ONLY: from() not expected");
    },
  } as unknown as PipelineClient;
  return { client, calls };
}

const resume: ResumeState = initialResumeState(
  "TEST ONLY request",
  "scientist",
);

describe("createStageRunners RPC wrappers", () => {
  it("passes run id, worker id and parameters to each RPC", async () => {
    const { client, calls } = fakeRpcClient((name) => ({
      data: name === "start_attempt" ? "attempt-1" : true,
      error: null,
    }));
    const r = createStageRunners(client, RUN, WORKER);

    await r.startAttempt({
      stage: "interviewer",
      attempt: 2,
      loopRound: 1,
      isStub: true,
    });
    await r.endAttempt({
      attemptId: "a",
      status: "succeeded",
      errorMessage: null,
      resumeState: resume,
      loopReason: null,
      output: null,
    });
    await r.openInterrupt({
      attemptId: "a",
      stage: "interviewer",
      question: "TEST ONLY?",
      options: ["x", "y"],
      purpose: null,
      resumeState: resume,
    });
    await r.abandonRun({ attemptId: null, resumeState: resume });
    await r.finishRun({
      attemptId: "a",
      attemptStatus: "succeeded",
      errorMessage: null,
      status: "succeeded",
      failureReason: null,
      earlyEndOutcome: null,
      output: null,
    });
    await r.appendConfigSnapshot({ hashEntry: null, valueEntries: [] });

    expect(calls.map((c) => c.name)).toEqual([
      "start_attempt",
      "end_attempt",
      "open_interrupt",
      "abandon_run",
      "finish_run",
      "append_config_snapshot",
    ]);
    for (const c of calls) {
      expect(c.args.p_run_id).toBe(RUN);
      expect(c.args.p_worker_id).toBe(WORKER);
    }
    expect(calls[0].args).toMatchObject({
      p_stage: "interviewer",
      p_attempt: 2,
      p_loop_round: 1,
      p_is_stub: true,
    });
    expect(calls[2].args).toMatchObject({
      p_question: "TEST ONLY?",
      p_options: ["x", "y"],
    });
    expect(calls[3].args.p_attempt_id).toBeNull();
    expect(calls[4].args).toMatchObject({
      p_attempt_status: "succeeded",
      p_status: "succeeded",
      p_failure_reason: null,
      p_early_end_outcome: null,
    });
    expect(calls[5].args).toMatchObject({
      p_hash_entry: null,
      p_value_entries: [],
    });
  });

  it("finishRun sends p_output equal to params.output (bug condition)", async () => {
    const { client, calls } = fakeRpcClient(() => ({
      data: true,
      error: null,
    }));
    const output = { note: "TEST ONLY reporter output" };
    await createStageRunners(client, RUN, WORKER).finishRun({
      attemptId: "a",
      attemptStatus: "succeeded",
      errorMessage: null,
      status: "succeeded",
      failureReason: null,
      earlyEndOutcome: null,
      output,
    });
    expect(calls[0].name).toBe("finish_run");
    expect(calls[0].args.p_output).toEqual(output);
  });

  it("sends null options as null", async () => {
    const { client, calls } = fakeRpcClient(() => ({
      data: true,
      error: null,
    }));
    await createStageRunners(client, RUN, WORKER).openInterrupt({
      attemptId: "a",
      stage: "interviewer",
      question: "TEST ONLY?",
      options: null,
      purpose: null,
      resumeState: resume,
    });
    expect(calls[0].args.p_options).toBeNull();
  });

  it("sends p_purpose and p_output with the exact values given", async () => {
    const { client, calls } = fakeRpcClient(() => ({
      data: true,
      error: null,
    }));
    const r = createStageRunners(client, RUN, WORKER);
    const output = { note: "TEST ONLY output", nested: { n: [1, 2] } };
    await r.openInterrupt({
      attemptId: "a",
      stage: "interviewer",
      question: "TEST ONLY?",
      options: null,
      purpose: "interview_question:TEST ONLY",
      resumeState: resume,
    });
    await r.endAttempt({
      attemptId: "a",
      status: "succeeded",
      errorMessage: null,
      resumeState: null,
      loopReason: null,
      output,
    });
    await r.endAttempt({
      attemptId: "a",
      status: "succeeded",
      errorMessage: null,
      resumeState: null,
      loopReason: null,
      output: null,
    });
    expect(calls[0].args.p_purpose).toBe("interview_question:TEST ONLY");
    expect(calls[1].args.p_output).toEqual(output);
    expect(calls[2].args.p_output).toBeNull();
  });

  it("sends a null p_purpose when the stage gave none", async () => {
    const { client, calls } = fakeRpcClient(() => ({
      data: true,
      error: null,
    }));
    await createStageRunners(client, RUN, WORKER).openInterrupt({
      attemptId: "a",
      stage: "interviewer",
      question: "TEST ONLY?",
      options: ["x"],
      purpose: null,
      resumeState: resume,
    });
    expect(calls[0].args.p_purpose).toBeNull();
  });

  it("passes p_loop_reason for looped_back and null otherwise", async () => {
    const { client, calls } = fakeRpcClient(() => ({
      data: true,
      error: null,
    }));
    const r = createStageRunners(client, RUN, WORKER);
    const base = { attemptId: "a", errorMessage: null, resumeState: null };
    await r.endAttempt({
      ...base,
      status: "looped_back",
      loopReason: "panel_revision",
      output: null,
    });
    await r.endAttempt({
      ...base,
      status: "looped_back",
      loopReason: "too_few_items",
      output: null,
    });
    await r.endAttempt({
      ...base,
      status: "succeeded",
      loopReason: null,
      output: null,
    });
    await r.endAttempt({
      ...base,
      status: "failed",
      loopReason: null,
      output: null,
    });
    expect(calls.map((c) => c.args.p_loop_reason)).toEqual([
      "panel_revision",
      "too_few_items",
      null,
      null,
    ]);
    expect(calls.map((c) => c.args.p_status)).toEqual([
      "looped_back",
      "looped_back",
      "succeeded",
      "failed",
    ]);
  });

  it("maps true to applied, false and null to lost_run", async () => {
    for (const [data, expected] of [
      [true, "applied"],
      [false, "lost_run"],
      [null, "lost_run"],
    ] as const) {
      const { client } = fakeRpcClient(() => ({ data, error: null }));
      const r = createStageRunners(client, RUN, WORKER);
      expect(
        await r.endAttempt({
          attemptId: "a",
          status: "succeeded",
          errorMessage: null,
          resumeState: null,
          loopReason: null,
          output: null,
        }),
      ).toBe(expected);
      expect(await r.abandonRun({ attemptId: null, resumeState: resume })).toBe(
        expected,
      );
    }
  });

  it("maps start_attempt id to applied and null to lost_run", async () => {
    const params = {
      stage: "interviewer",
      attempt: 1,
      loopRound: 0,
      isStub: true,
    } as const;
    const ok = fakeRpcClient(() => ({ data: "attempt-9", error: null }));
    expect(
      await createStageRunners(ok.client, RUN, WORKER).startAttempt(params),
    ).toEqual({
      result: "applied",
      attemptId: "attempt-9",
    });
    const lost = fakeRpcClient(() => ({ data: null, error: null }));
    expect(
      await createStageRunners(lost.client, RUN, WORKER).startAttempt(params),
    ).toEqual({
      result: "lost_run",
    });
  });

  it("throws a client error with the RPC name", async () => {
    const { client } = fakeRpcClient(() => ({
      data: null,
      error: { message: "TEST ONLY boom" },
    }));
    const r = createStageRunners(client, RUN, WORKER);
    await expect(
      r.startAttempt({
        stage: "interviewer",
        attempt: 1,
        loopRound: 0,
        isStub: true,
      }),
    ).rejects.toThrow(/start_attempt.*TEST ONLY boom/);
    await expect(
      r.endAttempt({
        attemptId: "a",
        status: "failed",
        errorMessage: null,
        resumeState: null,
        loopReason: null,
        output: null,
      }),
    ).rejects.toThrow(/end_attempt.*TEST ONLY boom/);
    await expect(
      r.finishRun({
        attemptId: null,
        attemptStatus: null,
        errorMessage: null,
        status: "failed",
        failureReason: null,
        earlyEndOutcome: null,
        output: null,
      }),
    ).rejects.toThrow(/finish_run/);
  });
});

function fakeTableClient(result: {
  data: unknown;
  error: { message: string } | null;
}) {
  const seen: {
    table?: string;
    filters: Array<[string, unknown]>;
    patch?: Record<string, unknown>;
  } = {
    filters: [],
  };
  const builder: Record<string, unknown> = {
    update(patch: Record<string, unknown>) {
      seen.patch = patch;
      return builder;
    },
    select() {
      return builder;
    },
    eq(col: string, val: unknown) {
      seen.filters.push([col, val]);
      return builder;
    },
    single() {
      return Promise.resolve(result);
    },
    then(res: (v: unknown) => unknown, rej: (e: unknown) => unknown) {
      return Promise.resolve(result).then(res, rej);
    },
  };
  const client = {
    rpc: () => Promise.reject(new Error("TEST ONLY: rpc not expected")),
    from: (table: string) => {
      seen.table = table;
      return builder;
    },
  } as unknown as PipelineClient;
  return { client, seen };
}

describe("heartbeat and cancel read", () => {
  it("heartbeat updates worker_state filtered by run and worker id", async () => {
    const { client, seen } = fakeTableClient({
      data: [{ run_id: RUN }],
      error: null,
    });
    expect(await createStageRunners(client, RUN, WORKER).heartbeat()).toBe(
      "applied",
    );
    expect(seen.table).toBe("worker_state");
    expect(seen.filters).toEqual([
      ["run_id", RUN],
      ["worker_id", WORKER],
    ]);
    expect(typeof seen.patch?.heartbeat_at).toBe("string");
  });

  it("a zero-row heartbeat is lost_run", async () => {
    const { client } = fakeTableClient({ data: [], error: null });
    expect(await createStageRunners(client, RUN, WORKER).heartbeat()).toBe(
      "lost_run",
    );
  });

  it("a heartbeat client error is thrown", async () => {
    const { client } = fakeTableClient({
      data: null,
      error: { message: "TEST ONLY down" },
    });
    await expect(
      createStageRunners(client, RUN, WORKER).heartbeat(),
    ).rejects.toThrow(/heartbeat.*TEST ONLY down/);
  });

  it("readCancelRequested returns the flag and throws on error", async () => {
    const yes = fakeTableClient({
      data: { cancel_requested: true },
      error: null,
    });
    expect(
      await createStageRunners(yes.client, RUN, WORKER).readCancelRequested(),
    ).toBe(true);
    const no = fakeTableClient({
      data: { cancel_requested: false },
      error: null,
    });
    expect(
      await createStageRunners(no.client, RUN, WORKER).readCancelRequested(),
    ).toBe(false);
    const bad = fakeTableClient({
      data: null,
      error: { message: "TEST ONLY nope" },
    });
    await expect(
      createStageRunners(bad.client, RUN, WORKER).readCancelRequested(),
    ).rejects.toThrow(/cancel_requested.*TEST ONLY nope/);
  });
});
