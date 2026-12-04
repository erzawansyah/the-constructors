import "server-only";
/**
 * Projection of the Run_Read_Model onto the run screen's display model
 * (run-screen design "Projection"). `projectRunView` is pure; the wrappers at
 * the bottom bind the real copy helper, failure renderer and logger.
 */
import { BRIEF_CHECKLIST_IDS } from "@/agents/interviewer/brief-schema";
import { copy, type CopyKeyPath } from "@/lib/copy/copy";
import { STAGE_ORDER, type StageName } from "@/pipeline/registry";
import {
  renderFailureText,
  type RunFailure,
  type RunView,
} from "@/pipeline/read-model";
import type { RunStatus } from "@/pipeline/state-machine";

import {
  ATTEMPT_STATUS_VALUES,
  RUN_STATUSES,
  displayStageStatus,
  isTerminalStatus,
  type BriefDisplay,
  type DisplayAttemptStatus,
  type RunScreenLabels,
  type RunScreenView,
  type TerminalDisplay,
} from "./view";

/** Early-end code -> copy key. Built with Object.fromEntries, read with Object.hasOwn. */
export const EARLY_END_COPY_MAP: Readonly<Record<string, CopyKeyPath>> =
  Object.fromEntries([
    ["existing_scale", "pipeline_run.early_end_existing_scale"],
  ] as const satisfies ReadonlyArray<readonly [string, CopyKeyPath]>);

export function earlyEndCopyKey(code: string): CopyKeyPath {
  if (!Object.hasOwn(EARLY_END_COPY_MAP, code)) {
    throw new Error(`No copy key is mapped for early-end code "${code}".`);
  }
  return EARLY_END_COPY_MAP[code];
}

export type ProjectionDeps = {
  text: (key: CopyKeyPath, values?: Record<string, string>) => string;
  failureText: (f: RunFailure) => string;
  logMissingFailure: (runId: string) => void;
};

function isDisplayAttemptStatus(s: string): s is DisplayAttemptStatus {
  return (ATTEMPT_STATUS_VALUES as readonly string[]).includes(s);
}

function projectTerminal(
  runId: string,
  view: RunView,
  deps: ProjectionDeps,
): TerminalDisplay | null {
  const { text } = deps;
  switch (view.status) {
    case "cancelled":
      return { kind: "cancelled" };
    case "succeeded": {
      const earlyEnd = view.terminal?.earlyEnd;
      if (earlyEnd) {
        return {
          kind: "early_end",
          heading: text("run_page.early_end_heading"),
          body: text(earlyEndCopyKey(earlyEnd.code)),
          stageLine: text("run_page.early_end_stage_template", {
            stage: text(`stage_names.${earlyEnd.stage}`),
          }),
        };
      }
      return {
        kind: "succeeded",
        linkText: text("run_page.report_link"),
        href: `/runs/${runId}/report`,
      };
    }
    case "failed": {
      const failure = view.terminal?.failure;
      if (failure) {
        return {
          kind: "failed",
          body: deps.failureText(failure),
          configFileLine: failure.configFile
            ? text("run_page.failure_config_file_template", {
                file: failure.configFile,
              })
            : null,
        };
      }
      deps.logMissingFailure(runId);
      return {
        kind: "failed",
        body: text("pipeline_run.failed_generic"),
        configFileLine: null,
      };
    }
    default:
      return null;
  }
}

const BRIEF_ENTRY_KEYS = {
  construct_definition: "run_page.brief_construct_definition_label",
  target_population: "run_page.brief_target_population_label",
  intended_dimensions: "run_page.brief_intended_dimensions_label",
  time_frame: "run_page.brief_time_frame_label",
  context_of_use: "run_page.brief_context_of_use_label",
} as const satisfies Record<(typeof BRIEF_CHECKLIST_IDS)[number], CopyKeyPath>;

function projectBrief(
  brief: NonNullable<RunView["brief"]>,
  deps: ProjectionDeps,
): BriefDisplay {
  const { text } = deps;
  return {
    heading: text("run_page.brief_heading"),
    constructLabel: text("run_page.brief_construct_label"),
    constructName: brief.constructName,
    entries: BRIEF_CHECKLIST_IDS.map((id) => ({
      id,
      label: text(BRIEF_ENTRY_KEYS[id]),
      value: brief.checklist[id],
    })),
    classificationLabel: text("run_page.brief_classification_label"),
    classificationValue: text(
      brief.clinical.classification === "clinical"
        ? "run_page.brief_classification_clinical"
        : "run_page.brief_classification_non_clinical",
    ),
  };
}

export function projectRunView(
  runId: string,
  view: RunView,
  deps: ProjectionDeps,
): RunScreenView {
  const stages = view.stages.map((s) => {
    if (!isDisplayAttemptStatus(s.status)) {
      throw new Error(
        `No run_page.attempt_status label for stage status "${String(s.status)}".`,
      );
    }
    return { name: s.name, status: displayStageStatus(s.status, view.status) };
  });

  const openQuestion =
    view.status === "awaiting_input" && view.openQuestion
      ? {
          id: view.openQuestion.id,
          stage: view.openQuestion.stage,
          question: view.openQuestion.question,
          options: view.openQuestion.options,
        }
      : null;

  return {
    status: view.status,
    currentStage: isTerminalStatus(view.status) ? null : view.currentStage,
    stubCoverage: view.stubCoverage,
    preparingNextQuestion:
      view.status === "queued" &&
      view.stages.some((s) => s.name === "interviewer" && s.status === "asked"),
    brief: view.brief ? projectBrief(view.brief, deps) : null,
    stages,
    openQuestion,
    terminal: projectTerminal(runId, view, deps),
  };
}

export function toScreenView(runId: string, view: RunView): RunScreenView {
  return projectRunView(runId, view, {
    text: (key, values) => copy(key, values),
    failureText: renderFailureText,
    logMissingFailure: (id) => {
      console.error(`[run-page] run ${id} is failed with no failure_reason`);
    },
  });
}

function recordOf<K extends string>(
  keys: readonly K[],
  read: (key: K) => string,
): Record<K, string> {
  return Object.fromEntries(keys.map((k) => [k, read(k)])) as Record<K, string>;
}

export function runScreenLabels(): RunScreenLabels {
  return {
    runStatus: recordOf<RunStatus>(RUN_STATUSES, (s) =>
      copy(`pipeline_run.status_${s}`),
    ),
    attemptStatus: recordOf<DisplayAttemptStatus>(ATTEMPT_STATUS_VALUES, (s) =>
      copy(`run_page.attempt_status.${s}`),
    ),
    answeredLabel: copy("run_page.answered_label"),
    stageNames: recordOf<StageName>(STAGE_ORDER, (s) =>
      copy(`stage_names.${s}`),
    ),
    heading: copy("run_page.heading"),
    stagesHeading: copy("run_page.stages_heading"),
    currentStepLabel: copy("run_page.current_step_label"),
    questionHeading: copy("run_page.question_heading"),
    answerOptionsLabel: copy("run_page.answer_options_label"),
    answerTextLabel: copy("run_page.answer_text_label"),
    answerSubmit: copy("run_page.answer_submit_button"),
    answerEmpty: copy("run_page.answer_empty"),
    answerSent: copy("run_page.answer_sent"),
    cancelButton: copy("run_page.cancel_button"),
    cancelPrompt: copy("run_page.cancel_confirm_prompt"),
    cancelYes: copy("run_page.cancel_confirm_yes"),
    cancelNo: copy("run_page.cancel_confirm_no"),
    pollError: copy("run_page.poll_error"),
    notFound: copy("run_page.not_found"),
    backToDashboard: copy("run_page.back_to_dashboard"),
    stubNotice: copy("pipeline_run.stub_run_notice"),
    partialStubNotice: copy("pipeline_run.partial_stub_notice"),
    preparingNextQuestion: copy("run_page.preparing_next_question"),
  };
}
