/**
 * Content_Panel payload, output and subject shapes (content-panel design
 * "Rating subjects and payloads"). Pure: no config read, no IO.
 */
import { z } from "zod";

import { literatureReportSchema } from "../literature/schemas";
import { ITEM_ID_PATTERN, responseFormatSchema } from "./pool-port";

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);
const versionSchema = z.number().int().positive();
const roundSchema = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

const uncertainRuleSchema = z.enum([
  "count_as_not_relevant",
  "exclude_from_denominator",
]);
const comparisonSchema = z.enum(["gte", "gt"]);

const judgeFields = {
  judgeId: z.string().min(1),
  vendor: z.string().min(1),
  modelId: z.string().min(1),
  itemId: itemIdSchema,
  version: versionSchema,
};

export const panelRatingPayloadSchema = z.discriminatedUnion("criterion", [
  z.strictObject({
    criterion: z.literal("relevance"),
    ...judgeFields,
    answer: z.string().min(1),
    round: roundSchema,
  }),
  z.strictObject({
    criterion: z.literal("distinctiveness"),
    ...judgeFields,
    targetId: z.string().min(1),
    answer: z.string().min(1),
    round: roundSchema,
  }),
  z.strictObject({
    criterion: z.literal("verdict"),
    itemId: itemIdSchema,
    version: versionSchema,
    round: roundSchema,
    a: count,
    n: count,
    uncertain: count,
    uncertainRule: uncertainRuleSchema,
    iCvi: z.number().nullable(),
    pc: z.number().nullable(),
    kappaStar: z.number().nullable(),
    thresholds: z.strictObject({
      iCvi: z.number(),
      iCviCmp: comparisonSchema,
      kappaStar: z.number(),
      kappaStarCmp: comparisonSchema,
    }),
    verdict: z.enum(["pass", "fail"]),
    failed: z.array(z.string()),
  }),
]);

export type PanelRatingPayload = z.infer<typeof panelRatingPayloadSchema>;

export const contentPanelOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  round: roundSchema,
  activeItemIds: z.array(itemIdSchema),
  /** Dropped in this attempt. */
  droppedItemIds: z.array(itemIdSchema),
  panel: z.array(
    z.strictObject({
      judgeId: z.string(),
      vendor: z.string(),
      modelId: z.string(),
    }),
  ),
  uncertainRule: uncertainRuleSchema,
  attainableICviValues: z.array(z.number()),
  /** Distinct `round` values among this run's revision_request entries. */
  revisionRoundsUsed: count,
  sCviAve: z.number().nullable(),
  /** Null when `sCviAve` is null. */
  sCviMeetsThreshold: z.boolean().nullable(),
  items: z.array(
    z.strictObject({
      itemId: itemIdSchema,
      version: versionSchema,
      a: z.number().int(),
      n: z.number().int(),
      uncertain: z.number().int(),
      iCvi: z.number().nullable(),
      kappaStar: z.number().nullable(),
      c: z.null(),
      d: z.null(),
      verdict: z.enum(["pass", "fail"]),
      failed: z.array(z.string()),
      dropped: z.boolean(),
    }),
  ),
  copyKeys: z.strictObject({
    label: z.literal("labels.llm_content_screening"),
    statement: z.literal("statements.llm_judges"),
  }),
});

export type ContentPanelOutput = z.infer<typeof contentPanelOutputSchema>;

/**
 * `judge_<n>:<itemId>@v<version>:<criterion>[:<targetId>]`. Must equal the
 * strings item-pool's `expectedSubject` accepts for a panel_rating entry.
 * The target id is appended for distinctiveness ratings only.
 */
export function ratingSubject(
  judge: number,
  itemId: string,
  version: number,
  criterion: "relevance" | "distinctiveness",
  targetId?: string,
): string {
  const tail =
    criterion === "distinctiveness" && targetId !== undefined
      ? `${criterion}:${targetId}`
      : criterion;
  return `judge_${judge}:${itemId}@v${version}:${tail}`;
}

/** `panel:<itemId>@v<version>:verdict`. */
export function verdictSubject(itemId: string, version: number): string {
  return `panel:${itemId}@v${version}:verdict`;
}
