/**
 * Unit tests for the orchestrator branches (pipeline-skeleton, task 6.7).
 *
 * Stages are replaced by fakes with `z.unknown()` schemas, so no copy text is
 * read. Every config value is TEST ONLY and lives in a temporary copy of the
 * committed config directory; no committed file is modified.
 */
import fs from "node:fs";

import YAML from "yaml";
import { z } from "zod";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { ConfigError } from "@/lib/config/errors";
import { clearConfigCache } from "@/lib/config/loader";
import {
  configFilePath,
  copyCommittedConfig,
  removeDir,
} from "@/lib/config/__tests__/fixtures";

import {
  isTransientProviderError,
  runClaimedRun,
  timeoutKeyFor,
  type AppendConfigSnapshotParams,
  type ClaimedRun,
  type EndAttemptParams,
  type FinishRunParams,
  type OpenInterruptParams,
  type StageRunners,
  type StartAttemptParams,
  type WriteResult,
} from "../orchestrator";
import { NonRetryableStageFailure } from "../outcomes";
import type {
  EarlyEndOutcome,
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState, type ResumeState } from "../resume-state";
import { endEarlyVariant } from "../stages/test-variants";

const originals = { ...STAGE_REGISTRY };
const registry = STAGE_REGISTRY as unknown as Record<
  StageName,
  StageImplementation
>;

const dirs: string[] = [];

afterEach(() => {
  Object.assign(registry, originals);
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});
afterAll(() => {
  Object.assign(registry, originals);
});

interface ConfigValues {
  maxAttempts?: number | null;
  retryBackoffSeconds?: number | null;
  timeoutSeconds?: number | null;
  literatureTimeoutSeconds?: number | null;
  itemWriterTimeoutSeconds?: number | null;
  languageReviewerTimeoutSeconds?: number | null;
  contentPanelTimeoutSeconds?: number | null;
  structuralScreeningTimeoutSeconds?: number | null;
  simulationTimeoutSeconds?: number | null;
  panel?: number | null;
  scientist?: number | null;
  business?: number | null;
}

/** Temp config dir with TEST ONLY values (all defaults are TEST ONLY). */
function makeConfigDir(v: ConfigValues = {}): string {
  const pick = <T>(x: T | undefined, d: T): T => (x === undefined ? d : x);
  const dir = copyCommittedConfig();
  dirs.push(dir);
  const edit = (
    file: "procedure" | "runtime",
    sets: Array<[string[], number | null]>,
  ) => {
    const p = configFilePath(dir, file);
    const doc = YAML.parseDocument(fs.readFileSync(p, "utf8"));
    for (const [keyPath, value] of sets) doc.setIn(keyPath, value);
    fs.writeFileSync(p, String(doc), "utf8");
  };
  edit("procedure", [
    [["content_panel", "max_revision_rounds"], pick(v.panel, 2)],
    [["rewrite", "max_rounds_scientist"], pick(v.scientist, 2)],
    [["rewrite", "max_rounds_business"], pick(v.business, 2)],
  ]);
  edit("runtime", [
    [["stages", "max_attempts"], pick(v.maxAttempts, 3)],
    [
      ["stages", "retry_backoff_seconds"],
      pick(v.retryBackoffSeconds, 5), // TEST ONLY
    ],
    [["stages", "attempt_timeout_seconds"], pick(v.timeoutSeconds, 60)],
    [
      ["stages", "literature_attempt_timeout_seconds"],
      pick(v.literatureTimeoutSeconds, 60), // TEST ONLY
    ],
    [
      ["stages", "item_writer_attempt_timeout_seconds"],
      pick(v.itemWriterTimeoutSeconds, 60), // TEST ONLY
    ],
    [
      ["stages", "language_reviewer_attempt_timeout_seconds"],
      pick(v.languageReviewerTimeoutSeconds, 60), // TEST ONLY
    ],
    [
      ["stages", "content_panel_attempt_timeout_seconds"],
      pick(v.contentPanelTimeoutSeconds, 60), // TEST ONLY
    ],
    [
      ["stages", "structural_screening_attempt_timeout_seconds"],
      pick(v.structuralScreeningTimeoutSeconds, 60), // TEST ONLY
    ],
    [
      ["stages", "simulation_attempt_timeout_seconds"],
      pick(v.simulationTimeoutSeconds, 60), // TEST ONLY
    ],
  ]);
  return dir;
}

type Behaviour = (ctx: StageContext, call: number) => Promise<StageOutcome>;

/** Installs fake stages; `overrides` replaces the behaviour of single slots. */
function installFakes(
  overrides: Partial<Record<StageName, Behaviour>> = {},
): Record<StageName, number> {
  const calls = {} as Record<StageName, number>;
  for (const name of STAGE_ORDER) {
    calls[name] = 0;
    registry[name] = {
      name,
      inputSchema: z.unknown(),
      outputSchema: z.unknown(),
      modelKey: null,
      isStub: true,
      async run(ctx) {
        calls[name] += 1;
        const fn = overrides[name];
        return fn ? fn(ctx, calls[name]) : { kind: "completed", output: {} };
      },
    };
  }
  return calls;
}

interface Rec {
  log: string[];
  starts: StartAttemptParams[];
  ends: EndAttemptParams[];
  finishes: FinishRunParams[];
  interrupts: OpenInterruptParams[];
  snapshots: AppendConfigSnapshotParams[];
  deps: StageRunners;
}

function recorder(
  opts: {
    lost?: string;
    cancel?: (callIndex: number) => boolean;
  } = {},
): Rec {
  const r = {
    log: [] as string[],
    starts: [] as StartAttemptParams[],
    ends: [] as EndAttemptParams[],
    finishes: [] as FinishRunParams[],
    interrupts: [] as OpenInterruptParams[],
    snapshots: [] as AppendConfigSnapshotParams[],
  } as Rec;
  let n = 0;
  let cancelCalls = 0;
  const write = (name: string): WriteResult => {
    r.log.push(name);
    return opts.lost === name ? "lost_run" : "applied";
  };
  r.deps = {
    async startAttempt(p) {
      r.starts.push(p);
      if (write("startAttempt") === "lost_run") return { result: "lost_run" };
      return { result: "applied", attemptId: `attempt-${n++}` };
    },
    async endAttempt(p) {
      r.ends.push(p);
      return write("endAttempt");
    },
    async openInterrupt(p) {
      r.interrupts.push(p);
      return write("openInterrupt");
    },
    async abandonRun() {
      return write("abandonRun");
    },
    async finishRun(p) {
      r.finishes.push(p);
      return write("finishRun");
    },
    async appendConfigSnapshot(p) {
      r.snapshots.push(p);
      return write("appendConfigSnapshot");
    },
    async heartbeat() {
      return "applied";
    },
    async readCancelRequested() {
      r.log.push("readCancelRequested");
      return opts.cancel ? opts.cancel(cancelCalls++) : false;
    },
  };
  return r;
}

function makeRun(
  dir: string,
  patch: Partial<ClaimedRun> = {},
  role: "scientist" | "business" = "scientist",
): ClaimedRun {
  return {
    runId: "TEST ONLY run",
    creatorRole: role,
    resumeState: initialResumeState("TEST ONLY request", role),
    pendingInterrupt: null,
    attemptHistory: [],
    recordedValues: [],
    claimHashes: null,
    configOptions: { configDir: dir },
    ...patch,
  };
}

function resumeAt(stage: StageName, patch: Partial<ResumeState> = {}) {
  return {
    ...initialResumeState("TEST ONLY request", "scientist"),
    nextStage: stage,
    stageInput: {},
    ...patch,
  } as ResumeState;
}

async function go(
  run: ClaimedRun,
  rec: Rec,
  signal: AbortSignal = new AbortController().signal,
) {
  clearConfigCache();
  await runClaimedRun(run, rec.deps, signal);
}

const SECRET_MESSAGE = "TEST ONLY raw message 7f3a";

function expectNoLeak(reason: unknown) {
  const text = JSON.stringify(reason);
  expect(text).not.toContain(SECRET_MESSAGE);
  expect(text).not.toMatch(/\bat\s+\S+\s+\(|\.ts:\d+|\.js:\d+|node_modules/);
  expect(text).not.toContain("Error:");
}

describe("config errors", () => {
  it("a ConfigError from a stage fails the run without retry", async () => {
    const calls = installFakes({
      literature: async () => {
        throw new ConfigError(
          "content_panel.i_cvi_threshold",
          "unset",
          `${SECRET_MESSAGE} unset`,
          "C:\\some\\dir\\psychometric-procedure.yaml",
        );
      },
    });
    const rec = recorder();
    const run = makeRun(makeConfigDir(), {
      resumeState: resumeAt("literature"),
    });
    await go(run, rec);

    expect(calls.literature).toBe(1);
    expect(rec.starts).toHaveLength(1);
    expect(rec.ends).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    const f = rec.finishes[0];
    expect(f.status).toBe("failed");
    expect(f.attemptStatus).toBe("failed");
    expect(f.failureReason).toEqual({
      code: "config_error",
      copy_key: "pipeline_run.failed_config",
      stage: "literature",
      config_file: "psychometric-procedure.yaml",
      config_key: "content_panel.i_cvi_threshold",
    });
    expectNoLeak(f.failureReason);
  });

  it("a null stages.max_attempts fails with ConfigError naming the key and bare file", async () => {
    installFakes();
    const rec = recorder();
    const run = makeRun(makeConfigDir({ maxAttempts: null }));
    await go(run, rec);

    expect(rec.starts).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "config_error",
      copy_key: "pipeline_run.failed_config",
      stage: "interviewer",
      config_file: "pipeline-runtime.yaml",
      config_key: "stages.max_attempts",
    });
  });

  const boundCases: Array<
    [
      string,
      ConfigValues,
      StageName,
      "panel_revision" | "too_few_items",
      "scientist" | "business",
      string,
    ]
  > = [
    [
      "panel",
      { panel: null },
      "content_panel",
      "panel_revision",
      "scientist",
      "content_panel.max_revision_rounds",
    ],
    [
      "scientist rewrite",
      { scientist: null },
      "structural_screening",
      "too_few_items",
      "scientist",
      "rewrite.max_rounds_scientist",
    ],
    [
      "business rewrite",
      { business: null },
      "simulation",
      "too_few_items",
      "business",
      "rewrite.max_rounds_business",
    ],
  ];

  it.each(boundCases)(
    "a null Loop_Bound (%s) fails with ConfigError",
    async (_label, values, stage, reason, role, key) => {
      installFakes({ [stage]: async () => ({ kind: "loop_back", reason }) });
      const rec = recorder();
      const run = makeRun(
        makeConfigDir(values),
        { resumeState: resumeAt(stage) },
        role,
      );
      await go(run, rec);

      expect(rec.finishes).toHaveLength(1);
      expect(rec.finishes[0].status).toBe("failed");
      expect(rec.finishes[0].failureReason).toEqual({
        code: "config_error",
        copy_key: "pipeline_run.failed_config",
        stage,
        config_file: "psychometric-procedure.yaml",
        config_key: key,
      });
      expect(rec.ends.filter((e) => e.status === "looped_back")).toHaveLength(
        0,
      );
    },
  );
});

describe("retries and timeout", () => {
  it("retries a Retryable_Error up to max_attempts, then attempts_exhausted", async () => {
    const calls = installFakes({
      literature: async () => {
        throw new Error(SECRET_MESSAGE);
      },
    });
    const rec = recorder();
    const run = makeRun(makeConfigDir({ maxAttempts: 3 }), {
      resumeState: resumeAt("literature"),
    });
    await go(run, rec);

    expect(calls.literature).toBe(3);
    expect(rec.starts.map((s) => s.attempt)).toEqual([1, 2, 3]);
    expect(rec.ends.filter((e) => e.status === "failed")).toHaveLength(3);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "attempts_exhausted",
      copy_key: "pipeline_run.failed_attempts",
      stage: "literature",
    });
    expectNoLeak(rec.finishes[0].failureReason);
  });

  it("a stage over the timeout fails as retryable naming the stage and key", async () => {
    installFakes({
      reporter: () => new Promise<StageOutcome>(() => {}),
    });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({ maxAttempts: 1, timeoutSeconds: 0.01 }),
      {
        resumeState: resumeAt("reporter"),
      },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].status).toBe("failed");
    expect(rec.ends[0].errorMessage).toContain("reporter");
    expect(rec.ends[0].errorMessage).toContain(
      "stages.attempt_timeout_seconds",
    );
    expect(rec.finishes[0].failureReason?.code).toBe("attempts_exhausted");
    expect(rec.finishes[0].failureReason?.stage).toBe("reporter");
  });
});

describe("per-stage timeout key", () => {
  it("timeoutKeyFor chooses a per-stage key only for its own stage", () => {
    expect(STAGE_ORDER).toHaveLength(8);
    const own: Partial<Record<StageName, string>> = {
      literature: "stages.literature_attempt_timeout_seconds",
      item_writer: "stages.item_writer_attempt_timeout_seconds",
      language_reviewer: "stages.language_reviewer_attempt_timeout_seconds",
      content_panel: "stages.content_panel_attempt_timeout_seconds",
      structural_screening:
        "stages.structural_screening_attempt_timeout_seconds",
      simulation: "stages.simulation_attempt_timeout_seconds",
    };
    for (const stage of STAGE_ORDER) {
      expect(timeoutKeyFor(stage)).toBe(
        own[stage] ?? "stages.attempt_timeout_seconds",
      );
    }
  });

  it.each([
    ["item_writer", "itemWriterTimeoutSeconds"],
    ["language_reviewer", "languageReviewerTimeoutSeconds"],
    ["content_panel", "contentPanelTimeoutSeconds"],
  ] as const)(
    "a null %s timeout starts no attempt and names the key",
    async (stage, field) => {
      const calls = installFakes();
      const rec = recorder();
      const run = makeRun(makeConfigDir({ [field]: null }), {
        resumeState: resumeAt(stage),
      });
      await go(run, rec);

      expect(calls[stage]).toBe(0);
      expect(rec.starts).toHaveLength(0);
      expect(rec.finishes[0].status).toBe("failed");
      expect(rec.finishes[0].failureReason).toMatchObject({
        code: "config_error",
        stage,
        config_file: "pipeline-runtime.yaml",
        config_key: `stages.${stage}_attempt_timeout_seconds`,
      });
    },
  );

  it.each([
    ["item_writer", "itemWriterTimeoutSeconds"],
    ["language_reviewer", "languageReviewerTimeoutSeconds"],
  ] as const)(
    "the %s timeout key applies to that stage only",
    async (stage, field) => {
      installFakes({ [stage]: () => new Promise<StageOutcome>(() => {}) });
      const rec = recorder();
      const run = makeRun(
        makeConfigDir({ maxAttempts: 1, timeoutSeconds: 60, [field]: 0.01 }),
        { resumeState: resumeAt(stage) },
      );
      await go(run, rec);
      expect(rec.ends[0].errorMessage).toContain(
        `stages.${stage}_attempt_timeout_seconds`,
      );
    },
  );

  it("a literature attempt times out with its own key", async () => {
    installFakes({ literature: () => new Promise<StageOutcome>(() => {}) });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({
        maxAttempts: 1,
        timeoutSeconds: 60,
        literatureTimeoutSeconds: 0.01,
      }),
      { resumeState: resumeAt("literature") },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].errorMessage).toContain(
      "stages.literature_attempt_timeout_seconds",
    );
  });

  it("another stage still uses stages.attempt_timeout_seconds", async () => {
    installFakes({
      reporter: () => new Promise<StageOutcome>(() => {}),
    });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({
        maxAttempts: 1,
        timeoutSeconds: 0.01,
        literatureTimeoutSeconds: 60,
      }),
      { resumeState: resumeAt("reporter") },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].errorMessage).toContain(
      "stages.attempt_timeout_seconds",
    );
    expect(rec.ends[0].errorMessage).not.toContain("literature_attempt");
  });

  it("structural_screening uses its own timeout key", async () => {
    installFakes({
      structural_screening: () => new Promise<StageOutcome>(() => {}),
    });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({
        maxAttempts: 1,
        timeoutSeconds: 60,
        structuralScreeningTimeoutSeconds: 0.01, // TEST ONLY
      }),
      { resumeState: resumeAt("structural_screening") },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].errorMessage).toContain(
      "stages.structural_screening_attempt_timeout_seconds",
    );
  });

  it("simulation uses its own timeout key", async () => {
    installFakes({ simulation: () => new Promise<StageOutcome>(() => {}) });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({
        maxAttempts: 1,
        timeoutSeconds: 60,
        simulationTimeoutSeconds: 0.01, // TEST ONLY
      }),
      { resumeState: resumeAt("simulation") },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].errorMessage).toContain(
      "stages.simulation_attempt_timeout_seconds",
    );
  });

  it("content_panel uses its own timeout key", async () => {
    installFakes({ content_panel: () => new Promise<StageOutcome>(() => {}) });
    const rec = recorder();
    const run = makeRun(
      makeConfigDir({
        maxAttempts: 1,
        timeoutSeconds: 60,
        contentPanelTimeoutSeconds: 0.01, // TEST ONLY
      }),
      { resumeState: resumeAt("content_panel") },
    );
    await go(run, rec);

    expect(rec.ends).toHaveLength(1);
    expect(rec.ends[0].errorMessage).toContain(
      "stages.content_panel_attempt_timeout_seconds",
    );
  });

  it("a null literature timeout starts no attempt and fails with config_error", async () => {
    const calls = installFakes();
    const rec = recorder();
    const run = makeRun(makeConfigDir({ literatureTimeoutSeconds: null }), {
      resumeState: resumeAt("literature"),
    });
    await go(run, rec);

    expect(calls.literature).toBe(0);
    expect(rec.starts).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "config_error",
      copy_key: "pipeline_run.failed_config",
      stage: "literature",
      config_file: "pipeline-runtime.yaml",
      config_key: "stages.literature_attempt_timeout_seconds",
    });
  });

  it("literature_incomplete fails the run once, with no retry", async () => {
    const calls = installFakes({
      literature: async () => {
        throw new NonRetryableStageFailure({
          code: "literature_incomplete",
          copyKey: "pipeline_run.failed_literature_incomplete",
          details: { literature_bound_key: "literature.max_iterations" },
          message: SECRET_MESSAGE,
        });
      },
    });
    const rec = recorder();
    await go(
      makeRun(makeConfigDir({ maxAttempts: 3 }), {
        resumeState: resumeAt("literature"),
      }),
      rec,
    );
    expect(calls.literature).toBe(1);
    expect(rec.ends).toHaveLength(0);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "literature_incomplete",
      copy_key: "pipeline_run.failed_literature_incomplete",
      stage: "literature",
      literature_bound_key: "literature.max_iterations",
    });
    expectNoLeak(rec.finishes[0].failureReason);
  });
});

describe("early end", () => {
  it("end_early finishes succeeded with the outcome and starts no later slot", async () => {
    installFakes();
    const outcome: EarlyEndOutcome = {
      code: "TEST ONLY code",
      stage: "language_reviewer",
      basis: { note: "TEST ONLY" },
    };
    registry.language_reviewer = endEarlyVariant(
      registry.language_reviewer,
      outcome,
    );
    const rec = recorder();
    await go(makeRun(makeConfigDir()), rec);

    expect(rec.starts.map((s) => s.stage)).toEqual([
      "interviewer",
      "literature",
      "item_writer",
      "language_reviewer",
    ]);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("succeeded");
    expect(rec.finishes[0].attemptStatus).toBe("ended_early");
    expect(rec.finishes[0].earlyEndOutcome).toEqual(outcome);
    expect(rec.finishes[0].failureReason).toBeNull();
  });
});

describe("invalid loop_back", () => {
  const bad: Array<[string, StageName, unknown]> = [
    [
      "from interviewer",
      "interviewer",
      { kind: "loop_back", reason: "too_few_items" },
    ],
    [
      "from item_writer",
      "item_writer",
      { kind: "loop_back", reason: "too_few_items" },
    ],
    ["with no reason", "structural_screening", { kind: "loop_back" }],
    [
      "with an unknown reason",
      "structural_screening",
      { kind: "loop_back", reason: "TEST ONLY unknown" },
    ],
    [
      "panel_revision from structural_screening",
      "structural_screening",
      { kind: "loop_back", reason: "panel_revision" },
    ],
    [
      "panel_revision from simulation",
      "simulation",
      { kind: "loop_back", reason: "panel_revision" },
    ],
  ];

  it.each(bad)("%s fails with unexpected_error", async (_l, stage, outcome) => {
    installFakes({ [stage]: async () => outcome as StageOutcome });
    const rec = recorder();
    const run = makeRun(makeConfigDir(), { resumeState: resumeAt(stage) });
    await go(run, rec);

    expect(rec.ends.filter((e) => e.status === "looped_back")).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "unexpected_error",
      copy_key: "pipeline_run.failed_generic",
      stage,
    });
    expectNoLeak(rec.finishes[0].failureReason);
  });
});

describe("cancel", () => {
  it("a Cancel_Request at the first boundary after Claim gives cancelled, no attempt", async () => {
    installFakes();
    const rec = recorder({ cancel: () => true });
    await go(makeRun(makeConfigDir()), rec);

    expect(rec.starts).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("cancelled");
    expect(rec.finishes[0].attemptId).toBeNull();
  });

  it("a Cancel_Request at a later Stage_Boundary gives cancelled with no new attempt", async () => {
    installFakes();
    const rec = recorder({ cancel: (i) => i >= 2 });
    await go(makeRun(makeConfigDir()), rec);

    expect(rec.starts.map((s) => s.stage)).toEqual([
      "interviewer",
      "literature",
    ]);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("cancelled");
    expect(rec.log.at(-1)).toBe("finishRun");
  });
});

describe("lost_run", () => {
  const cases: Array<
    [
      string,
      (dir: string) => ClaimedRun,
      Partial<Record<StageName, Behaviour>>,
      boolean,
    ]
  > = [
    [
      "appendConfigSnapshot",
      (d) => makeRun(d, { claimHashes: { a: "TEST ONLY hash" } }),
      {},
      false,
    ],
    ["startAttempt", (d) => makeRun(d), {}, false],
    ["endAttempt", (d) => makeRun(d), {}, false],
    [
      "openInterrupt",
      (d) => makeRun(d),
      {
        interviewer: async () => ({
          kind: "ask",
          question: "TEST ONLY?",
          options: null,
        }),
      },
      false,
    ],
    [
      "finishRun",
      (d) => makeRun(d, { resumeState: resumeAt("reporter") }),
      {},
      false,
    ],
    ["abandonRun", (d) => makeRun(d), {}, true],
  ];

  it.each(cases)(
    "lost_run from %s stops with no further call",
    async (name, mk, ov, aborted) => {
      installFakes(ov);
      const rec = recorder({ lost: name });
      const ac = new AbortController();
      if (aborted) ac.abort();
      await go(mk(makeConfigDir()), rec, ac.signal);

      expect(rec.log.at(-1)).toBe(name);
      expect(rec.log.filter((x) => x === name)).toHaveLength(1);
      expect(rec.finishes).toHaveLength(name === "finishRun" ? 1 : 0);
    },
  );
});

describe("failure_reason", () => {
  it("never contains a stack trace or the raw error message", async () => {
    installFakes({
      literature: async () => {
        const e = new Error(SECRET_MESSAGE);
        e.stack = `Error: ${SECRET_MESSAGE}\n    at fake (C:/x/y.ts:1:1)`;
        throw e;
      },
      item_writer: async () => ({ kind: "loop_back", reason: "too_few_items" }),
    });
    // Retry exhaustion path
    const rec = recorder();
    await go(
      makeRun(makeConfigDir({ maxAttempts: 1 }), {
        resumeState: resumeAt("literature"),
      }),
      rec,
    );
    expectNoLeak(rec.finishes[0].failureReason);

    // unexpected_error path (invalid loop_back)
    const rec2 = recorder();
    await go(
      makeRun(makeConfigDir(), { resumeState: resumeAt("item_writer") }),
      rec2,
    );
    expect(rec2.finishes[0].failureReason?.code).toBe("unexpected_error");
    expectNoLeak(rec2.finishes[0].failureReason);
  });
});

describe("resume after an ask", () => {
  it("reruns only the asking slot, with the answer", async () => {
    const answers: unknown[] = [];
    installFakes({
      interviewer: async (ctx) => {
        if (ctx.answer === undefined) {
          return { kind: "ask", question: "TEST ONLY?", options: ["yes"] };
        }
        answers.push(ctx.answer);
        return { kind: "completed", output: {} };
      },
    });
    const rec = recorder();
    const run = makeRun(makeConfigDir(), {
      resumeState: resumeAt("interviewer", {
        pendingInterruptId: "11111111-1111-4111-8111-111111111111",
      }),
      pendingInterrupt: {
        id: "11111111-1111-4111-8111-111111111111",
        options: ["yes"],
        answer: "yes",
      },
      attemptHistory: [{ stage: "interviewer", loopRound: 0, status: "asked" }],
    });
    await go(run, rec);

    expect(answers).toEqual(["yes"]);
    expect(rec.starts[0]).toMatchObject({ stage: "interviewer", attempt: 2 });
    expect(rec.starts.map((s) => s.stage)).toEqual([...STAGE_ORDER]);
    expect(rec.finishes[0].status).toBe("succeeded");
  });
});

describe("purpose, stageResultId, output and non-retryable failure", () => {
  it("passes the ask purpose to openInterrupt, and null when absent", async () => {
    installFakes({
      interviewer: async () => ({
        kind: "ask",
        question: "TEST ONLY?",
        options: null,
        purpose: "TEST ONLY purpose",
      }),
    });
    const rec = recorder();
    await go(makeRun(makeConfigDir()), rec);
    expect(rec.interrupts).toHaveLength(1);
    expect(rec.interrupts[0].purpose).toBe("TEST ONLY purpose");

    installFakes({
      interviewer: async () => ({
        kind: "ask",
        question: "TEST ONLY?",
        options: ["a"],
      }),
    });
    const rec2 = recorder();
    await go(makeRun(makeConfigDir()), rec2);
    expect(rec2.interrupts[0].purpose).toBeNull();
  });

  it("sets stageResultId to the id of the started attempt", async () => {
    const seen: Array<string | undefined> = [];
    installFakes({
      interviewer: async (ctx) => {
        seen.push(ctx.stageResultId);
        return { kind: "completed", output: {} };
      },
      literature: async (ctx) => {
        seen.push(ctx.stageResultId);
        return { kind: "completed", output: {} };
      },
    });
    const rec = recorder();
    await go(makeRun(makeConfigDir()), rec);
    expect(seen).toEqual(["attempt-0", "attempt-1"]);
  });

  it("passes the output to endAttempt only for a persistOutput stage", async () => {
    installFakes({
      literature: async () => ({
        kind: "completed",
        output: { note: "TEST ONLY persisted" },
      }),
      item_writer: async () => ({
        kind: "completed",
        output: { note: "TEST ONLY not persisted" },
      }),
    });
    registry.literature = { ...registry.literature, persistOutput: true };
    const rec = recorder();
    await go(
      makeRun(makeConfigDir(), { resumeState: resumeAt("literature") }),
      rec,
    );
    expect(rec.ends[0].output).toEqual({ note: "TEST ONLY persisted" });
    expect(rec.ends[1].output).toBeNull();
  });

  it("passes the reporter output to finishRun when persistOutput is true (bug condition)", async () => {
    const output = { note: "TEST ONLY reporter output" };
    installFakes({
      reporter: async () => ({ kind: "completed", output }),
    });
    registry.reporter = { ...registry.reporter, persistOutput: true };
    const rec = recorder();
    await go(
      makeRun(makeConfigDir(), { resumeState: resumeAt("reporter") }),
      rec,
    );
    expect(rec.ends).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0]).toMatchObject({
      status: "succeeded",
      attemptStatus: "succeeded",
      output,
    });
  });

  // Preservation (reporter-output-not-persisted, Property 2): these pass before
  // and after the fix. `output` is read as absent or null.
  it("preservation: a reporter without persistOutput calls finishRun with no output", async () => {
    installFakes({
      reporter: async () => ({
        kind: "completed",
        output: { note: "TEST ONLY not persisted" },
      }),
    });
    const rec = recorder();
    await go(
      makeRun(makeConfigDir(), { resumeState: resumeAt("reporter") }),
      rec,
    );
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("succeeded");
    expect((rec.finishes[0] as { output?: unknown }).output ?? null).toBeNull();
  });

  it("preservation: end_early, attempts_exhausted and cancel call finishRun with no output", async () => {
    // end_early
    installFakes();
    registry.language_reviewer = endEarlyVariant(registry.language_reviewer, {
      code: "TEST ONLY code",
      stage: "language_reviewer",
      basis: { note: "TEST ONLY" },
    });
    const early = recorder();
    await go(makeRun(makeConfigDir()), early);

    // attempts_exhausted
    installFakes({
      literature: async () => {
        throw new Error("TEST ONLY boom");
      },
    });
    const exhausted = recorder();
    await go(
      makeRun(makeConfigDir({ maxAttempts: 1 }), {
        resumeState: resumeAt("literature"),
      }),
      exhausted,
    );

    // cancel
    installFakes();
    const cancelled = recorder({ cancel: () => true });
    await go(makeRun(makeConfigDir()), cancelled);

    expect(early.finishes[0].attemptStatus).toBe("ended_early");
    expect(exhausted.finishes[0].status).toBe("failed");
    expect(cancelled.finishes[0].status).toBe("cancelled");
    for (const rec of [early, exhausted, cancelled]) {
      expect(rec.finishes).toHaveLength(1);
      expect(
        (rec.finishes[0] as { output?: unknown }).output ?? null,
      ).toBeNull();
    }
  });

  it("preservation: a non-reporter completed stage stores output through endAttempt and calls no finishRun", async () => {
    const output = { note: "TEST ONLY literature output" };
    installFakes({
      literature: async () => ({ kind: "completed", output }),
      item_writer: async () => ({
        kind: "ask",
        question: "TEST ONLY?",
        options: null,
      }),
    });
    registry.literature = { ...registry.literature, persistOutput: true };
    const rec = recorder();
    await go(
      makeRun(makeConfigDir(), { resumeState: resumeAt("literature") }),
      rec,
    );
    expect(rec.ends[0].output).toEqual(output);
    expect(rec.ends[0].status).toBe("succeeded");
    expect(rec.finishes).toHaveLength(0);
  });

  it("a NonRetryableStageFailure fails the run with its code, copy key and details, no retry", async () => {
    const calls = installFakes({
      literature: async () => {
        throw new NonRetryableStageFailure({
          code: "TEST_ONLY_code",
          copyKey: "pipeline_run.failed_generic",
          details: { items: "a,b" },
          message: SECRET_MESSAGE,
        });
      },
    });
    const rec = recorder();
    await go(
      makeRun(makeConfigDir({ maxAttempts: 3 }), {
        resumeState: resumeAt("literature"),
      }),
      rec,
    );
    expect(calls.literature).toBe(1);
    expect(rec.starts).toHaveLength(1);
    expect(rec.ends).toHaveLength(0);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "TEST_ONLY_code",
      copy_key: "pipeline_run.failed_generic",
      stage: "literature",
      items: "a,b",
    });
    expectNoLeak(rec.finishes[0].failureReason);
  });
});

describe("loop_back attempt records", () => {
  const cases: Array<["panel_revision" | "too_few_items", StageName]> = [
    ["panel_revision", "content_panel"],
    ["too_few_items", "structural_screening"],
  ];

  it.each(cases)(
    "a %s loop under the bound ends the attempt looped_back with that reason",
    async (reason, stage) => {
      installFakes({
        [stage]: async (_c: StageContext, call: number) =>
          call === 1
            ? { kind: "loop_back", reason }
            : { kind: "completed", output: {} },
      });
      const rec = recorder();
      await go(makeRun(makeConfigDir({ panel: 1, scientist: 1 })), rec);

      const looped = rec.ends.filter((e) => e.status === "looped_back");
      expect(looped).toHaveLength(1);
      expect(looped[0].loopReason).toBe(reason);
      expect(looped[0].resumeState?.nextStage).toBe("item_writer");
      for (const e of rec.ends) {
        if (e.status !== "looped_back") expect(e.loopReason).toBeNull();
      }
      expect(rec.finishes[0].status).toBe("succeeded");
      expect(rec.finishes[0].attemptStatus).toBe("succeeded");
    },
  );

  it("failed endAttempt calls carry no Loop_Reason", async () => {
    installFakes({
      literature: async (_c, call) => {
        if (call === 1) throw new Error(SECRET_MESSAGE);
        return { kind: "completed", output: {} };
      },
    });
    const rec = recorder();
    await go(makeRun(makeConfigDir()), rec);
    const failed = rec.ends.filter((e) => e.status === "failed");
    expect(failed).toHaveLength(1);
    expect(failed[0].loopReason).toBeNull();
  });
});

describe("config snapshot (rule CS-1)", () => {
  const HASHES = { "pipeline-runtime.yaml": "TEST ONLY hash" };
  const keysOf = (r: Rec) =>
    r.snapshots.flatMap((s) => s.valueEntries.map((v) => v.key));

  it("appends the hash entry at the claim and each read value once", async () => {
    installFakes();
    const rec = recorder();
    await go(makeRun(makeConfigDir(), { claimHashes: HASHES }), rec);

    const hashEntries = rec.snapshots.flatMap((s) =>
      s.hashEntry ? [s.hashEntry] : [],
    );
    expect(hashEntries).toHaveLength(1);
    expect(hashEntries[0].hashes).toEqual(HASHES);
    const keys = keysOf(rec);
    expect(keys.filter((k) => k === "stages.max_attempts")).toHaveLength(1);
    expect(
      keys.filter((k) => k === "stages.attempt_timeout_seconds"),
    ).toHaveLength(1);
    expect(rec.snapshots[0].valueEntries).toHaveLength(0);
  });

  it("appends nothing when there is no hash and the values are already recorded", async () => {
    installFakes();
    const rec = recorder();
    const at = "2026-01-01T00:00:00.000Z"; // TEST ONLY
    await go(
      makeRun(makeConfigDir({ maxAttempts: 3, timeoutSeconds: 60 }), {
        recordedValues: [
          {
            at,
            key: "stages.max_attempts",
            file: "pipeline-runtime.yaml",
            value: 3,
          },
          {
            at,
            key: "stages.attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.literature_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.item_writer_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.language_reviewer_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.content_panel_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.structural_screening_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
          {
            at,
            key: "stages.simulation_attempt_timeout_seconds",
            file: "pipeline-runtime.yaml",
            value: 60,
          },
        ],
      }),
      rec,
    );
    expect(rec.snapshots).toHaveLength(0);
  });

  it("records a value that differs from the latest recorded one", async () => {
    installFakes();
    const rec = recorder();
    await go(
      makeRun(makeConfigDir({ maxAttempts: 3, timeoutSeconds: 60 }), {
        claimHashes: HASHES,
        recordedValues: [
          {
            at: "2026-01-01T00:00:00.000Z",
            key: "stages.max_attempts",
            file: "pipeline-runtime.yaml",
            value: 99,
          },
        ],
      }),
      rec,
    );
    const entries = rec.snapshots.flatMap((s) => s.valueEntries);
    const max = entries.filter((e) => e.key === "stages.max_attempts");
    expect(max).toHaveLength(1);
    expect(max[0].value).toBe(3);
    expect(max[0].file).toBe("pipeline-runtime.yaml");
  });
});

describe("loop_back after a worker restart", () => {
  it("restart after item_writer, then loop_back succeeds", async () => {
    const itemWriterInput = { note: "TEST ONLY item_writer input" };
    const seen: unknown[] = [];
    installFakes({
      item_writer: async (ctx) => {
        seen.push(ctx.input);
        return { kind: "completed", output: {} };
      },
      structural_screening: async (_c, call) =>
        call === 1
          ? { kind: "loop_back", reason: "too_few_items" }
          : { kind: "completed", output: {} },
    });
    // A fresh run state, as a restarted worker reads it from storage.
    const run = makeRun(makeConfigDir({ scientist: 1 }), {
      resumeState: resumeAt("structural_screening", { itemWriterInput }),
    });
    const rec = recorder();
    await go(run, rec);

    const looped = rec.ends.filter((e) => e.status === "looped_back");
    expect(looped).toHaveLength(1);
    expect(looped[0].resumeState?.nextStage).toBe("item_writer");
    expect(looped[0].resumeState?.stageInput).toEqual(itemWriterInput);
    expect(looped[0].resumeState?.itemWriterInput).toEqual(itemWriterInput);
    expect(seen).toEqual([itemWriterInput]);
    expect(rec.finishes[0].status).toBe("succeeded");
  });

  it("records the item_writer input in Resume_State when item_writer is next", async () => {
    installFakes({
      literature: async () => ({
        kind: "completed",
        output: { note: "TEST ONLY literature output" },
      }),
    });
    const rec = recorder();
    await go(makeRun(makeConfigDir()), rec);
    const toItemWriter = rec.ends.find(
      (e) => e.resumeState?.nextStage === "item_writer",
    );
    expect(toItemWriter?.resumeState?.itemWriterInput).toEqual({
      note: "TEST ONLY literature output",
    });
  });
});

describe("retry backoff after a transient provider error", () => {
  /** TEST ONLY backoff in seconds. */
  const BACKOFF = 5;
  const BACKOFF_KEY = "stages.retry_backoff_seconds";

  /** TEST ONLY error shaped like a provider outage: the status sits on a cause. */
  function outage(status: number): Error {
    return new Error("TEST ONLY wrapper", {
      cause: Object.assign(new Error("TEST ONLY provider outage"), { status }),
    });
  }

  /** Runs every pending promise step; moves no timer. */
  async function settle() {
    for (let i = 0; i < 2000; i++) await Promise.resolve();
  }

  function literatureRun(v: ConfigValues): ClaimedRun {
    return makeRun(makeConfigDir(v), { resumeState: resumeAt("literature") });
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("isTransientProviderError reads status codes and the throttle class in the cause chain, never message text", () => {
    for (const status of [429, 500, 502, 503, 504, 529]) {
      expect(isTransientProviderError({ status })).toBe(true);
      expect(isTransientProviderError({ statusCode: status })).toBe(true);
      expect(isTransientProviderError(outage(status))).toBe(true);
    }
    const throttled = new Error("TEST ONLY");
    throttled.name = "ModelThrottledError";
    expect(
      isTransientProviderError(new Error("TEST ONLY", { cause: throttled })),
    ).toBe(true);

    for (const status of [200, 400, 401, 403, 404, 422]) {
      expect(isTransientProviderError(outage(status))).toBe(false);
    }
    expect(
      isTransientProviderError(new Error("503 overloaded high demand")),
    ).toBe(false);
    expect(isTransientProviderError({ status: "503" })).toBe(false);
    expect(isTransientProviderError(null)).toBe(false);
    expect(isTransientProviderError("503")).toBe(false);
    const loop: { cause?: unknown } = {};
    loop.cause = loop;
    expect(isTransientProviderError(loop)).toBe(false);
  });

  it("waits the configured time before the next attempt, doubled on each further attempt", async () => {
    vi.useFakeTimers();
    const calls = installFakes({
      literature: async (_ctx, call) => {
        if (call <= 2) throw outage(503);
        return { kind: "completed", output: {} };
      },
    });
    const rec = recorder();
    const run = literatureRun({ maxAttempts: 3, retryBackoffSeconds: BACKOFF });
    const done = go(run, rec);

    await settle();
    expect(calls.literature).toBe(1);
    await vi.advanceTimersByTimeAsync(BACKOFF * 1000 - 1);
    await settle();
    expect(calls.literature).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(calls.literature).toBe(2);

    // The second wait is twice the first.
    await vi.advanceTimersByTimeAsync(BACKOFF * 2 * 1000 - 1);
    await settle();
    expect(calls.literature).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(calls.literature).toBe(3);
    expect(
      rec.starts.filter((s) => s.stage === "literature").map((s) => s.attempt),
    ).toEqual([1, 2, 3]);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("succeeded");
  });

  it("does not wait after an error that is not a transient provider error", async () => {
    vi.useFakeTimers();
    const calls = installFakes({
      literature: async (_ctx, call) => {
        if (call === 1) throw new Error(SECRET_MESSAGE);
        if (call === 2) throw outage(400);
        return { kind: "completed", output: {} };
      },
    });
    const rec = recorder();
    const run = literatureRun({ maxAttempts: 3, retryBackoffSeconds: BACKOFF });
    let finished = false;
    const done = go(run, rec).then(() => {
      finished = true;
    });

    // No timer is advanced: a wait would leave the run unfinished.
    await settle();
    expect(finished).toBe(true);
    await done;
    expect(calls.literature).toBe(3);
    expect(rec.finishes[0].status).toBe("succeeded");
    expect(JSON.stringify(rec.snapshots)).not.toContain(BACKOFF_KEY);
  });

  it("does not wait after the last attempt: attempts_exhausted at once", async () => {
    vi.useFakeTimers();
    const calls = installFakes({
      literature: async () => {
        throw outage(503);
      },
    });
    const rec = recorder();
    const run = literatureRun({ maxAttempts: 1, retryBackoffSeconds: BACKOFF });
    let finished = false;
    const done = go(run, rec).then(() => {
      finished = true;
    });

    await settle();
    expect(finished).toBe(true);
    await done;
    expect(calls.literature).toBe(1);
    expect(rec.finishes[0].failureReason?.code).toBe("attempts_exhausted");
  });

  it("a Cancel_Request during the wait ends the run cancelled with no new attempt", async () => {
    vi.useFakeTimers();
    const calls = installFakes({
      literature: async () => {
        throw outage(503);
      },
    });
    // The read before the attempt is false; the request arrives during the wait.
    const rec = recorder({ cancel: (i) => i >= 1 });
    const run = literatureRun({ maxAttempts: 3, retryBackoffSeconds: BACKOFF });
    const done = go(run, rec);

    await settle();
    expect(calls.literature).toBe(1);
    expect(rec.finishes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(BACKOFF * 1000);
    await done;

    expect(calls.literature).toBe(1);
    expect(rec.starts).toHaveLength(1);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("cancelled");
    expect(rec.finishes[0].attemptId).toBeNull();
  });

  it("an abort during the wait ends the wait at once and abandons the run", async () => {
    vi.useFakeTimers();
    const calls = installFakes({
      literature: async () => {
        throw outage(503);
      },
    });
    const rec = recorder();
    const controller = new AbortController();
    const run = literatureRun({ maxAttempts: 3, retryBackoffSeconds: BACKOFF });
    const done = go(run, rec, controller.signal);

    await settle();
    expect(calls.literature).toBe(1);
    expect(rec.log).not.toContain("abandonRun");
    controller.abort();
    await done; // no timer is advanced

    expect(calls.literature).toBe(1);
    expect(rec.log.at(-1)).toBe("abandonRun");
    expect(rec.finishes).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a null stages.retry_backoff_seconds fails with config_error naming the key", async () => {
    installFakes({
      literature: async () => {
        throw outage(503);
      },
    });
    const rec = recorder();
    const run = literatureRun({ maxAttempts: 3, retryBackoffSeconds: null });
    await go(run, rec);

    expect(rec.starts).toHaveLength(1);
    expect(rec.finishes).toHaveLength(1);
    expect(rec.finishes[0].status).toBe("failed");
    expect(rec.finishes[0].failureReason).toEqual({
      code: "config_error",
      copy_key: "pipeline_run.failed_config",
      stage: "literature",
      config_file: "pipeline-runtime.yaml",
      config_key: BACKOFF_KEY,
    });
  });
});
