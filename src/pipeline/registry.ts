/**
 * Stage_Registry: the single ordered list of Stage_Slots (pipeline-skeleton
 * Requirements 3.1, 3.2) and the map from Stage_Name to its implementation.
 */
import type { StageImplementation } from "./outcomes";
import { content_panelStage } from "./stages/content_panel";
import { interviewerStage } from "./stages/interviewer";
import { item_writerStage } from "./stages/item_writer";
import { language_reviewerStage } from "./stages/language_reviewer";
import { literatureStage } from "./stages/literature";
import { reporterStage } from "./stages/reporter";
import { simulationStage } from "./stages/simulation";
import { structural_screeningStage } from "./stages/structural_screening";

export const STAGE_ORDER = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
] as const;

export type StageName = (typeof STAGE_ORDER)[number];

/** Replacing a stub changes only that slot's entry and its own module. */
export const STAGE_REGISTRY: Readonly<Record<StageName, StageImplementation>> =
  {
    interviewer: interviewerStage,
    literature: literatureStage,
    item_writer: item_writerStage,
    language_reviewer: language_reviewerStage,
    content_panel: content_panelStage,
    structural_screening: structural_screeningStage,
    simulation: simulationStage,
    reporter: reporterStage,
  };
