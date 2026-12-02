/**
 * Unit tests for the interviewer stage adapter (interviewer-agent task 12.3):
 * outcome mapping for each TurnResult, the Bound_Failure path through the
 * orchestrator, and the failure text. The Interviewer core is replaced by a
 * scripted fake, so no model is called. Config values are TEST ONLY and live
 * in temporary copies of the committed config; no committed file is changed.
 */
import fs from "node:fs";

import YAML from "yaml";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { InterviewerDeps, TurnInput } from "@/agents/interviewer/interviewer";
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

const turn = vi.hoisted(() => ({
  result: null as unknown,
  inputs: [] as unknown[],
  deps: [] as unknown[],
}));
vi.mock("@/agents/interviewer/interviewer", () => ({
  createInterviewer: (deps: unknown) => {
    turn.deps.push(deps);
    return {
      runTurn: async (input: unknown) => {
        turn.inputs.push(input);
        return turn.result;
      },
    };
  },
}));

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
import { createInterviewerStage } from "../stages/interviewer";
import { TEST_ONLY_INTERVIEW_BRIEF } from "../stages/test-variants";
import type { StageContext, StageImplementation } from "../outcomes";
import { NonRetryableStageFailure } from "../outcomes";

const FAKE_DEPS = { marker: "TEST ONLY deps" } as unknown as InterviewerDeps;
const registry = STAGE_REGISTRY as unknown as Record<StageName, StageImplementation>;
const originalInterviewer = registry.interviewer;
const dirs: string[] = [];

beforeEach(() => {
  turn.result = null;
  turn.inputs.length = 0;
  turn.deps.length = 0;
});
afterEach(() => {
  registry.interviewer = originalInterviewer;
  delete process.env.APP_CONFIG_DIR;
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});
afterAll(() => {
  registry.interviewer = originalInterviewer;
});

function ctx(patch: Partial<StageContext> = {}): StageContext {
  return {
    runId: "TEST ONLY run",
    creatorRole: "scientist",
    input: { requestText: "TEST ONLY request", creatorRole: "scientist" },
    resumeState: initialResumeState("TEST ONLY request", "scientist"),
    ...patch,
  };
}

describe("stage definition", () => {
  const stage = createInterviewerStage(() => FAKE_DEPS);

  it("declares the real interviewer stage", () => {
    expect(stage.name).toBe("interviewer");
    expect(stage.modelKey).toBe("interviewer");
    expect(stage.isStub).toBe(false);
    expect(stage.persistOutput).toBe(true);
  });

  it("rejects an input with an unknown key or an empty request", () => {
    expect(
      stage.inputSchema.safeParse({ requestText: "", creatorRole: "business" }).success,
    ).toBe(false);
    expect(
      stage.inputSchema.safeParse({
        requestText: "x",
        creatorRole: "business",
        extra: 1, // TEST ONLY
      }).success,
    ).toBe(false);
  });
});

describe("outcome mapping", () => {
  const stage = createInterviewerStage(() => FAKE_DEPS);

  it("passes the turn input and the injected deps to the core", async () => {
    turn.result = { kind: "completed", brief: TEST_ONLY_INTERVIEW_BRIEF };
    await stage.run(ctx({ answer: "TEST ONLY answer", stageResultId: "attempt-1" }));
    expect(turn.deps).toEqual([FAKE_DEPS]);
    expect(turn.inputs).toEqual([
      {
        runId: "TEST ONLY run",
        creatorRole: "scientist",
        requestText: "TEST ONLY request",
        answer: "TEST ONLY answer",
        stageResultId: "attempt-1",
      } satisfies TurnInput,
    ]);
  });

  it("passes stageResultId null when the context has none", async () => {
    turn.result = { kind: "completed", brief: TEST_ONLY_INTERVIEW_BRIEF };
    await stage.run(ctx());
    expect((turn.inputs[0] as TurnInput).stageResultId).toBeNull();
  });

  it("maps ask with options and purpose", async () => {
    turn.result = {
      kind: "ask",
      question: "TEST ONLY question",
      options: ["a", "b"],
      purpose: "interview_question:time_frame",
    };
    expect(await stage.run(ctx())).toEqual({
      kind: "ask",
      question: "TEST ONLY question",
      options: ["a", "b"],
      purpose: "interview_question:time_frame",
    });
  });

  it("maps ask with null options", async () => {
    turn.result = {
      kind: "ask",
      question: "TEST ONLY question",
      options: null,
      purpose: "clinical_gate",
    };
    expect(await stage.run(ctx())).toEqual({
      kind: "ask",
      question: "TEST ONLY question",
      options: null,
      purpose: "clinical_gate",
    });
  });

  it("maps completed to the brief as output", async () => {
    turn.result = { kind: "completed", brief: TEST_ONLY_INTERVIEW_BRIEF };
    expect(await stage.run(ctx())).toEqual({
      kind: "completed",
      output: TEST_ONLY_INTERVIEW_BRIEF,
    });
  });

  it("maps bound_failure to NonRetryableStageFailure naming the ids", async () => {
    turn.result = {
      kind: "bound_failure",
      notKnown: ["time_frame", "context_of_use"],
    };
    let caught: unknown;
    try {
      await stage.run(ctx());
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NonRetryableStageFailure);
    const f = caught as NonRetryableStageFailure;
    expect(f.code).toBe("interview_incomplete");
    expect(f.copyKey).toBe("pipeline_run.failed_interview_incomplete");
    expect(f.details).toEqual({ checklist_items_not_known: "time_frame,context_of_use" });
    expect(f.message).toContain("time_frame,context_of_use");
    expect(f.message).toContain("interview.max_iterations");
    expect(f.message).not.toMatch(/complete(d)?\.$/);
  });

  it("rejects an invalid stage input before the core runs", async () => {
    await expect(stage.run(ctx({ input: { requestText: "" } }))).rejects.toThrow();
    expect(turn.inputs).toHaveLength(0);
  });
});

describe("Bound_Failure through the orchestrator", () => {
  function makeConfigDir(): string {
    const dir = copyCommittedConfig();
    dirs.push(dir);
    const edit = (file: "procedure" | "runtime", sets: Array<[string[], number]>) => {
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
    ]);
    return dir;
  }

  it("ends the run failed with interview_incomplete and does not retry", async () => {
    registry.interviewer = createInterviewerStage(() => FAKE_DEPS);
    turn.result = { kind: "bound_failure", notKnown: ["time_frame"] };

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
    const run: ClaimedRun = {
      runId: "TEST ONLY run",
      creatorRole: "scientist",
      resumeState: initialResumeState("TEST ONLY request", "scientist"),
      pendingInterrupt: null,
      attemptHistory: [],
      recordedValues: [],
      claimHashes: null,
      configOptions: { configDir: makeConfigDir() },
    };
    clearConfigCache();
    await runClaimedRun(run, deps, new AbortController().signal);

    expect(turn.inputs).toHaveLength(1);
    expect(starts).toHaveLength(1);
    expect(ends).toHaveLength(0);
    expect(interrupts).toHaveLength(0);
    expect(finishes).toHaveLength(1);
    expect(finishes[0].status).toBe("failed");
    expect(finishes[0].failureReason).toEqual({
      code: "interview_incomplete",
      copy_key: "pipeline_run.failed_interview_incomplete",
      stage: "interviewer",
      checklist_items_not_known: "time_frame",
    });
  });
});

describe("renderFailureText for interview_incomplete", () => {
  it("renders pipeline_run.failed_interview_incomplete", () => {
    const dir = copyCommittedConfig();
    dirs.push(dir);
    const data = YAML.parse(readCommittedConfigText("copy")) as {
      pipeline_run: Record<string, unknown>;
    };
    data.pipeline_run.failed_interview_incomplete = "TEST ONLY interview incomplete text";
    writeConfigFile(dir, "copy", data);
    process.env.APP_CONFIG_DIR = dir;
    clearConfigCache();
    expect(
      renderFailureText({
        code: "interview_incomplete",
        copyKey: "pipeline_run.failed_interview_incomplete",
        stage: "interviewer",
        stageNameKey: "stage_names.interviewer",
      }),
    ).toBe("TEST ONLY interview incomplete text");
  });
});
