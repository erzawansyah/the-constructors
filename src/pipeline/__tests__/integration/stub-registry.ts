/**
 * Installs the test variants of all eight stages into the Stage_Registry for
 * integration tests that exercise claim, resume, abandon and sweep behaviour
 * (not stage behaviour). No model, embedding, R service or owner config is
 * needed. Returns a function that restores the real stages.
 */
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../../registry";
import type { StageImplementation } from "../../outcomes";
import {
  stubContentPanelVariant,
  stubInterviewerVariant,
  stubItemWriterVariant,
  stubLanguageReviewerVariant,
  stubLiteratureVariant,
  stubReporterVariant,
  stubSimulationVariant,
  stubStructuralScreeningVariant,
} from "../../stages/test-variants";

export function installStubStages(): () => void {
  const registry = STAGE_REGISTRY as unknown as Record<
    StageName,
    StageImplementation
  >;
  const real = { ...registry };
  const stubs: Record<StageName, StageImplementation> = {
    interviewer: stubInterviewerVariant(),
    literature: stubLiteratureVariant(),
    item_writer: stubItemWriterVariant(),
    language_reviewer: stubLanguageReviewerVariant(),
    content_panel: stubContentPanelVariant(),
    structural_screening: stubStructuralScreeningVariant(),
    simulation: stubSimulationVariant(),
    reporter: stubReporterVariant(),
  };
  for (const name of STAGE_ORDER) registry[name] = stubs[name];
  return () => {
    for (const name of STAGE_ORDER) registry[name] = real[name];
  };
}
