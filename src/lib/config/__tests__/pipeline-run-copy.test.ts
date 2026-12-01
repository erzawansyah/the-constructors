/**
 * Unit tests for the `pipeline_run` and `stage_names` copy sections
 * (pipeline-skeleton Requirements 13.1, 13.2, 13.3, 13.5, 13.6, 13.7, 13.10).
 *
 * Expected texts are the design's drafted table ("New copy keys"), typed here
 * once so the committed file can be compared character for character. Broken
 * documents are built in memory from the committed text (TEST ONLY); no file in
 * `app-config/` is modified. The forbidden-phrase walk in `copy-text.test.ts`
 * covers the new sections without change.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import { parseConfigText } from "../parse";
import { readCommittedConfigText } from "./fixtures";

const COPY_PATH = path.resolve(process.cwd(), "app-config", "copy-text.yaml");

const DRAFTED_PIPELINE_RUN: Readonly<Record<string, string>> = {
  start_refused_active_limit:
    "The limit of {limit} runs in progress is reached. Wait for one to finish or cancel one, then try again.",
  start_refused_too_long:
    "Your description is longer than {limit} characters. Shorten it and try again.",
  start_error: "The run could not be started. Please try again.",
  cancel_confirmed: "The run is being cancelled.",
  cancel_refused: "This run has already ended, so it cannot be cancelled.",
  answer_refused_invalid_option:
    "That answer is not one of the available options. Choose one of the listed options.",
  answer_refused_not_awaiting:
    "This question is no longer waiting for an answer.",
  answer_error: "Your answer could not be saved. Please try again.",
  failed_generic:
    "The run stopped because of an unexpected problem. You can start a new run.",
  failed_stale:
    "The run stopped because the background worker stopped responding. You can start a new run.",
  failed_attempts:
    "The {stage} step did not finish after repeated tries, so the run stopped. You can start a new run.",
  failed_config:
    "The run stopped because a required setting has no value: {key}. The setting must be filled in before a run can continue.",
  status_queued: "Waiting to start",
  status_running: "Running",
  status_awaiting_input: "Waiting for your answer",
  status_succeeded: "Ended",
  status_failed: "Stopped because of a problem",
  status_cancelled: "Cancelled",
  stub_question:
    "This is a placeholder question from a test stage. Continue the run?",
  stub_question_option_continue: "Continue",
};

const OWNER_WORDING_KEYS = [
  "stub_run_notice",
  "early_end_existing_scale",
] as const;

const DRAFTED_STAGE_NAMES: Readonly<Record<string, string>> = {
  interviewer: "Interview",
  literature: "Literature research",
  item_writer: "Item writing",
  language_reviewer: "Language review",
  content_panel: "LLM content screening",
  structural_screening: "Structural semantic screening",
  simulation: "Technical rehearsal",
  reporter: "Report",
};

/** `labels` section as it was before task 2.1 (copied from the committed file). */
const LABELS_BEFORE_2_1: Readonly<Record<string, string>> = {
  llm_content_screening: "LLM content screening",
  structural_screening: "Structural semantic screening",
  simulation: "technical rehearsal (smoke test) — not validation",
};

type CopyDoc = {
  labels: Record<string, unknown>;
  pipeline_run: Record<string, unknown>;
  stage_names: Record<string, unknown>;
};

function parseCopy(text: string): CopyDoc {
  return parseConfigText("copy", text, COPY_PATH) as CopyDoc;
}

function committed(): CopyDoc {
  return parseCopy(readCommittedConfigText("copy"));
}

function catchError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("expected a ConfigError");
}

/** Replaces `needle` with `replacement` in the committed text; fails if absent. */
function mutate(needle: string, replacement: string): string {
  const text = readCommittedConfigText("copy");
  expect(text).toContain(needle);
  return text.replace(needle, replacement);
}

describe("pipeline_run copy keys", () => {
  it.each(Object.entries(DRAFTED_PIPELINE_RUN))(
    "%s equals the drafted text",
    (key, expected) => {
      expect(committed().pipeline_run[key]).toBe(expected);
    },
  );

  it("stub_run_notice equals the owner's text", () => {
    expect(committed().pipeline_run.stub_run_notice).toBe(
      "This is a test run. Each step is a placeholder that uses no AI model and builds no scale.",
    );
  });
  it("early_end_existing_scale is null (Owner_Wording)", () => {
    expect(committed().pipeline_run.early_end_existing_scale).toBeNull();
  });

  it("holds exactly the drafted keys and the two Owner_Wording keys", () => {
    expect(Object.keys(committed().pipeline_run).sort()).toEqual(
      [...Object.keys(DRAFTED_PIPELINE_RUN), ...OWNER_WORDING_KEYS].sort(),
    );
  });
});

describe("stage_names copy keys", () => {
  it("equals the drafted eight texts in Stage_Order", () => {
    expect(committed().stage_names).toEqual(DRAFTED_STAGE_NAMES);
    expect(Object.keys(committed().stage_names)).toEqual(
      Object.keys(DRAFTED_STAGE_NAMES),
    );
  });
});

describe("copy schema for the new sections", () => {
  it.each([
    ["start_refused_active_limit", "{limit}"],
    ["start_refused_too_long", "{limit}"],
    ["failed_attempts", "{stage}"],
    ["failed_config", "{key}"],
  ])("rejects %s without %s", (key, placeholder) => {
    const original = DRAFTED_PIPELINE_RUN[key]!;
    const broken = original.replace(placeholder, "");
    expect(broken).not.toBe(original);
    const error = catchError(() =>
      parseCopy(mutate(`"${original}"`, `"${broken}"`)),
    );
    expect(error.message).toContain(`pipeline_run.${key}`);
  });

  it("rejects an unknown key in pipeline_run", () => {
    const error = catchError(() =>
      parseCopy(
        mutate("pipeline_run:\n", 'pipeline_run:\n  extra_key: "TEST ONLY"\n'),
      ),
    );
    expect(error.reason).toBe("unknown_key");
  });

  it("rejects an unknown key in stage_names", () => {
    const error = catchError(() =>
      parseCopy(
        mutate("stage_names:\n", 'stage_names:\n  extra_stage: "TEST ONLY"\n'),
      ),
    );
    expect(error.reason).toBe("unknown_key");
  });
});

describe("labels section is unchanged", () => {
  it("has the same keys and values as before task 2.1", () => {
    expect(committed().labels).toEqual(LABELS_BEFORE_2_1);
  });
});
