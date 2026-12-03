/**
 * Unit tests for the Run_Read_Model (pipeline-skeleton task 9.5).
 *
 * `read-model.ts` imports "server-only", mocked to an empty module here.
 * Rows, ids and config values are TEST ONLY. The failure-rendering test writes
 * a temporary copy file; no committed file in `app-config/` is changed.
 */
import YAML from "yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  copyCommittedConfig,
  readCommittedConfigText,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";
import { clearConfigCache, loadConfig } from "@/lib/config/loader";
import { ConfigError, get } from "@/lib/config";

vi.mock("server-only", () => ({}));

interface FakeState {
  user: { id: string } | null;
  run: unknown;
  runError: { code: string; message: string } | null;
  attempts: unknown[];
  interrupts: unknown[];
  outputs: unknown[];
  selects: Array<{ table: string; columns: string }>;
}
const fake: FakeState = {
  user: { id: "user-1" }, // TEST ONLY
  run: null,
  runError: null,
  attempts: [],
  interrupts: [],
  outputs: [],
  selects: [],
};

function builder(table: string, columns: string) {
  const result = () => {
    if (table === "stage_results") {
      return {
        data: columns.startsWith("output:") ? fake.outputs : fake.attempts,
        error: null,
      };
    }
    return { data: fake.interrupts, error: null };
  };
  const b: Record<string, unknown> = {
    eq: () => b,
    is: () => b,
    order: () => b,
    maybeSingle: async () =>
      fake.runError
        ? { data: null, error: fake.runError }
        : { data: fake.run, error: null },
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  };
  fake.selects.push({ table, columns });
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: fake.user } }) },
    from: (table: string) => ({
      select: (columns: string) => builder(table, columns),
    }),
  }),
}));

import { getRunView, renderFailureText, toRunView } from "../read-model";
import type { AttemptRow, RunFailure, RunRow } from "../read-model";
import { STAGE_ORDER } from "../registry";

const attempt = (
  patch: Partial<AttemptRow> & { stage_name: string },
): AttemptRow => ({
  status: "succeeded",
  attempt: 1,
  loop_round: 0,
  is_stub: true,
  started_at: "2026-01-01T00:00:00Z", // TEST ONLY
  loop_reason: null,
  ...patch,
});
const run = (patch: Partial<RunRow> = {}): RunRow => ({
  status: "running",
  current_stage: null,
  ...patch,
});

describe("toRunView", () => {
  it("lists all eight slots in Stage_Order, not_started without attempts", () => {
    const view = toRunView({
      run: run({ status: "queued" }),
      attempts: [],
      openInterrupts: [],
    });
    expect(view.stages.map((s) => s.name)).toEqual([...STAGE_ORDER]);
    expect(view.stages).toHaveLength(8);
    for (const s of view.stages) {
      expect(s.status).toBe("not_started");
      expect(s.attempt).toBe(0);
      expect(s.nameKey).toBe(`stage_names.${s.name}`);
    }
    expect(view.loopRound).toBe(0);
    expect(view.loopCounts).toEqual({ panel_revision: 0, too_few_items: 0 });
    expect(view.stubCoverage).toBe("none");
    expect(view.brief).toBeNull();
  });

  it("counts looped_back attempts per reason and takes the highest loop_round", () => {
    const attempts = [
      attempt({ stage_name: "interviewer" }),
      attempt({
        stage_name: "content_panel",
        status: "looped_back",
        loop_round: 0,
        loop_reason: "panel_revision",
      }),
      attempt({
        stage_name: "content_panel",
        status: "looped_back",
        loop_round: 1,
        loop_reason: "panel_revision",
      }),
      attempt({
        stage_name: "structural_screening",
        status: "looped_back",
        loop_round: 2,
        loop_reason: "too_few_items",
      }),
      attempt({
        stage_name: "item_writer",
        status: "failed",
        loop_round: 3,
        loop_reason: null,
      }),
      attempt({ stage_name: "literature", status: "asked", loop_round: 1 }),
    ];
    const view = toRunView({ run: run(), attempts, openInterrupts: [] });
    expect(view.loopCounts).toEqual({ panel_revision: 2, too_few_items: 1 });
    expect(view.loopRound).toBe(3);
    expect(view.stubCoverage).toBe("all");
  });

  it("shows the latest attempt of a stage", () => {
    const view = toRunView({
      run: run(),
      attempts: [
        attempt({ stage_name: "interviewer", status: "failed", attempt: 1 }),
        attempt({ stage_name: "interviewer", status: "succeeded", attempt: 2 }),
      ],
      openInterrupts: [],
    });
    const s = view.stages.find((x) => x.name === "interviewer");
    expect(s).toMatchObject({ status: "succeeded", attempt: 2 });
  });

  it("returns the open question while awaiting_input, not otherwise", () => {
    const q = {
      id: "i-1",
      stage: "interviewer",
      question: "TEST ONLY question?",
      options: ["a", "b"],
    };
    const waiting = toRunView({
      run: run({ status: "awaiting_input", current_stage: "interviewer" }),
      attempts: [attempt({ stage_name: "interviewer", status: "asked" })],
      openInterrupts: [q],
    });
    expect(waiting.currentStage).toBe("interviewer");
    expect(waiting.openQuestion).toEqual({
      id: "i-1",
      stage: "interviewer",
      question: "TEST ONLY question?",
      options: ["a", "b"],
    });
    const free = toRunView({
      run: run({ status: "awaiting_input" }),
      attempts: [],
      openInterrupts: [{ ...q, options: null }],
    });
    expect(free.openQuestion?.options).toBeNull();
    const queued = toRunView({
      run: run({ status: "queued" }),
      attempts: [],
      openInterrupts: [q],
    });
    expect(queued.openQuestion).toBeUndefined();
  });

  it("returns the Early_End_Outcome for a terminal run", () => {
    const outcome = {
      code: "test_only_code",
      stage: "literature",
      basis: { k: 1 },
    };
    const view = toRunView({
      run: run({ status: "succeeded", early_end_outcome: outcome }),
      attempts: [],
      openInterrupts: [],
    });
    expect(view.terminal?.earlyEnd).toEqual(outcome);
    expect(view.terminal?.failure).toBeUndefined();
  });

  it("returns the Failure_Reason with its copy key; attempts_exhausted carries stageNameKey", () => {
    const generic = toRunView({
      run: run({
        status: "failed",
        failure_reason: {
          code: "stale_heartbeat",
          copy_key: "pipeline_run.failed_stale",
        },
      }),
      attempts: [],
      openInterrupts: [],
    });
    expect(generic.terminal?.failure).toMatchObject({
      code: "stale_heartbeat",
      copyKey: "pipeline_run.failed_stale",
      stage: null,
      stageNameKey: null,
    });
    const exhausted = toRunView({
      run: run({
        status: "failed",
        failure_reason: {
          code: "attempts_exhausted",
          copy_key: "pipeline_run.failed_attempts",
          stage: "item_writer",
        },
      }),
      attempts: [],
      openInterrupts: [],
    });
    expect(exhausted.terminal?.failure).toMatchObject({
      stage: "item_writer",
      stageNameKey: "stage_names.item_writer",
    });
    const cfg = toRunView({
      run: run({
        status: "failed",
        failure_reason: {
          code: "config_error",
          copy_key: "pipeline_run.failed_config",
          config_key: "stages.max_attempts",
          config_file: "pipeline-runtime.yaml",
        },
      }),
      attempts: [],
      openInterrupts: [],
    });
    expect(cfg.terminal?.failure).toMatchObject({
      configKey: "stages.max_attempts",
      configFile: "pipeline-runtime.yaml",
    });
  });

  it("maps request_text to requestText, and gives null when absent or null", () => {
    const withText = toRunView({
      run: run({ request_text: "TEST ONLY request text" }),
      attempts: [],
      openInterrupts: [],
    });
    expect(withText.requestText).toBe("TEST ONLY request text");
    const absent = toRunView({ run: run(), attempts: [], openInterrupts: [] });
    expect(absent.requestText).toBeNull();
    const nulled = toRunView({
      run: run({ request_text: null }),
      attempts: [],
      openInterrupts: [],
    });
    expect(nulled.requestText).toBeNull();
  });

  it("resolves every nameKey in the committed copy-text.yaml", () => {
    delete process.env.APP_CONFIG_DIR;
    clearConfigCache();
    const view = toRunView({ run: run(), attempts: [], openInterrupts: [] });
    for (const s of view.stages) {
      const text = get("copy", s.nameKey);
      expect(typeof text).toBe("string");
      expect((text as string).length).toBeGreaterThan(0);
    }
  });
});

describe("getRunView", () => {
  beforeEach(() => {
    fake.user = { id: "user-1" };
    fake.run = { status: "running", current_stage: "interviewer" };
    fake.runError = null;
    fake.attempts = [];
    fake.interrupts = [];
    fake.outputs = [];
    fake.selects = [];
  });

  it("returns null without a session and reads nothing", async () => {
    fake.user = null;
    expect(await getRunView("run-1")).toBeNull();
    expect(fake.selects).toHaveLength(0);
  });

  it("returns null for an unknown run and for an invalid id", async () => {
    fake.run = null;
    expect(await getRunView("run-1")).toBeNull();
    fake.runError = {
      code: "22P02",
      message: "invalid input syntax for type uuid",
    };
    expect(await getRunView("not-a-uuid")).toBeNull();
  });

  it("selects request_text from pipeline_runs and no resume_state, worker or error_message", async () => {
    fake.run = {
      status: "running",
      current_stage: "interviewer",
      request_text: "TEST ONLY request text",
    };
    const view = await getRunView("run-1");
    expect(view?.requestText).toBe("TEST ONLY request text");
    const runSelect = fake.selects.find((s) => s.table === "pipeline_runs");
    expect(runSelect?.columns).toMatch(/\brequest_text\b/);
    expect(runSelect?.columns).not.toMatch(/resume_state|worker|error_message/);
  });

  it("reads the interviewer output into the brief once the interview succeeded", async () => {
    fake.run = { status: "running", current_stage: "literature" };
    fake.attempts = [
      { ...attempt({ stage_name: "interviewer", status: "succeeded", is_stub: false }) },
      { ...attempt({ stage_name: "literature", status: "running", is_stub: true }) },
    ];
    fake.outputs = [{ output: BRIEF }];
    const view = await getRunView("run-1");
    expect(view?.brief).toEqual(BRIEF);
    expect(view?.stubCoverage).toBe("some");
    const outputSelect = fake.selects.find((q) => q.columns.startsWith("output:"));
    expect(outputSelect?.columns).toBe("output:metrics->output");
  });
  it("selects no resume_state, worker_state or error_message", async () => {
    const view = await getRunView("run-1");
    expect(view?.status).toBe("running");
    expect(fake.selects.map((s) => s.table)).toEqual([
      "pipeline_runs",
      "stage_results",
      "interrupts",
      "stage_results",
    ]);
    for (const s of fake.selects) {
      expect(s.columns).not.toMatch(/resume_state|worker|error_message/);
    }
  });
});

describe("renderFailureText", () => {
  let dir: string | null = null;
  afterEach(() => {
    delete process.env.APP_CONFIG_DIR;
    clearConfigCache();
    if (dir) removeDir(dir);
    dir = null;
  });

  const exhausted: RunFailure = {
    code: "attempts_exhausted",
    copyKey: "pipeline_run.failed_attempts",
    stage: "interviewer",
    stageNameKey: "stage_names.interviewer",
  };

  it("fills {stage} from stage_names", () => {
    delete process.env.APP_CONFIG_DIR;
    clearConfigCache();
    const text = renderFailureText(exhausted);
    expect(text).toContain(get("copy", "stage_names.interviewer") as string);
    expect(text).not.toContain("{stage}");
  });

  it.each(["null", "absent"] as const)(
    "rejects a TEST ONLY copy file with stage_names.<stage> %s, naming the key",
    (variant) => {
      for (const stage of STAGE_ORDER) {
        dir = copyCommittedConfig();
        const data = YAML.parse(readCommittedConfigText("copy")) as {
          stage_names: Record<string, unknown>;
        };
        if (variant === "null")
          data.stage_names[stage] = null; // TEST ONLY
        else delete data.stage_names[stage]; // TEST ONLY
        writeConfigFile(dir, "copy", data);
        clearConfigCache();
        let caught: unknown;
        try {
          loadConfig("copy", { configDir: dir });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(ConfigError);
        expect((caught as ConfigError).key).toBe(`stage_names.${stage}`);
        removeDir(dir);
        dir = null;
      }
    },
  );
});

// In-app interviewer fixes 1 and 4. All values are TEST ONLY.
const BRIEF = {
  requestText: "TEST ONLY request",
  creatorRole: "business",
  constructName: "TEST ONLY construct",
  checklist: {
    construct_definition: "TEST ONLY definition",
    target_population: "TEST ONLY population",
    intended_dimensions: "TEST ONLY dimensions",
    time_frame: "TEST ONLY time frame",
    context_of_use: "TEST ONLY context",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 3,
};

describe("toRunView stub coverage", () => {
  const cover = (flags: boolean[]) =>
    toRunView({
      run: run(),
      attempts: flags.map((is_stub, i) =>
        attempt({ stage_name: STAGE_ORDER[i], is_stub }),
      ),
      openInterrupts: [],
    }).stubCoverage;

  it("is none without attempts", () => expect(cover([])).toBe("none"));
  it("is none when no attempt is a stub", () =>
    expect(cover([false, false])).toBe("none"));
  it("is all when every attempt is a stub", () =>
    expect(cover([true, true, true])).toBe("all"));
  it("is some when real and stub attempts mix", () => {
    expect(cover([false, true])).toBe("some");
    expect(cover([true, false, true])).toBe("some");
  });
});

describe("toRunView brief", () => {
  const succeeded = [
    attempt({ stage_name: "interviewer", status: "succeeded", is_stub: false }),
  ];

  it("returns the brief when the interviewer attempt succeeded", () => {
    const view = toRunView({
      run: run(),
      attempts: succeeded,
      openInterrupts: [],
      interviewerOutputs: [BRIEF],
    });
    expect(view.brief).toEqual(BRIEF);
  });

  it("skips an output that does not parse and takes the next one", () => {
    const view = toRunView({
      run: run(),
      attempts: succeeded,
      openInterrupts: [],
      interviewerOutputs: [{ nope: true }, BRIEF],
    });
    expect(view.brief).toEqual(BRIEF);
  });

  it("is null when no output parses or none exists", () => {
    expect(
      toRunView({
        run: run(),
        attempts: succeeded,
        openInterrupts: [],
        interviewerOutputs: [null, { nope: true }],
      }).brief,
    ).toBeNull();
    expect(
      toRunView({ run: run(), attempts: succeeded, openInterrupts: [] }).brief,
    ).toBeNull();
  });

  it("is null while the interviewer has not succeeded", () => {
    const view = toRunView({
      run: run({ status: "awaiting_input" }),
      attempts: [attempt({ stage_name: "interviewer", status: "asked" })],
      openInterrupts: [],
      interviewerOutputs: [BRIEF],
    });
    expect(view.brief).toBeNull();
  });
});
