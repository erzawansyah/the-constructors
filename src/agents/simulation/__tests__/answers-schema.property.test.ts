/**
 * Properties 9 and 10 of structural-and-rehearsal.
 * fast-check names used: fc.assert, fc.property, fc.integer, fc.uniqueArray, fc.array, fc.nat. Seed fixed, values TEST ONLY.
 * **Validates: Requirements FR-SIM-16, FR-SIM-18**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildAnswersSchema, mapAnswersToValues, positionKeys } from "../answers-schema";

const SEED = 20260101; // TEST ONLY
const RUNS = 100; // TEST ONLY

const labelsArb = fc.uniqueArray(fc.stringMatching(/^[A-Za-z]{3,10}$/), { minLength: 2, maxLength: 7 });

describe("answers-schema properties", () => {
  // Feature: structural-and-rehearsal, Property 9: Answer schema
  it("Property 9: accepts exactly complete objects with known labels", () => {
    fc.assert(
      fc.property(labelsArb, fc.integer({ min: 1, max: 12 }), fc.nat(), fc.nat(), (labels, n, p, q) => {
        const keys = positionKeys(n);
        const schema = buildAnswersSchema(keys, labels as [string, ...string[]]);
        const answers: Record<string, string> = {};
        keys.forEach((k, i) => (answers[k] = labels[(i + p) % labels.length]!));
        expect(schema.safeParse({ answers }).success).toBe(true);

        const missing = { ...answers };
        delete missing[keys[q % n]!];
        expect(schema.safeParse({ answers: missing }).success).toBe(false);
        expect(schema.safeParse({ answers: { ...answers, extraKey: labels[0] } }).success).toBe(false);
        expect(schema.safeParse({ answers: { ...answers, [keys[q % n]!]: "not-a-label-9" } }).success).toBe(false);
        expect(schema.safeParse({ answers, extra: 1 }).success).toBe(false);
      }),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  // Feature: structural-and-rehearsal, Property 10: Label to value mapping
  it("Property 10: mapping is total, uses option values and is monotone", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: -20, max: 20 }), { minLength: 2, maxLength: 7 }),
        fc.array(fc.nat(), { minLength: 1, maxLength: 12 }),
        (rawValues, picks) => {
          const values = rawValues.slice().sort((a, b) => a - b);
          const options = values.map((value, i) => ({ value, label: `Label${i}` }));
          const keyToItemId: Record<string, string> = {};
          const answers: Record<string, string> = {};
          const idx: number[] = [];
          picks.forEach((p, i) => {
            keyToItemId[`q${i + 1}`] = `it-${i + 1}`;
            idx.push(p % options.length);
            answers[`q${i + 1}`] = options[idx[i]!]!.label;
          });
          const out = mapAnswersToValues({ answers, keyToItemId, options });
          expect(Object.keys(out).sort()).toEqual(Object.values(keyToItemId).sort());
          idx.forEach((oi, i) => expect(out[`it-${i + 1}`]).toBe(options[oi]!.value));
          for (let a = 0; a < idx.length; a++)
            for (let b = 0; b < idx.length; b++)
              if (idx[a]! <= idx[b]!) expect(out[`it-${a + 1}`]!).toBeLessThanOrEqual(out[`it-${b + 1}`]!);
        },
      ),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });
});
