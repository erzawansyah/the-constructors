/**
 * TEST ONLY fixtures for the Language_Reviewer live script. The six items are
 * written to trip or pass language flags; none is a published item and none is
 * the result of any research. Every text is labeled TEST ONLY.
 */
import type { ItemWriterOutput } from "../../item-writer/schemas";
import { testLiteratureReport } from "../../item-writer/live/fixtures";
import { itemVersionSubject } from "../../pool/subjects";
import type { ItemVersion, NewPoolEntry } from "../../pool/schemas";

type Spec = Pick<
  ItemVersion,
  "text" | "dimensionId" | "indicatorId" | "feature"
>;

const SPECS: readonly Spec[] = [
  {
    text: "TEST ONLY: On Sunday evenings I feel uneasy about the coming week.",
    dimensionId: "d1",
    indicatorId: "d1.i1",
    feature: "feeling",
  },
  {
    text: "TEST ONLY: I feel uneasy and I also lose sleep on Sunday evenings.",
    dimensionId: "d1",
    indicatorId: "d1.i1",
    feature: "feeling",
  },
  {
    text: "TEST ONLY: I do not stop thinking about work on Sunday evenings.",
    dimensionId: "d1",
    indicatorId: "d1.i2",
    feature: "behaviour",
  },
  {
    text: "TEST ONLY: I check my work messages before the week begins.",
    dimensionId: "d1",
    indicatorId: "d1.i2",
    feature: "behaviour",
  },
  {
    text: "TEST ONLY: I believe I can handle what Monday brings.",
    dimensionId: "d2",
    indicatorId: "d2.i1",
    feature: "self_belief",
  },
  {
    text: "TEST ONLY: Occasionally I sometimes feel somewhat tense when a week is about to start.",
    dimensionId: "d2",
    indicatorId: "d2.i1",
    feature: "feeling",
  },
];

export const TEST_ITEM_IDS: readonly string[] = SPECS.map((_, i) => `it-${i + 1}`);

/** Version-1 pool entries of the six TEST ONLY items. */
export function testPoolEntries(): readonly NewPoolEntry[] {
  return SPECS.map((spec, i): NewPoolEntry => {
    const payload: ItemVersion = {
      itemId: `it-${i + 1}`,
      version: 1,
      ...spec,
      direction: "aligned",
      context: "global",
      origin: "ai_initial",
      round: 1,
      basedOnVersion: null,
    };
    return {
      kind: "item_version",
      subject: itemVersionSubject(payload),
      payload,
    };
  });
}

/** TEST ONLY Item_Writer output for the six items. */
export function testItemWriterOutput(): ItemWriterOutput {
  return {
    report: testLiteratureReport("scientist"),
    responseFormat: {
      min_option: 1,
      max_option: 2,
      options: [
        { value: 1, label: "TEST ONLY: disagree" },
        { value: 2, label: "TEST ONLY: agree" },
      ],
    },
    plan: {
      dimensions: [
        {
          dimensionId: "d1",
          poolTarget: 4,
          indicators: [
            { indicatorId: "d1.i1", count: 2 },
            { indicatorId: "d1.i2", count: 2 },
          ],
        },
        {
          dimensionId: "d2",
          poolTarget: 2,
          indicators: [{ indicatorId: "d2.i1", count: 2 }],
        },
      ],
      total: 6,
    },
    round: 1,
    activeItemIds: [...TEST_ITEM_IDS],
    changedItemIds: [...TEST_ITEM_IDS],
  };
}
