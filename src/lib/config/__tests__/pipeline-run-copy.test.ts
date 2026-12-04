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
  "partial_stub_notice",
  "early_end_existing_scale",
  // interviewer-agent Owner_Wording keys, written by the owner
  "answer_refused_too_long",
  "failed_interview_incomplete",
  // literature-agent Owner_Wording key, null until the owner writes it
  "failed_literature_incomplete",
  // item-pool Owner_Wording keys, null until the owner writes them
  "failed_pool_too_large",
  "failed_language_flag_invalid",
  // report-and-review Owner_Wording key, null until the owner writes it
  "failed_report_no_items",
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

/** Replaces the whole line that starts with `linePrefix`; fails if absent. */
function mutateLine(linePrefix: string, newLine: string): string {
  const text = readCommittedConfigText("copy");
  const lines = text.split("\n");
  const index = lines.findIndex((line) => line.startsWith(linePrefix));
  expect(index, linePrefix).toBeGreaterThanOrEqual(0);
  lines[index] = newLine;
  return lines.join("\n");
}
const OWNER_TEXT = {
  scientistBody:
    'You asked about: "{construct_name}". This topic is close to a clinical condition. The committee can draft a research scale for it, but the draft is a screening aid, not a diagnosis, and must not be used to label anyone. Proceed, or revise your request?',
  businessRedirect:
    'You asked about: "{construct_name}". This topic is close to a health condition, which a workplace assessment should not measure. A nearby work-related topic you could measure instead: {alternative_construct}. Use the suggested construct, or revise your request?',
  answerTooLong:
    "Your answer is longer than {limit} characters. Shorten it and send it again.",
  failedInterviewIncomplete:
    "The interview ended before every needed detail was clear, so the run stopped. You can start a new run and describe what you want to measure in more detail.",
  reviseRequestQuestion:
    "Describe again what you want to measure, in your own words. Focus on everyday experiences, attitudes or work behaviour rather than a health condition.",
} as const;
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
  it("partial_stub_notice equals the owner's text", () => {
    expect(committed().pipeline_run.partial_stub_notice).toBe(
      "The interview uses an AI model. The later steps are still placeholders that use no AI model.",
    );
  });
  it("early_end_existing_scale equals the owner's text", () => {
    expect(committed().pipeline_run.early_end_existing_scale).toBe(
      "You chose to use an existing scale for this construct, so the committee did not build a new one.",
    );
  });

  it("answer_refused_too_long equals the owner's text", () => {
    expect(committed().pipeline_run.answer_refused_too_long).toBe(
      OWNER_TEXT.answerTooLong,
    );
  });
  it("failed_interview_incomplete equals the owner's text", () => {
    expect(committed().pipeline_run.failed_interview_incomplete).toBe(
      OWNER_TEXT.failedInterviewIncomplete,
    );
  });

  it("failed_literature_incomplete equals the owner's text (literature-agent 14.4)", () => {
    expect(committed().pipeline_run.failed_literature_incomplete).toBe(
      "The literature search did not finish within its step limit, so the run stopped. You can start a new run.",
    );
  });

  it.each([
    [
      "failed_pool_too_large",
      "This framework would produce more items than one run can review, so the run stopped. Try again with fewer dimensions.",
    ],
    [
      "failed_language_flag_invalid",
      "The language review settings are not valid, so the run stopped before any item was judged. Nothing was lost; the app owner needs to fix the settings.",
    ],
  ])(
    "item-pool key %s holds the owner's text (FR-ITEM-14.3, FR-LANG-7.3)",
    (key, text) => {
      expect(Object.hasOwn(committed().pipeline_run, key)).toBe(true);
      expect(committed().pipeline_run[key]).toBe(text);
    },
  );

  it("holds exactly the drafted keys and the Owner_Wording keys", () => {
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

  it("rejects answer_refused_too_long wording without {limit}, naming the key (TEST ONLY wording)", () => {
    const error = catchError(() =>
      parseCopy(
        mutateLine(
          "  answer_refused_too_long:",
          '  answer_refused_too_long: "TEST ONLY wording without the placeholder"',
        ),
      ),
    );
    expect(error.message).toContain("pipeline_run.answer_refused_too_long");
  });

  it("accepts answer_refused_too_long wording with {limit} (TEST ONLY wording)", () => {
    const doc = parseCopy(
      mutateLine(
        "  answer_refused_too_long:",
        '  answer_refused_too_long: "TEST ONLY limit {limit}"',
      ),
    );
    expect(doc.pipeline_run.answer_refused_too_long).toBe(
      "TEST ONLY limit {limit}",
    );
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

describe("interviewer-agent copy keys (Requirements 6.5, 6.6, 6.8, 6.12, 6.13)", () => {
  const committedAny = () =>
    parseConfigText("copy", readCommittedConfigText("copy"), COPY_PATH) as {
      interview: Record<string, unknown>;
      clinical_warning: {
        scientist: Record<string, unknown>;
        business: Record<string, unknown>;
      };
    };

  it("interview.revise_request_question equals the owner's text", () => {
    expect(committedAny().interview.revise_request_question).toBe(
      OWNER_TEXT.reviseRequestQuestion,
    );
  });

  it("clinical_warning wording equals the owner's text in the committed file", () => {
    const doc = committedAny();
    expect(doc.clinical_warning.scientist.body).toBe(OWNER_TEXT.scientistBody);
    expect(doc.clinical_warning.business.redirect_message).toBe(
      OWNER_TEXT.businessRedirect,
    );
  });

  it("rejects scientist body wording without {construct_name}, naming the key (TEST ONLY wording)", () => {
    const error = catchError(() =>
      parseCopy(
        mutateLine(
          "    body:",
          '    body: "TEST ONLY wording without the placeholder"',
        ),
      ),
    );
    expect(error.message).toContain("clinical_warning.scientist.body");
  });

  it.each([
    ["TEST ONLY {construct_name} only"],
    ["TEST ONLY {alternative_construct} only"],
  ])(
    "rejects business redirect wording missing a placeholder: %s",
    (wording) => {
      const error = catchError(() =>
        parseCopy(
          mutateLine(
            "    redirect_message:",
            `    redirect_message: "${wording}"`,
          ),
        ),
      );
      expect(error.message).toContain(
        "clinical_warning.business.redirect_message",
      );
    },
  );

  it("accepts wording that holds every required placeholder (TEST ONLY wording)", () => {
    const text = mutateLine(
      "    redirect_message:",
      '    redirect_message: "TEST ONLY {construct_name} {alternative_construct}"',
    )
      .split("\n")
      .map((line) =>
        line.startsWith("    body:")
          ? '    body: "TEST ONLY {construct_name}"'
          : line,
      )
      .join("\n");
    const doc = parseConfigText("copy", text, COPY_PATH) as {
      clinical_warning: {
        scientist: { body: string };
        business: { redirect_message: string };
      };
    };
    expect(doc.clinical_warning.scientist.body).toBe(
      "TEST ONLY {construct_name}",
    );
    expect(doc.clinical_warning.business.redirect_message).toBe(
      "TEST ONLY {construct_name} {alternative_construct}",
    );
  });
});
