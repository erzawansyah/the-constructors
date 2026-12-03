/**
 * Unit tests for the literature stage adapter (literature-agent task 15.5):
 * no import-time side effects, outcome mapping for each AttemptResult, the
 * Literature_Bound_Failure path through the orchestrator, and the failure
 * text. The Literature core is replaced by a scripted fake, so no model and
 * no Literature_Tool is called. Config values are TEST ONLY and live in
 * temporary copies of the committed config; no committed file is changed.
 */
import fs from "node:fs";

import YAML from "yaml";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AttemptInput,
  LiteratureDeps,
} from "@/agents/literature/literature";
import { clearConfigCache } from "@/lib/config/loader";
import {
  configFilePath,
  copyCommittedConfig,
  readCommittedConfigText,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const spies = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));
const core = vi.hoisted(() => ({
  result: null as unknown,
  throwBound: false,
  throwError: null as Error | null,
  inputs: [] as unknown[],
  deps: [] as unknown[],
}));

vi.mock("@/lib/config/loader", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/config/loader")>();
  return {
    ...actual,
    loadConfig: (...args: Parameters<typeof actual.loadConfig>) => {
      spies.loadConfig(...args);
      return actual.loadConfig(...args);
    },
  };
});
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: (...args: unknown[]) => {
    spies.createServiceRoleClient(...args);
    return {};
  },
}));
vi.mock("@/agents/literature/literature", async (importActual) => {
  const actual =
    await importActual<typeof import("@/agents/literature/literature")>();
  return {
    ...actual,
    createLiteratureCore: (deps: unknown) => {
      core.deps.push(deps);
      return {
        runAttempt: async (input: unknown) => {
          core.inputs.push(input);
          if (core.throwError) throw core.throwError;
          if (core.throwBound) throw new actual.LiteratureBoundFailure();
          return core.result;
        },
      };
    },
  };
});

import {
  runClaimedRun,
  type ClaimedRun,
  type EndAttemptParams,
  type FinishRunParams,
  type OpenInterruptParams,
  type StageRunners,
  type StartAttemptParams,
} from "../orchestrator";
import { renderFailureText } from "../read-model";
import { STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState } from "../resume-state";
import { createLiteratureStage } from "../stages/literature";
import {
  TEST_ONLY_INTERVIEW_BRIEF,
  TEST_ONLY_LITERATURE_REPORT,
} from "../stages/test-variants";
import type { StageContext, StageImplementation } from "../outcomes";
import { NonRetryableStageFailure } from "../outcomes";

const FAKE_DEPS = { marker: "TEST ONLY deps" } as unknown as LiteratureDeps;
const registry = STAGE_REGISTRY as unknown as Record<
  StageName,
  StageImplementation
>;
const originalLiterature = registry.literature;
const dirs: string[] = [];

beforeEach(() => {
  core.result = null;
  core.throwBound = false;
  core.throwError = null;
  core.inputs.length = 0;
  core.deps.length = 0;
});
afterEach(() => {
  registry.literature = originalLiterature;
  delete process.env.APP_CONFIG_DIR;
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});
afterAll(() => {
  registry.literature = originalLiterature;
});

function ctx(patch: Partial<StageContext> = {}): StageContext {
  return {
    runId: "TEST ONLY run",
    creatorRole: "scientist",
    input: TEST_ONLY_INTERVIEW_BRIEF,
    resumeState: initialResumeState("TEST ONLY request", "scientist"),
    ...patch,
  };
}

describe("stage definition", () => {
  const stage = createLiteratureStage(() => FAKE_DEPS);

  it("declares the real literature stage", () => {
    expect(stage.name).toBe("literature");
    expect(stage.modelKey).toBe("literature");
    expect(stage.isStub).toBe(false);
    expect(stage.persistOutput).toBe(true);
  });

  it("accepts the TEST ONLY brief and rejects an unknown key", () => {
    expect(stage.inputSchema.safeParse(TEST_ONLY_INTERVIEW_BRIEF).success).toBe(
      true,
    );
    expect(
      stage.inputSchema.safeParse({ ...TEST_ONLY_INTERVIEW_BRIEF, extra: 1 })
        .success, // TEST ONLY
    ).toBe(false);
  });

  it("accepts the TEST ONLY report as output", () => {
    expect(
      stage.outputSchema.safeParse(TEST_ONLY_LITERATURE_REPORT).success,
    ).toBe(true);
  });
});

describe("outcome mapping", () => {
  const stage = createLiteratureStage(() => FAKE_DEPS);

  it("passes the attempt input and the injected deps to the core", async () => {
    core.result = { kind: "completed", report: TEST_ONLY_LITERATURE_REPORT };
    await stage.run(
      ctx({ answer: "TEST ONLY answer", stageResultId: "attempt-1" }),
    );
    expect(core.deps).toEqual([FAKE_DEPS]);
    expect(core.inputs).toEqual([
      {
        runId: "TEST ONLY run",
        creatorRole: "scientist",
        brief: TEST_ONLY_INTERVIEW_BRIEF,
        answer: "TEST ONLY answer",
        stageResultId: "attempt-1",
      } satisfies AttemptInput,
    ]);
  });

  it("passes stageResultId null when the context has none", async () => {
    core.result = { kind: "completed", report: TEST_ONLY_LITERATURE_REPORT };
    await stage.run(ctx());
    expect((core.inputs[0] as AttemptInput).stageResultId).toBeNull();
  });

  it("maps ask with options and purpose", async () => {
    core.result = {
      kind: "ask",
      question: "TEST ONLY question",
      options: ["a", "b"],
      purpose: "theory_question", // TEST ONLY
    };
    expect(await stage.run(ctx())).toEqual({
      kind: "ask",
      question: "TEST ONLY question",
      options: ["a", "b"],
      purpose: "theory_question",
    });
  });

  it("maps end_early to existing_scale with the basis", async () => {
    const basis = {
      matching_scales: [
        { work_key: "TEST ONLY work", doi: null, catalog_scale_id: null },
      ],
    };
    core.result = { kind: "end_early", basis };
    expect(await stage.run(ctx())).toEqual({
      kind: "end_early",
      outcome: { code: "existing_scale", stage: "literature", basis },
    });
  });

  it("maps completed to the report as output", async () => {
    core.result = { kind: "completed", report: TEST_ONLY_LITERATURE_REPORT };
    expect(await stage.run(ctx())).toEqual({
      kind: "completed",
      output: TEST_ONLY_LITERATURE_REPORT,
    });
  });

  it("maps LiteratureBoundFailure to NonRetryableStageFailure naming the bound key", async () => {
    core.throwBound = true;
    let caught: unknown;
    try {
      await stage.run(ctx());
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NonRetryableStageFailure);
    const f = caught as NonRetryableStageFailure;
    expect(f.code).toBe("literature_incomplete");
    expect(f.copyKey).toBe("pipeline_run.failed_literature_incomplete");
    expect(f.details).toEqual({
      literature_bound_key: "literature.max_iterations",
    });
    expect(f.message).toContain("literature.max_iterations");
    expect(f.message).not.toMatch(/complete(d)?\.$/);
  });

  it("rethrows any other core error unchanged", async () => {
    const boom = new Error("TEST ONLY boom");
    core.throwError = boom;
    await expect(stage.run(ctx())).rejects.toBe(boom);
  });

  it("rejects an invalid stage input before the core runs", async () => {
    await expect(
      stage.run(ctx({ input: { requestText: "" } })),
    ).rejects.toThrow();
    expect(core.inputs).toHaveLength(0);
  });
});

function makeConfigDir(): string {
  const dir = copyCommittedConfig();
  dirs.push(dir);
  const edit = (
    file: "procedure" | "runtime",
    sets: Array<[string[], number]>,
  ) => {
    const p = configFilePath(dir, file);
    const doc = YAML.parseDocument(fs.readFileSync(p, "utf8"));
    for (const [keyPath, value] of sets) doc.setIn(keyPath, value); // TEST ONLY values
    fs.writeFileSync(p, String(doc), "utf8");
  };
  edit("procedure", [
    [["content_panel", "max_revision_rounds"], 2],
    [["rewrite", "max_rounds_scientist"], 2],
    [["rewrite", "max_rounds_business"], 2],
  ]);
  edit("runtime", [
    [["stages", "max_attempts"], 3],
    [["stages", "attempt_timeout_seconds"], 60],
    [["stages", "literature_attempt_timeout_seconds"], 60],
  ]);
  return dir;
}

function recorder() {
  const starts: StartAttemptParams[] = [];
  const ends: EndAttemptParams[] = [];
  const finishes: FinishRunParams[] = [];
  const interrupts: OpenInterruptParams[] = [];
  const deps: StageRunners = {
    async startAttempt(p) {
      starts.push(p);
      return { result: "applied", attemptId: `attempt-${starts.length}` };
    },
    async endAttempt(p) {
      ends.push(p);
      return "applied";
    },
    async openInterrupt(p) {
      interrupts.push(p);
      return "applied";
    },
    async abandonRun() {
      return "applied";
    },
    async finishRun(p) {
      finishes.push(p);
      return "applied";
    },
    async appendConfigSnapshot() {
      return "applied";
    },
    async heartbeat() {
      return "applied";
    },
    async readCancelRequested() {
      return false;
    },
  };
  return { starts, ends, finishes, interrupts, deps };
}

function literatureRun(): ClaimedRun {
  return {
    runId: "TEST ONLY run",
    creatorRole: "scientist",
    resumeState: {
      ...initialResumeState("TEST ONLY request", "scientist"),
      nextStage: "literature",
      stageInput: TEST_ONLY_INTERVIEW_BRIEF,
    },
    pendingInterrupt: null,
    attemptHistory: [],
    recordedValues: [],
    claimHashes: null,
    configOptions: { configDir: makeConfigDir() },
  };
}

describe("through the orchestrator", () => {
  it("ends failed with literature_incomplete on a bound failure, without retry or report", async () => {
    registry.literature = createLiteratureStage(() => FAKE_DEPS);
    core.throwBound = true;
    const r = recorder();
    clearConfigCache();
    await runClaimedRun(literatureRun(), r.deps, new AbortController().signal);

    expect(core.inputs).toHaveLength(1);
    expect(r.starts).toHaveLength(1);
    expect(r.starts[0].stage).toBe("literature");
    expect(r.ends).toHaveLength(0); // no persisted report
    expect(r.interrupts).toHaveLength(0);
    expect(r.finishes).toHaveLength(1);
    expect(r.finishes[0].status).toBe("failed");
    expect(r.finishes[0].failureReason).toEqual({
      code: "literature_incomplete",
      copy_key: "pipeline_run.failed_literature_incomplete",
      stage: "literature",
      literature_bound_key: "literature.max_iterations",
    });
  });

  it("passes the completed report to end_attempt as output", async () => {
    registry.literature = createLiteratureStage(() => FAKE_DEPS);
    core.result = { kind: "completed", report: TEST_ONLY_LITERATURE_REPORT };
    const r = recorder();
    clearConfigCache();
    await runClaimedRun(literatureRun(), r.deps, new AbortController().signal);

    expect(r.ends.length).toBeGreaterThanOrEqual(1);
    expect(r.ends[0].status).toBe("succeeded");
    expect(r.ends[0].output).toEqual(TEST_ONLY_LITERATURE_REPORT);
    expect(r.ends[0].resumeState?.nextStage).toBe("item_writer");
  });
});

describe("renderFailureText for literature_incomplete", () => {
  it("renders pipeline_run.failed_literature_incomplete from a TEST ONLY copy value", () => {
    const dir = copyCommittedConfig();
    dirs.push(dir);
    const data = YAML.parse(readCommittedConfigText("copy")) as {
      pipeline_run: Record<string, unknown>;
    };
    data.pipeline_run.failed_literature_incomplete =
      "TEST ONLY literature incomplete text";
    writeConfigFile(dir, "copy", data);
    process.env.APP_CONFIG_DIR = dir;
    clearConfigCache();
    expect(
      renderFailureText({
        code: "literature_incomplete",
        copyKey: "pipeline_run.failed_literature_incomplete",
        stage: "literature",
        stageNameKey: "stage_names.literature",
      }),
    ).toBe("TEST ONLY literature incomplete text");
  });
});

// Last: resets the module registry.
describe("importing stages/literature.ts", () => {
  it("reads no config or file, makes no fetch and creates no client", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const fetchSpy = vi.fn();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(String(p)) &&
      /\.(ya?ml|md)$/.test(String(p));

    try {
      const mod = await import("../stages/literature");

      expect(mod.literatureStage.name).toBe("literature");
      expect(spies.loadConfig).not.toHaveBeenCalled();
      expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
      expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual(
        [],
      );
    } finally {
      globalThis.fetch = originalFetch;
      read.mockRestore();
      readAsync.mockRestore();
    }
  });
});
