/**
 * Property 1 (item-pool design "Correctness Properties").
 * fast-check names used (checked against node_modules/fast-check/lib/fast-check.d.ts):
 * fc.assert, fc.property, fc.integer, fc.string, fc.uniqueArray.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing agent property tests.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  ITEM_ID_PATTERN,
  formatItemId,
  nextItemNumber,
  parseItemId,
} from "../ids";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;

describe("item-pool ids properties", () => {
  // Feature: item-pool, Property 1: Item ids round-trip and never repeat
  // **Validates: Requirements FR-ITEM-3.2**
  it("Property 1: Item ids round-trip and never repeat", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
        fc.string(),
        fc.uniqueArray(fc.integer({ min: 1, max: 1_000_000 }), {
          maxLength: 30,
        }),
        (n, text, usedNumbers) => {
          // format / parse round trip, and the id matches the pattern
          const id = formatItemId(n);
          expect(ITEM_ID_PATTERN.test(id)).toBe(true);
          expect(parseItemId(id)).toBe(n);

          // a string that does not match the pattern is rejected, named
          if (!ITEM_ID_PATTERN.test(text)) {
            expect(() => parseItemId(text)).toThrow(JSON.stringify(text));
          }

          // nextItemNumber is max + 1 (or 1) and never reuses a used number
          const used = usedNumbers.map(formatItemId);
          const next = nextItemNumber(used);
          expect(next).toBe(
            usedNumbers.length === 0 ? 1 : Math.max(...usedNumbers) + 1,
          );
          expect(usedNumbers).not.toContain(next);

          // allocating repeatedly never repeats
          const grown = [...used];
          const seen = new Set(usedNumbers);
          for (let i = 0; i < 3; i++) {
            const k = nextItemNumber(grown);
            expect(seen.has(k)).toBe(false);
            seen.add(k);
            grown.push(formatItemId(k));
          }
        },
      ),
      PARAMS,
    );
  });

  it("rejects non-positive and unsafe numbers", () => {
    for (const n of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => formatItemId(n)).toThrow();
    }
  });
});
