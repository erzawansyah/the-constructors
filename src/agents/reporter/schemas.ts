/**
 * Run_Report, Draft_Scale and Reporter output schemas (report-and-review
 * task 2.2, FR-REP-06, FR-REP-16, FR-REP-24 to FR-REP-38). Pure: no config
 * read, no IO. Every object is strict. The Literature_Report parts follow
 * `src/agents/literature/schemas.ts`; fields that may be absent are optional.
 *
 * `rehearsalResultsSchema` is the one of `src/agents/simulation/schemas.ts`.
 */
import { z } from "zod";

import { ITEM_ID_PATTERN, responseFormatSchema } from "./pool-port";

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);
const nullableNumber = z.number().nullable();
const count = z.number().int().nonnegative();

const statement = z.strictObject({
  text: z.string().min(1),
  citations: z.array(z.string()),
  modelKnowledge: z.boolean(),
  emptySearchBasis: z.array(z.string()),
});

const rungEvidence = z.strictObject({
  rung: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  stage: z.enum(["content_panel", "structural_screening", "simulation"]),
  evidence: z.boolean(),
  attemptId: z.uuid().nullable(),
  skipped: z.boolean().optional(),
  rehearsalPassed: z.boolean().optional(),
});

const citedWork = z.strictObject({
  workKey: z.string().min(1),
  title: z.string().min(1),
  authors: z.array(z.string()),
  year: z.number().int().nullable(),
  doi: z.string().nullable(),
});

const existingScale = z.strictObject({
  id: z.string(),
  name: z.string(),
  constructMeasured: z.string(),
  note: z.string().min(1).optional(),
  workKey: z.string(),
  doi: z.string().nullable(),
  doiStatus: z.enum(["verified", "unverified"]),
  crossrefTitle: z.string().nullable(),
  licenseStatus: z.literal("unknown"),
  catalogScaleId: z.uuid().nullable(),
  match: z.enum(["true", "false", "uncertain"]),
});

const theoryChoice = z.strictObject({
  id: z.string(),
  point: z.string(),
  alternatives: z.array(statement).min(2),
  briefField: z.string().nullable().optional(),
  briefAlternativeIndex: z.number().int().min(0).nullable().optional(),
  resolution: z.discriminatedUnion("by", [
    z.strictObject({
      by: z.literal("creator"),
      alternativeIndex: z.number().int().min(0),
      interruptId: z.uuid(),
    }),
    z.strictObject({
      by: z.literal("committee"),
      alternativeIndex: z.number().int().min(0),
      decisionId: z.uuid(),
      followedBrief: z.literal(true).optional(),
      rationale: z.string().min(1).optional(),
    }),
  ]),
});

const frameworkDimension = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  definition: statement,
  indicators: z
    .array(z.strictObject({ id: z.string().min(1), description: statement }))
    .min(1),
});

const reportItem = z.strictObject({
  itemId: itemIdSchema,
  text: z.string().min(1),
  dimensionId: z.string().min(1),
  dimensionName: z.string().min(1),
  indicatorId: z.string().min(1),
  feature: z.string().min(1),
  context: z.string().min(1),
  origin: z.string().min(1),
  versionCount: z.number().int().positive(),
  labelAiWritten: z.literal(true),
});

const reserveItem = z.strictObject({
  itemId: itemIdSchema,
  text: z.string().min(1),
  dimensionId: z.string().min(1),
  dimensionName: z.string().min(1),
  indicatorId: z.string().min(1),
});

const droppedRow = z.strictObject({
  itemRef: z.string().min(1),
  itemText: z.string().nullable(),
  stage: z.string().min(1),
  reason: z.string().min(1),
  metricValues: z.json().nullable(),
  thresholdValue: nullableNumber,
  configHash: z.string().nullable(),
  createdAt: z.string(),
});

const flagRow = z.strictObject({
  itemId: itemIdSchema,
  version: z.number().int().positive(),
  flag: z.string().min(1),
  kind: z.enum(["defect", "attribute"]),
  raised: z.boolean(),
  uncertain: z.boolean(),
  quote: z.string().nullable(),
});

const panelSection = z.strictObject({
  judges: z.array(
    z.strictObject({
      judgeId: z.string(),
      vendor: z.string(),
      modelId: z.string(),
    }),
  ),
  uncertainRule: z.string().min(1),
  sCviAve: nullableNumber,
  sCviMeetsThreshold: z.boolean().nullable(),
  revisionRoundsUsed: count,
  items: z.array(
    z.strictObject({
      itemId: itemIdSchema,
      version: z.number().int().positive(),
      a: z.number().int(),
      n: z.number().int(),
      uncertain: z.number().int(),
      iCvi: nullableNumber,
      kappaStar: nullableNumber,
      c: z.null(),
      d: z.null(),
      verdict: z.enum(["pass", "fail"]),
      failed: z.array(z.string()),
      dropped: z.boolean(),
    }),
  ),
});

const removal = z.strictObject({
  itemId: itemIdSchema,
  metricValues: z.json().nullable(),
});

const structuralSection = z.strictObject({
  embedding: z.strictObject({
    provider: z.string(),
    model: z.string(),
    dimensions: z.number().int().positive(),
  }),
  removed: z.strictObject({
    uva: z.array(removal),
    bootega: z.array(removal),
  }),
  nmi: z.strictObject({ initial: nullableNumber, final: nullableNumber }),
  nmiDrop: z.boolean(),
  selectedItemIds: z.array(itemIdSchema),
  reserveItemIds: z.array(itemIdSchema),
});

const decisionRow = z.strictObject({
  stage: z.string(),
  decision: z.string().nullable(),
  rationale: z.string(),
  details: z.json().nullable(),
  createdAt: z.string(),
});

const questionRow = z.strictObject({
  stage: z.string(),
  question: z.string(),
  options: z.json().nullable(),
  answer: z.json().nullable(),
  purpose: z.string().nullable(),
  createdAt: z.string(),
  answeredAt: z.string().nullable(),
});

const modelUse = z.strictObject({
  stage: z.string(),
  judgeId: z.string().nullable(),
  promptStage: z.string().nullable(),
  promptVersion: z.string().nullable(),
  vendor: z.string().nullable(),
  modelId: z.string().nullable(),
  modelVersion: z.string().nullable(),
  temperature: nullableNumber,
  calls: count,
});

export const runReportSchema = z.strictObject({
  reportVersion: z.literal(1),
  runId: z.uuid(),
  generatedAt: z.iso.datetime(),
  creatorRole: z.enum(["scientist", "business"]),
  tier: z.number().int().min(0).max(3),
  evidence: z.array(rungEvidence).length(3),
  disclaimers: z.strictObject({
    screeningDraft: z.literal("screening_draft_disclaimer"),
    business: z.literal("business_disclaimer").nullable(),
  }),
  brief: z.strictObject({
    constructName: z.string(),
    constructDefinition: z.string(),
    targetPopulation: z.string(),
    timeFrame: z.string(),
    classification: z.enum(["clinical", "non_clinical"]),
    interviewTurns: z.number().int(),
  }),
  framework: z.strictObject({
    revisedAfterTheory: z.literal(true).optional(),
    definition: statement,
    dimensions: z.array(frameworkDimension),
  }),
  works: z.array(citedWork),
  existingScales: z.strictObject({
    found: z.array(existingScale),
    gate: z.strictObject({
      asked: z.boolean(),
      choice: z.literal("build_new").nullable(),
    }),
  }),
  theoryChoices: z.array(theoryChoice),
  items: z.array(reportItem),
  reserve: z.array(reserveItem),
  dropped: z.array(droppedRow),
  flags: z.array(flagRow),
  panel: panelSection.nullable(),
  structural: structuralSection.nullable(),
  rehearsal: z.strictObject({
    skipped: z.boolean(),
    labelText: z.string().nullable(),
    outcome: z.enum(["success", "warning", "cfa_error"]).nullable(),
    personaCount: z.number().int().nullable(),
    converged: z.boolean().nullable(),
    results: z.json().nullable(),
  }),
  decisions: z.array(decisionRow),
  questions: z.array(questionRow),
  models: z.array(modelUse),
  config: z.strictObject({
    hashes: z.record(z.string(), z.string()),
    values: z.array(
      z.strictObject({ file: z.string(), key: z.string(), value: z.json() }),
    ),
  }),
});
export type RunReport = z.infer<typeof runReportSchema>;

export const reporterOutputSchema = z.strictObject({
  report: runReportSchema,
  scaleId: z.uuid(),
  validityTier: z.number().int().min(0).max(3),
});
export type ReporterOutput = z.infer<typeof reporterOutputSchema>;

export const draftScaleSchema = z.strictObject({
  name: z.string().min(1),
  construct_name: z.string().min(1),
  items: z
    .array(
      z.strictObject({
        id: itemIdSchema,
        text: z.string().min(1),
        dimension: z.string().min(1),
        reverse_keyed: z.literal(false),
        origin: z.string().min(1),
        indicator_id: z.string().min(1),
      }),
    )
    .min(1),
  dimensions: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        definition: z.string().min(1),
        indicators: z.array(z.string().min(1)),
      }),
    )
    .min(1),
  response_format: responseFormatSchema,
  construct_framework: z.json(),
});
export type DraftScale = z.infer<typeof draftScaleSchema>;

// The stored rehearsal results keep the schema of the simulation stage.
export {
  rehearsalResultsSchema,
  type RehearsalResults,
} from "../simulation/schemas";
