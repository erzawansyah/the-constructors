import "server-only";

import { get } from "@/lib/config";
import { copy, type CopyKeyPath } from "@/lib/copy/copy";
import { STAGE_ORDER, type StageName } from "@/pipeline/registry";

/** Member names of the committee, one per stage (visual-committee FR-VIS-30). */
export type CommitteeLabels = {
  memberNames: Record<StageName, string>;
  /** Raw `run_page.cancelled_stage_template`, placeholder `{stage}` unfilled (FR-VIS-50). */
  cancelledStageTemplate: string;
  /** `run_page.minutes_heading` (FR-VIS-40). */
  minutesHeading: string;
  /** Raw `run_page.step_progress_template`, placeholders `{n}` and `{total}` unfilled (FR-VIS-51). */
  stepProgressTemplate: string;
  /** Raw `run_page.steps_not_started_template`, placeholder `{n}` unfilled (UI polish round). */
  stepsNotStartedTemplate: string;
};

const MEMBER_NAME_KEYS = {
  interviewer: "committee.members.interviewer.name",
  literature: "committee.members.literature.name",
  item_writer: "committee.members.item_writer.name",
  language_reviewer: "committee.members.language_reviewer.name",
  content_panel: "committee.members.content_panel.name",
  structural_screening: "committee.members.structural_screening.name",
  simulation: "committee.members.simulation.name",
  reporter: "committee.members.reporter.name",
} as const satisfies Record<StageName, CopyKeyPath>;

/** Server only. A null name throws ConfigError naming the key. */
export function committeeLabels(): CommitteeLabels {
  const memberNames = {} as Record<StageName, string>;
  for (const stage of STAGE_ORDER) {
    memberNames[stage] = copy(MEMBER_NAME_KEYS[stage]);
  }
  return {
    memberNames,
    cancelledStageTemplate: get("copy", "run_page.cancelled_stage_template"),
    minutesHeading: copy("run_page.minutes_heading"),
    stepProgressTemplate: get("copy", "run_page.step_progress_template"),
    stepsNotStartedTemplate: get("copy", "run_page.steps_not_started_template"),
  };
}
