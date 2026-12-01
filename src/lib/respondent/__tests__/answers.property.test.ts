// Feature: ui-shell, Property 4: Answers object covers exactly the items with valid values
/**
 * Property 4 (Requirement 8.8). For any scale item list and any selection of
 * one option per item, `buildAnswers` returns an object whose own keys equal
 * the set of item ids and whose values each equal one of the scale's
 * `response_format.options` values (and the value selected for that item).
 *
 * Generators follow the shapes the scale triggers accept
 * (supabase/migrations/20261130123723_respondent_feedback_and_option_labels.sql):
 * item ids are unique non-empty strings, option values are JSON numbers.
 * Ids are drawn freely and from names that collide with `Object.prototype`
 * members (`__proto__`, `constructor`, ...) because the trigger accepts them.
 * Selections may also hold extra keys that are not item ids, so "exactly"
 * is checked, not only "at least".
 *
 * fast-check 4.11.0 (node_modules/fast-check/package.json); arbitraries used:
 * fc.uniqueArray, fc.string, fc.constantFrom, fc.oneof, fc.integer, fc.double,
 * fc.nat, fc.array, fc.tuple.
 *
 * All items, options and selections are TEST ONLY generated data.
 * Seed: fixed at 20260105 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildAnswers, type SubmissionOption } from "../submission";

const SEED = 20260105; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

/** TEST ONLY ids: free strings plus names of Object.prototype members. */
const idArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 12 }),
  fc.constantFrom("__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"),
);

/** TEST ONLY option values: finite JSON numbers, mostly Likert-like integers. */
const optionValueArb = fc.oneof(
  fc.integer({ min: -10, max: 10 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
);

const caseArb = fc
  .tuple(
    fc.uniqueArray(idArb, { minLength: 1, maxLength: 30 }),
    fc.uniqueArray(optionValueArb, {
      minLength: 1,
      maxLength: 9,
      comparator: "SameValueZero",
    }),
  )
  .chain(([ids, values]) => {
    const options: SubmissionOption[] = values.map((value, i) => ({
      value,
      label: `TEST ONLY ${i}`,
    }));
    return fc
      .tuple(
        fc.array(fc.nat({ max: values.length - 1 }), {
          minLength: ids.length,
          maxLength: ids.length,
        }),
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 12 }), { maxLength: 5 }),
        fc.nat({ max: values.length - 1 }),
      )
      .map(([picks, extraKeys, extraPick]) => {
        const entries: [string, number][] = ids.map((id, i) => [id, values[picks[i]]]);
        for (const key of extraKeys) {
          if (!ids.includes(key)) entries.push([key, values[extraPick]]);
        }
        return {
          items: ids.map((id) => ({ id })),
          options,
          // Object.fromEntries defines own properties, so "__proto__" is a key.
          selections: Object.fromEntries(entries) as Record<string, number>,
        };
      });
  });

describe("Feature: ui-shell, Property 4: Answers object covers exactly the items with valid values", () => {
  it("has own keys equal to the item ids and each value an option value", () => {
    fc.assert(
      fc.property(caseArb, ({ items, options, selections }) => {
        const answers = buildAnswers(items, selections, options);
        const ids = items.map((item) => item.id);
        const optionValues = options.map((option) => option.value);

        expect([...Object.keys(answers)].sort()).toEqual([...ids].sort());
        for (const id of ids) {
          expect(hasOwn(answers, id)).toBe(true);
          const value = (answers as Record<string, unknown>)[id];
          expect(typeof value).toBe("number");
          expect(optionValues).toContain(value);
          expect(value).toBe(selections[id]);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
