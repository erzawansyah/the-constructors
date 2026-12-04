/**
 * Test-only stub variants (Requirement 4.9). Imported only from `__tests__`.
 */
import { z } from "zod";

import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import type { ContentPanelOutput } from "@/agents/content-panel/schemas";
import { itemWriterOutputSchema } from "@/agents/item-writer/schemas";
import type { ItemWriterOutput } from "@/agents/item-writer/schemas";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";
import type { LanguageReviewOutput } from "@/agents/language-reviewer/schemas";
import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";
import type { InterviewBrief } from "@/agents/interviewer/brief-schema";
import { literatureReportSchema } from "@/agents/literature/schemas";
import type { LiteratureReport } from "@/agents/literature/schemas";
import {
  TEST_ONLY_RUN_REPORT,
  TEST_SCALE_ID,
} from "@/agents/reporter/__tests__/fixtures";
import {
  reporterOutputSchema,
  type ReporterOutput,
} from "@/agents/reporter/schemas";
import { simulationOutputSchema } from "@/agents/simulation/schemas";
import type { SimulationOutput } from "@/agents/simulation/schemas";
import { structuralOutputSchema } from "@/agents/structural/schemas";
import type { StructuralOutput } from "@/agents/structural/schemas";
import { get } from "@/lib/config";

import type {
  EarlyEndOutcome,
  LoopReason,
  StageImplementation,
} from "../outcomes";

/** A copy of `base` that ends the run early. */
export function endEarlyVariant(
  base: StageImplementation,
  outcome: EarlyEndOutcome,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "end_early", outcome }) };
}

/** A copy of `base` that asks for a loop back with the given reason. */
export function loopBackVariant(
  base: StageImplementation,
  reason: LoopReason,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "loop_back", reason }) };
}

/** TEST ONLY Interview_Brief. Passes `interviewBriefSchema`; not a real interview result. */
export const TEST_ONLY_INTERVIEW_BRIEF: InterviewBrief = {
  requestText: "TEST ONLY request text",
  creatorRole: "scientist",
  constructName: "TEST ONLY construct",
  checklist: {
    construct_definition: "TEST ONLY construct definition",
    target_population: "TEST ONLY target population",
    intended_dimensions: "TEST ONLY intended dimensions",
    time_frame: "TEST ONLY time frame",
    context_of_use: "TEST ONLY context of use",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 1,
};

const TEST_ONLY_STATEMENT = (text: string, citations: string[]) => ({
  text,
  citations,
  modelKnowledge: false,
  emptySearchBasis: [] as string[],
});

/** TEST ONLY Literature_Report. Passes `literatureReportSchema`; fake works, no real DOI or citation. */
export function buildTestOnlyLiteratureReport(
  brief: InterviewBrief = TEST_ONLY_INTERVIEW_BRIEF,
): LiteratureReport {
  return {
    brief,
    framework: {
      definition: TEST_ONLY_STATEMENT("TEST ONLY construct definition", [
        "w-1",
      ]),
      dimensions: [
        {
          id: "d1",
          name: "TEST ONLY dimension",
          definition: TEST_ONLY_STATEMENT("TEST ONLY dimension definition", [
            "w-1",
          ]),
          indicators: [
            {
              id: "d1.i1",
              description: TEST_ONLY_STATEMENT("TEST ONLY indicator", ["w-2"]),
            },
          ],
        },
      ],
    },
    existingScales: [],
    existingScaleGate: { asked: false, choice: null, interruptId: null },
    orbitingConstructs: [],
    theoryChoices: [],
    works: [1, 2].map((n) => ({
      workKey: `w-${n}`,
      title: `TEST ONLY work ${n}`,
      authors: ["TEST ONLY Author A"],
      year: null,
      doi: null,
      containerTitle: null,
      sourceTool: "openalex_search_works" as const,
    })),
  };
}

/** TEST ONLY Literature_Report for the default test brief. */
export const TEST_ONLY_LITERATURE_REPORT: LiteratureReport =
  buildTestOnlyLiteratureReport();

/** A literature stage that completes with `TEST_ONLY_LITERATURE_REPORT`. Calls no model and no Literature_Tool. */
export function stubLiteratureVariant(): StageImplementation {
  return {
    name: "literature",
    inputSchema: interviewBriefSchema,
    outputSchema: literatureReportSchema,
    modelKey: "literature",
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_LITERATURE_REPORT };
    },
  };
}

/**
 * The old one-question interviewer stub: asks once, then completes with
 * `TEST_ONLY_INTERVIEW_BRIEF`. Calls no model (Requirements 7.6, 11.6).
 */
export function stubInterviewerVariant(): StageImplementation {
  return {
    name: "interviewer",
    inputSchema: z.strictObject({
      requestText: z.string().min(1),
      creatorRole: z.enum(["scientist", "business"]),
    }),
    outputSchema: interviewBriefSchema,
    modelKey: "interviewer",
    isStub: true,
    persistOutput: true,
    async run(ctx) {
      if (ctx.answer === undefined) {
        return {
          kind: "ask",
          question: get("copy", "pipeline_run.stub_question"),
          options: [get("copy", "pipeline_run.stub_question_option_continue")],
        };
      }
      return { kind: "completed", output: TEST_ONLY_INTERVIEW_BRIEF };
    },
  };
}

const TEST_ONLY_RESPONSE_FORMAT = {
  min_option: 1,
  max_option: 2,
  options: [
    { value: 1, label: "TEST ONLY option one" },
    { value: 2, label: "TEST ONLY option two" },
  ],
};

const TEST_ONLY_POOL_PLAN = {
  dimensions: [
    {
      dimensionId: "d1",
      poolTarget: 2,
      indicators: [{ indicatorId: "d1.i1", count: 2 }],
    },
  ],
  total: 2,
};

/** TEST ONLY Item_Writer output. Passes `itemWriterOutputSchema`; names no real item. */
export const TEST_ONLY_ITEM_WRITER_OUTPUT: ItemWriterOutput = {
  report: TEST_ONLY_LITERATURE_REPORT,
  responseFormat: TEST_ONLY_RESPONSE_FORMAT,
  plan: TEST_ONLY_POOL_PLAN,
  round: 0,
  activeItemIds: ["it-1", "it-2"],
  changedItemIds: ["it-1", "it-2"],
};

/** TEST ONLY Language_Reviewer output. Passes `languageReviewOutputSchema`. */
export const TEST_ONLY_LANGUAGE_REVIEW_OUTPUT: LanguageReviewOutput = {
  report: TEST_ONLY_LITERATURE_REPORT,
  responseFormat: TEST_ONLY_RESPONSE_FORMAT,
  plan: TEST_ONLY_POOL_PLAN,
  round: 0,
  activeItemIds: ["it-1", "it-2"],
  reviewedItemIds: ["it-1", "it-2"],
  droppedItemIds: [],
  metrics: {
    decisions: 0,
    reused: 0,
    uncertain: 0,
    quotes: 0,
    skippedAfterDrop: 0,
  },
};

/** An item_writer stage that completes with `TEST_ONLY_ITEM_WRITER_OUTPUT`. Calls no model. */
export function stubItemWriterVariant(): StageImplementation {
  return {
    name: "item_writer",
    inputSchema: literatureReportSchema,
    outputSchema: itemWriterOutputSchema,
    modelKey: "item_writer",
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_ITEM_WRITER_OUTPUT };
    },
  };
}

/** TEST ONLY Content_Panel output. Passes `contentPanelOutputSchema`. */
export const TEST_ONLY_CONTENT_PANEL_OUTPUT: ContentPanelOutput = {
  report: TEST_ONLY_LITERATURE_REPORT,
  responseFormat: TEST_ONLY_RESPONSE_FORMAT,
  round: 0,
  activeItemIds: ["it-1", "it-2"],
  droppedItemIds: [],
  panel: [
    {
      judgeId: "test-judge-1",
      vendor: "test-vendor-1",
      modelId: "test-model-1",
    },
    {
      judgeId: "test-judge-2",
      vendor: "test-vendor-2",
      modelId: "test-model-2",
    },
  ],
  uncertainRule: "count_as_not_relevant",
  attainableICviValues: [0, 0.5, 1],
  revisionRoundsUsed: 0,
  sCviAve: null,
  sCviMeetsThreshold: null,
  items: [],
  copyKeys: {
    label: "labels.llm_content_screening",
    statement: "statements.llm_judges",
  },
};

/** A content_panel stage that completes with `TEST_ONLY_CONTENT_PANEL_OUTPUT`. Calls no model. */
export function stubContentPanelVariant(): StageImplementation {
  return {
    name: "content_panel",
    inputSchema: languageReviewOutputSchema,
    outputSchema: contentPanelOutputSchema,
    modelKey: null,
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_CONTENT_PANEL_OUTPUT };
    },
  };
}

/** A language_reviewer stage that completes with `TEST_ONLY_LANGUAGE_REVIEW_OUTPUT`. Calls no model. */
export function stubLanguageReviewerVariant(): StageImplementation {
  return {
    name: "language_reviewer",
    inputSchema: itemWriterOutputSchema,
    outputSchema: languageReviewOutputSchema,
    modelKey: "language_reviewer",
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_LANGUAGE_REVIEW_OUTPUT };
    },
  };
}

/** TEST ONLY Structural_Screening output. Passes `structuralOutputSchema`. */
export const TEST_ONLY_STRUCTURAL_OUTPUT: StructuralOutput = {
  report: TEST_ONLY_LITERATURE_REPORT,
  responseFormat: TEST_ONLY_RESPONSE_FORMAT,
  round: 0,
  selectedItemIds: ["it-1", "it-2"],
  reserveItemIds: [],
  removed: { uva: [], bootega: [] },
  nmi: { initial: null, final: null },
  nmiDrop: false,
  embedding: {
    provider: "test-provider",
    model: "test-embedding-model",
    dimensions: 2,
  },
  copyKeys: {
    label: "labels.structural_screening",
    statement: "statements.structural_screening",
  },
};

/** A structural_screening stage that completes with `TEST_ONLY_STRUCTURAL_OUTPUT`. Calls no model, embedding or R service. */
export function stubStructuralScreeningVariant(): StageImplementation {
  return {
    name: "structural_screening",
    inputSchema: contentPanelOutputSchema,
    outputSchema: structuralOutputSchema,
    modelKey: null,
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_STRUCTURAL_OUTPUT };
    },
  };
}

/** TEST ONLY Simulation output: the skipped fixture. Passes `simulationOutputSchema`. */
export const TEST_ONLY_SIMULATION_OUTPUT: SimulationOutput = {
  report: TEST_ONLY_LITERATURE_REPORT,
  responseFormat: TEST_ONLY_RESPONSE_FORMAT,
  round: 0,
  selectedItemIds: ["it-1", "it-2"],
  skipped: true,
  rehearsal: null,
  copyKeys: {
    label: "labels.simulation",
    ladder: "validity_ladder.technical_rehearsal",
  },
};

/** A simulation stage that completes with `TEST_ONLY_SIMULATION_OUTPUT`. Calls no model, store or R service. */
export function stubSimulationVariant(): StageImplementation {
  return {
    name: "simulation",
    inputSchema: structuralOutputSchema,
    outputSchema: simulationOutputSchema,
    modelKey: "persona_simulator",
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_SIMULATION_OUTPUT };
    },
  };
}

/** TEST ONLY Reporter output. Passes `reporterOutputSchema`; the scale id is fake. */
export const TEST_ONLY_REPORTER_OUTPUT: ReporterOutput = {
  report: TEST_ONLY_RUN_REPORT,
  scaleId: TEST_SCALE_ID,
  validityTier: TEST_ONLY_RUN_REPORT.tier,
};

/** A reporter stage that completes with `TEST_ONLY_REPORTER_OUTPUT`. Calls no model, store or database. */
export function stubReporterVariant(): StageImplementation {
  return {
    name: "reporter",
    inputSchema: simulationOutputSchema,
    outputSchema: reporterOutputSchema,
    modelKey: null,
    isStub: true,
    persistOutput: true,
    async run() {
      return { kind: "completed", output: TEST_ONLY_REPORTER_OUTPUT };
    },
  };
}
