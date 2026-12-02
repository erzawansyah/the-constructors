import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// copy() is replaced by a marker that shows the key and the filled values.
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string, values?: Record<string, unknown>) =>
    values === undefined
      ? `TEST ONLY ${key}`
      : `TEST ONLY ${key} ${JSON.stringify(values)}`,
}));

// TEST ONLY temp config: the loader's `get` is faked, ConfigError stays real.
const getMock = vi.fn();
vi.mock("@/lib/config", async () => {
  const errors = await vi.importActual<typeof import("@/lib/config/errors")>(
    "@/lib/config/errors",
  );
  return {
    ConfigError: errors.ConfigError,
    get: (...args: unknown[]) => getMock(...args),
  };
});

const getUserMock = vi.fn();
const sessionRpcMock = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: getUserMock },
    rpc: sessionRpcMock,
  }),
}));

const adminRpcMock = vi.fn();
type Op = { table: string; calls: Array<[string, unknown[]]> };
const ops: Op[] = [];
/** Result of each awaited query chain, chosen by the test from the recorded chain. */
let resolveQuery: (op: Op) => { data: unknown; error: unknown };
vi.mock("@/lib/supabase/admin", () => ({
  createClient: () => ({
    rpc: adminRpcMock,
    from: (table: string) => {
      const op: Op = { table, calls: [] };
      ops.push(op);
      const chain: Record<string, unknown> = {};
      for (const name of ["update", "select", "eq", "in", "maybeSingle"]) {
        chain[name] = (...args: unknown[]) => {
          op.calls.push([name, args]);
          return chain;
        };
      }
      chain.then = (
        onFulfilled: (v: unknown) => unknown,
        onRejected: (e: unknown) => unknown,
      ) => Promise.resolve(resolveQuery(op)).then(onFulfilled, onRejected);
      return chain;
    },
  }),
}));

import { ConfigError } from "@/lib/config/errors";
import { answerInterrupt, cancelRun, startRun } from "../pipeline-run";

const USER = "11111111-1111-1111-1111-111111111111";
const RUN = "22222222-2222-2222-2222-222222222222";
const MAX_ACTIVE = 7; // TEST ONLY
const MAX_CHARS = 321; // TEST ONLY

beforeEach(() => {
  vi.clearAllMocks();
  ops.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  getUserMock.mockResolvedValue({ data: { user: { id: USER } }, error: null });
  getMock.mockImplementation((_file: string, key: string) => {
    if (key === "runs.max_active_per_creator") return MAX_ACTIVE;
    if (key === "runs.max_request_chars") return MAX_CHARS;
    if (key === "runs.max_answer_chars") return 654; // TEST ONLY
    throw new Error(`unexpected key ${key}`);
  });
  adminRpcMock.mockResolvedValue({ data: { run_id: RUN }, error: null });
});

describe("startRun", () => {
  it("starts a run and passes the session user id and both loader limits", async () => {
    const result = await startRun("TEST ONLY request", "scientist");
    expect(result).toEqual({ status: "started", runId: RUN });
    expect(adminRpcMock).toHaveBeenCalledWith("start_run", {
      p_creator_id: USER,
      p_request_text: "TEST ONLY request",
      p_creator_role: "scientist",
      p_max_active: MAX_ACTIVE,
      p_max_chars: MAX_CHARS,
    });
    expect(getMock).toHaveBeenCalledWith(
      "runtime",
      "runs.max_active_per_creator",
    );
    expect(getMock).toHaveBeenCalledWith("runtime", "runs.max_request_chars");
  });

  it("ignores a creator id smuggled in the input", async () => {
    const other = "99999999-9999-9999-9999-999999999999";
    // @ts-expect-error TEST ONLY: extra argument carrying another id
    await startRun("TEST ONLY request", "business", other);
    const args = adminRpcMock.mock.calls[0][1] as { p_creator_id: string };
    expect(args.p_creator_id).toBe(USER);
  });

  it.each([
    ["empty", "measure.validation_empty", undefined],
    ["invalid_role", "measure.validation_empty", undefined],
    ["too_long", "pipeline_run.start_refused_too_long", MAX_CHARS],
    ["active_limit", "pipeline_run.start_refused_active_limit", MAX_ACTIVE],
  ])("maps refusal %s to %s", async (refusal, key, limit) => {
    adminRpcMock.mockResolvedValue({ data: { refusal }, error: null });
    const result = await startRun("TEST ONLY request", "scientist");
    const expected =
      limit === undefined
        ? `TEST ONLY ${key}`
        : `TEST ONLY ${key} {"limit":${limit}}`;
    expect(result).toEqual({ status: "refused", message: expected });
  });

  it("maps an RPC error to pipeline_run.start_error", async () => {
    adminRpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await startRun("TEST ONLY request", "scientist")).toEqual({
      status: "refused",
      message: "TEST ONLY pipeline_run.start_error",
    });
  });

  it("refuses with no RPC call when there is no session", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    const result = await startRun("TEST ONLY request", "scientist");
    expect(result.status).toBe("refused");
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it.each(["runs.max_active_per_creator", "runs.max_request_chars"])(
    "returns errors.page_config naming %s with no RPC call when it is null",
    async (nullKey) => {
      getMock.mockImplementation((_file: string, key: string) => {
        if (key === nullKey) {
          throw new ConfigError(key, "unset", `'${key}' has not been set`);
        }
        return 5;
      });
      const result = await startRun("TEST ONLY request", "scientist");
      expect(result).toEqual({
        status: "refused",
        message: `TEST ONLY errors.page_config {"key":"${nullKey}"}`,
      });
      expect(adminRpcMock).not.toHaveBeenCalled();
    },
  );
});

describe("cancelRun", () => {
  /** Programs the three queries cancelRun may issue. */
  function program(opts: {
    ended: unknown[];
    found: { status: string } | null;
  }) {
    resolveQuery = (op) => {
      const names = op.calls.map(([n]) => n);
      if (op.table === "pipeline_runs" && names.includes("update")) {
        return { data: opts.ended, error: null };
      }
      if (op.table === "pipeline_runs")
        return { data: opts.found, error: null };
      return { data: null, error: null };
    };
  }
  const confirmed = {
    status: "cancelled",
    message: "TEST ONLY pipeline_run.cancel_confirmed",
  };

  it.each(["queued", "awaiting_input"])(
    "cancels an own %s run with one conditional update",
    async () => {
      program({ ended: [{ id: RUN }], found: null });
      expect(await cancelRun(RUN)).toEqual(confirmed);
      expect(ops).toHaveLength(1);
      const calls = ops[0].calls;
      expect(calls).toContainEqual(["eq", ["creator_id", USER]]);
      expect(calls).toContainEqual([
        "in",
        ["status", ["queued", "awaiting_input"]],
      ]);
      const update = calls.find(([n]) => n === "update")![1][0] as Record<
        string,
        unknown
      >;
      expect(update.status).toBe("cancelled");
      expect(typeof update.finished_at).toBe("string");
    },
  );

  it("records a cancel request for an own running run", async () => {
    program({ ended: [], found: { status: "running" } });
    expect(await cancelRun(RUN)).toEqual(confirmed);
    const flag = ops.find((o) => o.table === "worker_state")!;
    expect(flag.calls).toContainEqual(["update", [{ cancel_requested: true }]]);
    expect(flag.calls).toContainEqual(["eq", ["run_id", RUN]]);
  });

  it.each(["succeeded", "failed", "cancelled"])(
    "refuses a terminal %s run and writes nothing further",
    async (status) => {
      program({ ended: [], found: { status } });
      expect(await cancelRun(RUN)).toEqual({
        status: "refused",
        message: "TEST ONLY pipeline_run.cancel_refused",
      });
      expect(ops.some((o) => o.table === "worker_state")).toBe(false);
    },
  );

  it("returns not_found for an unknown or another Creator's id, alike", async () => {
    program({ ended: [], found: null });
    const unknown = await cancelRun("33333333-3333-3333-3333-333333333333");
    const foreign = await cancelRun(RUN);
    expect(unknown).toEqual({ status: "not_found" });
    expect(foreign).toEqual(unknown);
    // Every lookup is scoped to the session user.
    for (const op of ops)
      expect(op.calls).toContainEqual(["eq", ["creator_id", USER]]);
    expect(ops.some((o) => o.table === "worker_state")).toBe(false);
  });

  it("returns not_found with no query when there is no session", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    program({ ended: [], found: null });
    expect(await cancelRun(RUN)).toEqual({ status: "not_found" });
    expect(ops).toHaveLength(0);
  });
});

describe("answerInterrupt", () => {
  const IID = "44444444-4444-4444-4444-444444444444";

  it("calls answer_interrupt through the session client and maps success", async () => {
    sessionRpcMock.mockResolvedValue({
      data: { result: "answered" },
      error: null,
    });
    expect(await answerInterrupt(IID, { choice: "a" })).toEqual({
      status: "answered",
    });
    expect(sessionRpcMock).toHaveBeenCalledWith("answer_interrupt", {
      p_interrupt_id: IID,
      p_answer: { choice: "a" },
      p_max_answer_chars: 654, // TEST ONLY
    });
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("maps answer_refused_invalid_option", async () => {
    sessionRpcMock.mockResolvedValue({
      data: { refusal: "answer_refused_invalid_option" },
      error: null,
    });
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: "TEST ONLY pipeline_run.answer_refused_invalid_option",
    });
  });

  it("maps answer_refused_not_awaiting", async () => {
    sessionRpcMock.mockResolvedValue({
      data: { refusal: "answer_refused_not_awaiting" },
      error: null,
    });
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: "TEST ONLY pipeline_run.answer_refused_not_awaiting",
    });
  });

  it("maps an RPC error to answer_error and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sessionRpcMock.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: "TEST ONLY pipeline_run.answer_error",
    });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("returns errors.page_config naming runs.max_answer_chars and calls no RPC when the limit is null", async () => {
    getMock.mockImplementation((_file: string, key: string) => {
      throw new ConfigError(key, "unset", `'${key}' has not been set`);
    });
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: 'TEST ONLY errors.page_config {"key":"runs.max_answer_chars"}',
    });
    expect(getMock).toHaveBeenCalledWith("runtime", "runs.max_answer_chars");
    expect(sessionRpcMock).not.toHaveBeenCalled();
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("passes the exact limit read from the loader as p_max_answer_chars", async () => {
    const limit = 1234; // TEST ONLY
    getMock.mockImplementation((_file: string, key: string) => {
      if (key === "runs.max_answer_chars") return limit;
      throw new Error(`unexpected key ${key}`);
    });
    sessionRpcMock.mockResolvedValue({
      data: { result: "answered" },
      error: null,
    });
    await answerInterrupt(IID, "x");
    expect(sessionRpcMock).toHaveBeenCalledWith("answer_interrupt", {
      p_interrupt_id: IID,
      p_answer: "x",
      p_max_answer_chars: limit,
    });
  });

  it("maps answer_refused_too_long to its copy key filled with {limit}", async () => {
    const limit = 1234; // TEST ONLY
    getMock.mockImplementation((_file: string, key: string) => {
      if (key === "runs.max_answer_chars") return limit;
      throw new Error(`unexpected key ${key}`);
    });
    sessionRpcMock.mockResolvedValue({
      data: { refusal: "answer_refused_too_long" },
      error: null,
    });
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: `TEST ONLY pipeline_run.answer_refused_too_long {"limit":${limit}}`,
    });
  });

  it("maps a thrown transport error to answer_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sessionRpcMock.mockRejectedValue(new Error("network"));
    expect(await answerInterrupt(IID, "x")).toEqual({
      status: "refused",
      message: "TEST ONLY pipeline_run.answer_error",
    });
    log.mockRestore();
  });
});
