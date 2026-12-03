/**
 * Unit tests for the run-screen copy keys (run-screen Requirements 3.7, 5.5,
 * 10.4, 12.2, 12.3, 12.5, 12.6).
 *
 * Expected texts are the design's table "Copy keys (Requirement 12)", typed
 * here once so the committed file can be compared character for character.
 * Broken documents are built in memory from the committed text (TEST ONLY);
 * no file in `app-config/` is modified.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ATTEMPT_STATUS_VALUES } from "../../run-screen/view";
import { ConfigError } from "../errors";
import { parseConfigText } from "../parse";
import { copySchema } from "../schemas/copy";
import { readCommittedConfigText } from "./fixtures";

const COPY_PATH = path.resolve(process.cwd(), "app-config", "copy-text.yaml");

const APPROVED_RUN_PAGE: Readonly<Record<string, string>> = {
  heading: "Scale-building run",
  stages_heading: "Steps",
  current_step_label: "Current step",
  question_heading: "A question for you",
  answer_options_label: "Choose an answer",
  answer_text_label: "Your answer",
  answer_submit_button: "Send answer",
  answer_empty: "Choose or type an answer before sending.",
  answer_sent: "Your answer was sent. The run will continue.",
  cancel_button: "Cancel run",
  cancel_confirm_prompt:
    "Cancel this run? A cancelled run cannot be restarted.",
  cancel_confirm_yes: "Yes, cancel the run",
  cancel_confirm_no: "Keep the run",
  poll_error:
    "The latest status could not be loaded. Showing the last known status.",
  not_found: "That run was not found.",
  succeeded_body: "The run has ended. Its results cannot be viewed yet.",
  early_end_heading: "The run ended early",
  early_end_stage_template: "Ended at the {stage} step.",
  failure_config_file_template: "Settings file: {file}",
  back_to_dashboard: "Back to dashboard",
  answered_label: "Answered",
  preparing_next_question: "Preparing the next question",
  brief_heading: "What the interview found",
  brief_construct_label: "Construct",
  brief_construct_definition_label: "Definition",
  brief_target_population_label: "Who it is for",
  brief_intended_dimensions_label: "Parts of the construct",
  brief_time_frame_label: "Time frame",
  brief_context_of_use_label: "Where it will be used",
  brief_classification_label: "Type of construct",
  brief_classification_clinical: "Clinical",
  brief_classification_non_clinical: "Not clinical",
  // visual-committee Tier B, approved by the owner.
  step_progress_template: "Step {n} of {total}",
  minutes_heading: "Minutes",
  cancelled_stage_template: "Stopped at the {stage} step.",
};

const APPROVED_NAV: Readonly<Record<string, string>> = {
  dashboard_link: "Your runs",
  new_run_link: "Start a new run",
};

const APPROVED_ATTEMPT_STATUS: Readonly<Record<string, string>> = {
  not_started: "Not started",
  running: "In progress",
  succeeded: "Done",
  failed: "Did not finish",
  asked: "Waiting for your answer",
  ended_early: "Ended the run early",
  looped_back: "Sent back for rewriting",
  abandoned: "Paused, will resume",
  cancelled: "Cancelled",
};

const APPROVED_DASHBOARD: Readonly<Record<string, string>> = {
  scales_heading: "Scales",
  runs_heading: "Runs",
  runs_empty: "No runs yet.",
  run_created_template: "Requested {date}",
};

const APPROVED_RESTORED_NOTICE =
  "Your description and role were kept. Press Generate to start.";

const OWNER_WORDING_KEYS = [
  "stub_run_notice",
  "partial_stub_notice",
  "early_end_existing_scale",
] as const;

type CopyDoc = {
  measure: Record<string, unknown>;
  dashboard: Record<string, unknown>;
  pipeline_run: Record<string, unknown>;
  run_page: Record<string, unknown> & {
    attempt_status: Record<string, unknown>;
  };
  nav: Record<string, unknown>;
  pipeline_pending?: unknown;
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

describe("run_page copy keys", () => {
  it.each(Object.entries(APPROVED_RUN_PAGE))(
    "run_page.%s equals the approved text",
    (key, expected) => {
      expect(committed().run_page[key]).toBe(expected);
    },
  );

  it.each(Object.entries(APPROVED_ATTEMPT_STATUS))(
    "run_page.attempt_status.%s equals the approved text",
    (key, expected) => {
      expect(committed().run_page.attempt_status[key]).toBe(expected);
    },
  );

  it("holds exactly the approved keys", () => {
    expect(Object.keys(committed().run_page).sort()).toEqual(
      [...Object.keys(APPROVED_RUN_PAGE), "attempt_status"].sort(),
    );
    expect(Object.keys(committed().run_page.attempt_status).sort()).toEqual(
      Object.keys(APPROVED_ATTEMPT_STATUS).sort(),
    );
  });

  it.each(Object.entries(APPROVED_NAV))(
    "nav.%s equals the approved text",
    (key, expected) => {
      expect(committed().nav[key]).toBe(expected);
    },
  );

  it("nav holds exactly two keys", () => {
    expect(Object.keys(committed().nav).sort()).toEqual(
      Object.keys(APPROVED_NAV).sort(),
    );
    expect(Object.keys(committed().nav)).toHaveLength(2);
  });

  it("answered_label sits beside attempt_status, not inside it", () => {
    expect("answered_label" in committed().run_page.attempt_status).toBe(false);
    expect(committed().run_page.answered_label).toBe("Answered");
  });

  it("attempt_status schema keys equal ATTEMPT_STATUS_VALUES", () => {
    const runPage = copySchema.shape.run_page;
    const statusShape = runPage.shape.attempt_status.shape;
    expect(Object.keys(statusShape).sort()).toEqual(
      [...ATTEMPT_STATUS_VALUES].sort(),
    );
    expect(Object.keys(committed().run_page.attempt_status).sort()).toEqual(
      [...ATTEMPT_STATUS_VALUES].sort(),
    );
  });
});

describe("measure and dashboard copy keys", () => {
  it("measure.restored_notice equals the approved text", () => {
    expect(committed().measure.restored_notice).toBe(APPROVED_RESTORED_NOTICE);
  });

  it.each(Object.entries(APPROVED_DASHBOARD))(
    "dashboard.%s equals the approved text",
    (key, expected) => {
      expect(committed().dashboard[key]).toBe(expected);
    },
  );
});

describe("Owner_Wording keys and retired section", () => {
  it("pipeline_run.stub_run_notice equals the owner's text", () => {
    expect(committed().pipeline_run.stub_run_notice).toBe(
      "This is a test run. Each step is a placeholder that uses no AI model and builds no scale.",
    );
  });
  it("pipeline_run.partial_stub_notice equals the owner's text", () => {
    expect(committed().pipeline_run.partial_stub_notice).toBe(
      "The interview uses an AI model. The later steps are still placeholders that use no AI model.",
    );
  });
  it("pipeline_run.early_end_existing_scale equals the owner's text", () => {
    expect(committed().pipeline_run.early_end_existing_scale).toBe(
      "You chose to use an existing scale for this construct, so the committee did not build a new one.",
    );
  });

  it("pipeline_pending is absent from the committed file and the schema", () => {
    expect("pipeline_pending" in committed()).toBe(false);
    expect("pipeline_pending" in copySchema.shape).toBe(false);
  });
});

describe("copy schema for the run-screen keys", () => {
  it.each([
    [
      "run_page.early_end_stage_template",
      "Ended at the {stage} step.",
      "{stage}",
    ],
    [
      "run_page.failure_config_file_template",
      "Settings file: {file}",
      "{file}",
    ],
    ["dashboard.run_created_template", "Requested {date}", "{date}"],
  ])("rejects %s without %s", (key, original, placeholder) => {
    const broken = original.replace(placeholder, "");
    expect(broken).not.toBe(original);
    const error = catchError(() =>
      parseCopy(mutate(`"${original}"`, `"${broken}"`)),
    );
    expect(error.message).toContain(key);
  });

  it("rejects an unknown key in run_page", () => {
    const error = catchError(() =>
      parseCopy(mutate("run_page:\n", 'run_page:\n  extra_key: "TEST ONLY"\n')),
    );
    expect(error.reason).toBe("unknown_key");
  });
});
