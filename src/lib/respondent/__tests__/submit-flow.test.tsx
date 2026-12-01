/**
 * Respondent submit flow and action (ui-shell Requirements 8.7, 8.9, 8.10,
 * 9.1-9.22, 14). Feature: ui-shell.
 *
 * `server-only` is mocked to an empty module. Config comes from a temp
 * `APP_CONFIG_DIR`: the committed copy text, plus a procedure file whose tier
 * values are TEST ONLY (the real `tier2_min` and `tier3_min` are null). The
 * Supabase clients are fakes that record each `rpc` call.
 */
import type { ReactElement } from "react";
import YAML from "yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigError } from "@/lib/config";
import type { ResultViewProps } from "@/components/organisms/ResultView";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import { performSubmit, type RpcClient, type SubmitDeps } from "../submit-flow";

vi.mock("server-only", () => ({}));

const headersSpy = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: headersSpy }));

const sessionRpc = vi.hoisted(() => vi.fn());
const serviceRpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: sessionRpc }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createClient: () => ({ rpc: serviceRpc }),
}));

// TEST ONLY tier boundaries.
const TEST_TIER2_MIN = 3;
const TEST_TIER3_MIN = 10;

const temp = useTempDirs();

type Rpc = RpcClient["rpc"];
type RpcResult = Awaited<ReturnType<Rpc>>;
type Call = { fn: string; args: Record<string, unknown> };

function useConfig(tier2: number | null, tier3: number | null): void {
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as {
    feedback_tiers: Record<string, unknown>;
  };
  procedure.feedback_tiers.tier2_min = tier2;
  procedure.feedback_tiers.tier3_min = tier3;
  const copyData: unknown = YAML.parse(readCommittedConfigText("copy"));
  vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ procedure, copy: copyData }));
}

const ok = (data: unknown): RpcResult => ({ data, error: null });
const fail = (message: string): RpcResult => ({ data: null, error: { message } });

type Script = {
  resolve?: RpcResult;
  submit?: RpcResult;
  feedback?: RpcResult | Error;
};

function makeDeps(script: Script): { deps: SubmitDeps; session: Call[]; service: Call[] } {
  const session: Call[] = [];
  const service: Call[] = [];
  const sessionClient: RpcClient = {
    rpc: (fn, args) => {
      session.push({ fn, args: args as Record<string, unknown> });
      if (fn === "resolve_share_link") return Promise.resolve(script.resolve ?? ok([]));
      if (fn === "submit_response") return Promise.resolve(script.submit ?? ok({ status: "ok" }));
      throw new Error(`unexpected session rpc ${fn}`);
    },
  };
  const serviceClient: RpcClient = {
    rpc: (fn, args) => {
      service.push({ fn, args: args as Record<string, unknown> });
      const fb = script.feedback;
      if (fb instanceof Error) return Promise.reject(fb);
      return Promise.resolve(fb ?? fail("no feedback scripted"));
    },
  };
  return { deps: { sessionClient: () => sessionClient, serviceClient: () => serviceClient }, session, service };
}

function feedback(total: number, extra: Record<string, unknown> = {}): RpcResult {
  return ok({
    total_response_count: total,
    comparison_count: total - 1,
    percentiles: null,
    share_token_usable: true,
    catalog_link_token: null,
    ...extra,
  });
}

const linkRow = (names: string[]): RpcResult => ok([{ dimension_names: names }]);

function bodyOf(outcome: Awaited<ReturnType<typeof performSubmit>>): ResultViewProps["body"] {
  if (outcome.status !== "ok") throw new Error(`expected ok, got ${outcome.status}`);
  return (outcome.result as ReactElement<ResultViewProps>).props.body;
}

const answers = { i1: 1, i2: 3 };

beforeEach(() => {
  useConfig(TEST_TIER2_MIN, TEST_TIER3_MIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("performSubmit: arguments and error mapping", () => {
  it("sends p_user_agent null and whole-second completion time", async () => {
    const { deps, session } = makeDeps({ resolve: linkRow(["A"]), submit: ok({ status: "ok", dimension_scores: { A: 2 } }), feedback: feedback(1) });
    await performSubmit(deps, "tok", answers, 1000, 6500);
    const submit = session.find((c) => c.fn === "submit_response");
    expect(submit?.args).toEqual({
      p_token: "tok",
      p_answers: answers,
      p_completion_time: 5,
      p_user_agent: null,
    });
  });

  it("maps 'share link is not available' to unavailable and stores nothing more", async () => {
    const { deps, service } = makeDeps({ submit: fail("share link is not available") });
    await expect(performSubmit(deps, "tok", answers, 0, 1000)).resolves.toEqual({ status: "unavailable" });
    expect(service).toHaveLength(0);
  });

  it("maps 'invalid submission:' errors to invalid", async () => {
    const { deps, service } = makeDeps({ submit: fail("invalid submission: item i9 is not in the scale") });
    await expect(performSubmit(deps, "tok", answers, 0, 1000)).resolves.toEqual({ status: "invalid" });
    expect(service).toHaveLength(0);
  });

  it("propagates any other error", async () => {
    const { deps } = makeDeps({ submit: fail("permission denied for function submit_response") });
    await expect(performSubmit(deps, "tok", answers, 0, 1000)).rejects.toThrow(
      "permission denied for function submit_response",
    );
  });

  it("does not map a message that only contains the unavailable text", async () => {
    const { deps } = makeDeps({ submit: fail("xx share link is not available") });
    await expect(performSubmit(deps, "tok", answers, 0, 1000)).rejects.toThrow("xx share link is not available");
  });
});

describe("performSubmit: config stops the run", () => {
  it("null tier2_min throws ConfigError naming the key before any RPC", async () => {
    useConfig(null, TEST_TIER3_MIN);
    const { deps, session, service } = makeDeps({ submit: ok({ status: "ok" }) });
    const error: unknown = await performSubmit(deps, "tok", answers, 0, 1000).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain("feedback_tiers.tier2_min");
    expect(session).toHaveLength(0);
    expect(service).toHaveLength(0);
  });

  it("null tier3_min throws ConfigError before submit_response", async () => {
    useConfig(TEST_TIER2_MIN, null);
    const { deps, session } = makeDeps({});
    const error: unknown = await performSubmit(deps, "tok", answers, 0, 1000).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain("feedback_tiers.tier3_min");
    expect(session.some((c) => c.fn === "submit_response")).toBe(false);
  });
});

describe("performSubmit: respondent_feedback call", () => {
  it("passes the exact returned dimension_scores and p_min_n = tier2_min", async () => {
    const scores = { Alpha: 3.25, Beta: 1.5 };
    const { deps, service } = makeDeps({
      resolve: linkRow(["Alpha", "Beta"]),
      submit: ok({ status: "ok", dimension_scores: scores }),
      feedback: feedback(1),
    });
    await performSubmit(deps, "tok", answers, 0, 1000);
    expect(service).toEqual([
      { fn: "respondent_feedback", args: { p_token: "tok", p_scores: scores, p_min_n: TEST_TIER2_MIN } },
    ]);
  });

  it("sends {} scores when the scale hides results, and shows the hidden body", async () => {
    const { deps, service } = makeDeps({
      resolve: linkRow(["Alpha"]),
      submit: ok({ status: "ok" }),
      feedback: feedback(4),
    });
    const outcome = await performSubmit(deps, "tok", answers, 0, 1000);
    expect(service[0]?.args.p_scores).toEqual({});
    const body = bodyOf(outcome);
    expect(body.kind).toBe("hidden");
    if (body.kind === "hidden") {
      expect(body.normsProgress).toMatchObject({ count: 4, target: TEST_TIER3_MIN });
    }
  });

  it.each([
    ["error", fail("boom")],
    ["null data", ok(null)],
    ["malformed data", ok({ total_response_count: "x" })],
  ])("feedback %s gives the saved_error body", async (_name, feedbackResult) => {
    const { deps } = makeDeps({
      resolve: linkRow(["A"]),
      submit: ok({ status: "ok", dimension_scores: { A: 2 } }),
      feedback: feedbackResult,
    });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    expect(body).toEqual({
      kind: "feedback_error",
      savedError: "Your answers were saved. We could not load your feedback.",
    });
  });

  it("a rejected service call also gives the saved_error body", async () => {
    const { deps } = makeDeps({
      resolve: linkRow(["A"]),
      submit: ok({ status: "ok", dimension_scores: { A: 2 } }),
      feedback: new Error("network down"),
    });
    expect(bodyOf(await performSubmit(deps, "tok", answers, 0, 1000)).kind).toBe("feedback_error");
  });
});

describe("performSubmit: tiers", () => {
  const scores = { Beta: 1.5, Alpha: 3.25 };
  const submit = ok({ status: "ok", dimension_scores: scores });

  it("tier 1 shows own means in dimension_names order", async () => {
    const { deps } = makeDeps({ resolve: linkRow(["Alpha", "Beta"]), submit, feedback: feedback(TEST_TIER2_MIN) });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    expect(body.kind).toBe("scores");
    if (body.kind !== "scores") return;
    expect(body.sections.map((s) => [s.dimensionName, s.tier])).toEqual([["Alpha", 1], ["Beta", 1]]);
    expect(body.sections[0]).toMatchObject({ ownMean: 3.25 });
    expect(body.sections[1]).toMatchObject({ ownMean: 1.5 });
    expect(body.normsProgress).toMatchObject({ count: TEST_TIER2_MIN, target: TEST_TIER3_MIN });
  });

  it("tier 2 shows percentiles with the comparison count", async () => {
    const { deps } = makeDeps({
      resolve: linkRow(["Alpha", "Beta"]),
      submit,
      feedback: feedback(TEST_TIER2_MIN + 1, { percentiles: { Alpha: 80, Beta: 20 } }),
    });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    if (body.kind !== "scores") throw new Error("expected scores");
    expect(body.sections.map((s) => s.tier)).toEqual([2, 2]);
    expect(body.sections[0]).toMatchObject({ dimensionName: "Alpha", percentile: 80, comparisonCount: TEST_TIER2_MIN });
    expect(body.sections[1]).toMatchObject({ dimensionName: "Beta", percentile: 20 });
  });

  it("tier 3 starts at tier3_min comparisons", async () => {
    const { deps } = makeDeps({
      resolve: linkRow(["Alpha", "Beta"]),
      submit,
      feedback: feedback(TEST_TIER3_MIN + 1, { percentiles: { Alpha: 55, Beta: 0 } }),
    });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    if (body.kind !== "scores") throw new Error("expected scores");
    expect(body.sections.map((s) => s.tier)).toEqual([3, 3]);
    expect(body.sections[1]).toMatchObject({ percentile: 0, comparisonCount: TEST_TIER3_MIN });
  });

  it("tier 2 with a missing percentile gives the saved_error body", async () => {
    const { deps } = makeDeps({
      resolve: linkRow(["Alpha", "Beta"]),
      submit,
      feedback: feedback(TEST_TIER2_MIN + 1, { percentiles: { Alpha: 80 } }),
    });
    expect(bodyOf(await performSubmit(deps, "tok", answers, 0, 1000)).kind).toBe("feedback_error");
  });

  it("keeps a dimension named __proto__ in scores, p_scores and percentiles", async () => {
    const protoScores = JSON.parse('{"__proto__": 2.5, "Alpha": 4}') as Record<string, number>;
    const protoPercentiles = JSON.parse('{"__proto__": 70, "Alpha": 10}') as Record<string, number>;
    const { deps, service } = makeDeps({
      resolve: linkRow(["__proto__", "Alpha"]),
      submit: ok({ status: "ok", dimension_scores: protoScores }),
      feedback: feedback(TEST_TIER2_MIN + 1, { percentiles: protoPercentiles }),
    });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    const sent = service[0]?.args.p_scores as Record<string, number>;
    expect(Object.hasOwn(sent, "__proto__")).toBe(true);
    expect(sent["__proto__"]).toBe(2.5);
    if (body.kind !== "scores") throw new Error("expected scores");
    expect(body.sections.map((s) => s.dimensionName)).toEqual(["__proto__", "Alpha"]);
    expect(body.sections[0]).toMatchObject({ percentile: 70 });
    expect(body.sections[1]).toMatchObject({ percentile: 10 });
  });

  it("puts dimensions missing from dimension_names after the named ones", async () => {
    const { deps } = makeDeps({ resolve: linkRow(["Beta"]), submit, feedback: feedback(1) });
    const body = bodyOf(await performSubmit(deps, "tok", answers, 0, 1000));
    if (body.kind !== "scores") throw new Error("expected scores");
    expect(body.sections.map((s) => s.dimensionName)).toEqual(["Beta", "Alpha"]);
  });
});

describe("performSubmit: share token", () => {
  const submit = ok({ status: "ok", dimension_scores: { A: 2 } });
  const base = { resolve: linkRow(["A"]), submit };

  async function shareOf(fb: RpcResult, token = "tok") {
    const { deps } = makeDeps({ ...base, feedback: fb });
    const body = bodyOf(await performSubmit(deps, token, answers, 0, 1000));
    if (body.kind === "feedback_error") throw new Error("unexpected feedback_error");
    return body.share;
  }

  it("uses the own token when it is usable", async () => {
    expect((await shareOf(feedback(1, { share_token_usable: true, catalog_link_token: "cat" })))?.url).toBe("/s/tok");
  });

  it("encodes the own token in the URL", async () => {
    expect((await shareOf(feedback(1), "a b/c"))?.url).toBe("/s/a%20b%2Fc");
  });

  it("falls back to the catalog link token", async () => {
    expect((await shareOf(feedback(1, { share_token_usable: false, catalog_link_token: "cat" })))?.url).toBe("/s/cat");
  });

  it("hides the share control when neither token is usable", async () => {
    expect(await shareOf(feedback(1, { share_token_usable: false, catalog_link_token: null }))).toBeNull();
  });
});

describe("submitResponse action", () => {
  it("sends p_user_agent null although the request carries a user-agent header", async () => {
    headersSpy.mockResolvedValue(new Headers({ "user-agent": "TEST ONLY agent/1.0" }));
    sessionRpc.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === "resolve_share_link"
          ? linkRow(["A"])
          : ok({ status: "ok", dimension_scores: { A: 2 } }),
      ),
    );
    serviceRpc.mockResolvedValue(feedback(1));
    const { submitResponse } = await import("@/app/actions/submit");

    const outcome = await submitResponse("tok", answers, 0, 2000);

    expect(outcome.status).toBe("ok");
    expect(sessionRpc).toHaveBeenCalledWith("submit_response", {
      p_token: "tok",
      p_answers: answers,
      p_completion_time: 2,
      p_user_agent: null,
    });
    expect(headersSpy).not.toHaveBeenCalled();
  });

  it("maps the two submit errors through the Session_Client", async () => {
    const { submitResponse } = await import("@/app/actions/submit");
    sessionRpc.mockImplementation((fn: string) =>
      Promise.resolve(fn === "resolve_share_link" ? linkRow(["A"]) : fail("share link is not available")),
    );
    await expect(submitResponse("tok", answers, 0, 1000)).resolves.toEqual({ status: "unavailable" });
    sessionRpc.mockImplementation((fn: string) =>
      Promise.resolve(fn === "resolve_share_link" ? linkRow(["A"]) : fail("invalid submission: bad")),
    );
    await expect(submitResponse("tok", answers, 0, 1000)).resolves.toEqual({ status: "invalid" });
    expect(serviceRpc).not.toHaveBeenCalled();
  });
});
