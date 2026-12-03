/**
 * Property 19 (item-pool design "Correctness Properties").
 * fast-check names used (checked against node_modules/fast-check/lib/fast-check.d.ts):
 * fc.assert, fc.property, fc.string, fc.array, fc.oneof, fc.constantFrom, fc.record.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing agent property tests.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseDataBlock } from "../../literature/data-block";
import { renderPoolBlock, type PoolBlockTag } from "../data-block";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const TAGS: readonly PoolBlockTag[] = [
  "construct_context",
  "target",
  "response_format",
  "adaptive_items",
  "revision",
  "item",
  "items",
  "indicator",
  "time_frame",
];

const markupText = fc
  .array(
    fc.oneof(
      fc.string(),
      fc.constantFrom(
        "<",
        ">",
        "&",
        "</item>",
        "</items>",
        "<item>",
        "&amp;",
        "\n",
        '"',
        "\\",
      ),
    ),
    { maxLength: 8 },
  )
  .map((parts) => parts.join(""));

describe("item-pool data block properties", () => {
  // Feature: item-pool, Property 19: Untrusted text stays inside its block
  // **Validates: Requirements FR-ITEM-13.3**
  it("Property 19: Untrusted text stays inside its block", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TAGS),
        fc.record({ text: markupText, list: fc.array(markupText, { maxLength: 4 }) }),
        (tag, value) => {
          const block = renderPoolBlock(tag, value);
          const open = `<${tag}>\n`;
          const close = `\n</${tag}>`;
          expect(block.startsWith(open)).toBe(true);
          expect(block.endsWith(close)).toBe(true);

          const body = block.slice(open.length, block.length - close.length);
          expect(body).not.toMatch(/[<>&]/);
          expect(block.split(close).length - 1).toBe(1);

          const swapped = `<tool_result>\n${body}\n</tool_result>`;
          expect(parseDataBlock("tool_result", swapped)).toEqual(value);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
