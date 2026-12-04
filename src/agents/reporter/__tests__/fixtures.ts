/**
 * TEST ONLY fixtures for the reporter (report-and-review task 3.2). Every text
 * and number here is fake; none is an owner value or a real result.
 */
import type { ContentPanelOutput } from "../../content-panel/schemas";
import type { StructuralOutput } from "../../structural/schemas";
import { buildRunReport } from "../build-report";
import {
  buildPoolRecord,
  type LiteratureReport,
  type PoolEntry,
} from "../pool-port";
import type { RunReport } from "../schemas";
import type { ReportSource, SimulationInput } from "../source";

export const TEST_RUN_ID = "11111111-1111-4111-8111-111111111111";
export const TEST_SCALE_ID = "22222222-2222-4222-8222-222222222222";
export const TEST_ATTEMPT_IDS = [
  "33333333-3333-4333-8333-333333333331",
  "33333333-3333-4333-8333-333333333332",
  "33333333-3333-4333-8333-333333333333",
] as const;
export const TEST_GENERATED_AT = "2026-01-01T00:00:00.000Z";

const RESPONSE_FORMAT = {
  min_option: 1,
  max_option: 2,
  options: [
    { value: 1, label: "TEST ONLY low" },
    { value: 2, label: "TEST ONLY high" },
  ],
};

function statement(text: string) {
  return {
    text,
    citations: [] as string[],
    modelKnowledge: true,
    emptySearchBasis: [] as string[],
  };
}

export function testLiteratureReport(): LiteratureReport {
  return {
    brief: {
      requestText: "TEST ONLY request",
      creatorRole: "scientist",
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
    },
    framework: {
      definition: statement("TEST ONLY framework definition"),
      dimensions: [
        {
          id: "d1",
          name: "TEST ONLY Alpha",
          definition: statement("TEST ONLY alpha definition"),
          indicators: [
            { id: "d1.i1", description: statement("TEST ONLY alpha indicator") },
          ],
        },
        {
          id: "d2",
          name: "TEST ONLY Beta",
          definition: statement("TEST ONLY beta definition"),
          indicators: [
            { id: "d2.i1", description: statement("TEST ONLY beta indicator") },
          ],
        },
        {
          id: "d3",
          name: "TEST ONLY Gamma",
          definition: statement("TEST ONLY gamma definition"),
          indicators: [
            { id: "d3.i1", description: statement("TEST ONLY gamma indicator") },
          ],
        },
      ],
    },
    existingScales: [],
    existingScaleGate: { asked: false, choice: null, interruptId: null },
    orbitingConstructs: [],
    theoryChoices: [],
    works: [
      {
        workKey: "w-1",
        title: "TEST ONLY work",
        authors: ["TEST ONLY Author"],
        year: 2000,
        doi: null,
        containerTitle: null,
        sourceTool: "openalex_search_works",
      },
    ],
  };
}

let seq = 0;
function version(
  itemId: string,
  dimensionId: string,
  indicatorId: string,
  text: string,
): PoolEntry {
  seq += 1;
  return {
    seq,
    kind: "item_version",
    subject: `${itemId}@v1`,
    payload: {
      itemId,
      version: 1,
      text,
      dimensionId,
      indicatorId,
      direction: "aligned",
      feature: "feeling",
      context: "global",
      origin: "ai_initial",
      round: 0,
      basedOnVersion: null,
    },
  };
}

function poolEntries(): PoolEntry[] {
  seq = 0;
  const entries: PoolEntry[] = [
    version("it-1", "d1", "d1.i1", "TEST ONLY item one"),
    version("it-2", "d1", "d1.i1", "TEST ONLY item two"),
    version("it-3", "d2", "d2.i1", "TEST ONLY item three"),
    version("it-4", "d2", "d2.i1", "TEST ONLY item four"),
    version("it-5", "d2", "d2.i1", "TEST ONLY item five"),
  ];
  seq += 1;
  entries.push({
    seq,
    kind: "language_flag",
    subject: "it-1@v1:k1",
    payload: {
      part: "decision",
      scope: "item",
      itemId: "it-1",
      version: 1,
      dimensionId: null,
      decisionKey: "k1",
      flags: [{ flag: "absolute_term", kind: "attribute", raised: true }],
      round: 0,
      answer: { kind: "boolean", value: true },
      uncertainRule: null,
      criterionVersion: "TEST ONLY",
      modelId: "test-model",
    },
  });
  seq += 1;
  entries.push({
    seq,
    kind: "language_flag",
    subject: "it-1@v1:k1:quote",
    payload: {
      part: "quote",
      itemId: "it-1",
      version: 1,
      decisionKey: "k1",
      quote: "TEST ONLY quote",
      modelId: "test-model",
    },
  });
  return entries;
}

export function testContentPanelOutput(
  report: LiteratureReport,
): ContentPanelOutput {
  const row = (itemId: string, dropped: boolean) => ({
    itemId,
    version: 1,
    a: 3,
    n: 3,
    uncertain: 0,
    iCvi: 1,
    kappaStar: 1,
    c: null,
    d: null,
    verdict: dropped ? ("fail" as const) : ("pass" as const),
    failed: dropped ? ["relevance"] : [],
    dropped,
  });
  return {
    report,
    responseFormat: RESPONSE_FORMAT,
    round: 0,
    activeItemIds: ["it-1", "it-2", "it-3", "it-4"],
    droppedItemIds: ["it-5"],
    panel: [
      { judgeId: "judge_1", vendor: "test-vendor-a", modelId: "test-model-a" },
      { judgeId: "judge_2", vendor: "test-vendor-b", modelId: "test-model-b" },
    ],
    uncertainRule: "count_as_not_relevant",
    attainableICviValues: [0, 1],
    revisionRoundsUsed: 0,
    sCviAve: 1,
    sCviMeetsThreshold: true,
    items: [
      row("it-1", false),
      row("it-2", false),
      row("it-3", false),
      row("it-4", false),
      row("it-5", true),
    ],
    copyKeys: {
      label: "labels.llm_content_screening",
      statement: "statements.llm_judges",
    },
  };
}

export function testStructuralOutput(
  report: LiteratureReport,
  selected: string[] = ["it-1", "it-2", "it-3"],
): StructuralOutput {
  return {
    report,
    responseFormat: RESPONSE_FORMAT,
    round: 0,
    selectedItemIds: selected,
    reserveItemIds: ["it-4"],
    removed: { uva: ["it-5"], bootega: [] },
    nmi: { initial: 0.5, final: 0.75 },
    nmiDrop: false,
    embedding: { provider: "test-provider", model: "test-embedding", dimensions: 8 },
    copyKeys: {
      label: "labels.structural_screening",
      statement: "statements.structural_screening",
    },
  };
}

function simulationInput(
  report: LiteratureReport,
  over: Partial<SimulationInput> = {},
): SimulationInput {
  return {
    report,
    responseFormat: RESPONSE_FORMAT,
    round: 0,
    selectedItemIds: ["it-1", "it-2", "it-3"],
    skipped: false,
    rehearsal: {
      rehearsalId: "44444444-4444-4444-8444-444444444444",
      outcome: "success",
      personaCount: 10,
      converged: true,
      loadingsPositive: 3,
      itemCount: 3,
      rehearsalPassed: true,
    },
    copyKeys: {
      label: "labels.simulation",
      ladder: "validity_ladder.technical_rehearsal",
    },
    ...over,
  };
}

function baseSource(over: Partial<ReportSource> = {}): ReportSource {
  const report = testLiteratureReport();
  return {
    runId: TEST_RUN_ID,
    creatorRole: "scientist",
    input: simulationInput(report),
    simulationAttemptId: TEST_ATTEMPT_IDS[2],
    contentPanel: {
      attemptId: TEST_ATTEMPT_IDS[0],
      output: testContentPanelOutput(report),
    },
    structural: {
      attemptId: TEST_ATTEMPT_IDS[1],
      output: testStructuralOutput(report),
    },
    pool: buildPoolRecord(poolEntries()),
    dropped: [
      {
        item_ref: "it-5@v1",
        stage: "structural_screening",
        reason: "uva_redundant",
        metric_values: { partner: "it-3", wto: 0.5 },
        threshold_value: 0.25,
        config_hash: "TEST ONLY hash",
        created_at: "2026-01-01T00:00:01.000Z",
      },
    ],
    decisions: [
      {
        stage: "content_panel",
        decision: "TEST ONLY decision",
        rationale: "TEST ONLY rationale",
        details: null,
        created_at: "2026-01-01T00:00:02.000Z",
      },
    ],
    interrupts: [],
    modelUse: [
      {
        stage: "content_panel",
        judge_id: "judge_1",
        prompt_stage: "content_panel",
        prompt_version: "v-test",
        vendor: "test-vendor-a",
        model_id: "test-model-a",
        model_version: null,
        temperature: 0,
        calls: 4,
      },
    ],
    rehearsal: {
      round: 0,
      labelText: "TEST ONLY rehearsal label",
      results: { outcome: "success", personaCount: 10 },
    },
    configSnapshot: {
      hashes: { "TEST ONLY.yaml": "TEST ONLY hash" },
      values: [{ file: "TEST ONLY.yaml", key: "test.key", value: 1 }],
    },
    ...over,
  };
}

/** Full run: every rung reached, one dropped row, one flag, one reserve item. */
export function fullSource(): ReportSource {
  return baseSource();
}

/** Rehearsal skipped: simulation input has `skipped` true and no rehearsal. */
export function skippedRehearsalSource(): ReportSource {
  const report = testLiteratureReport();
  return baseSource({
    input: simulationInput(report, { skipped: true, rehearsal: null }),
    rehearsal: null,
  });
}

/** Empty selection: the structural output selects nothing. */
export function emptySelectionSource(): ReportSource {
  const report = testLiteratureReport();
  return baseSource({
    input: simulationInput(report, { selectedItemIds: [] }),
    structural: {
      attemptId: TEST_ATTEMPT_IDS[1],
      output: testStructuralOutput(report, []),
    },
  });
}

export const TEST_ONLY_RUN_REPORT: RunReport = buildRunReport(
  fullSource(),
  TEST_GENERATED_AT,
);

/** A fake attacher: returns the same id for the same run, records each call. */
export function fakeAttacher() {
  const calls: { runId: string; tier: number }[] = [];
  const ids: Record<string, string> = {};
  return {
    calls,
    attach: async (runId: string, _draft: unknown, tier: number) => {
      calls.push({ runId, tier });
      ids[runId] ??= TEST_SCALE_ID;
      return ids[runId];
    },
  };
}
