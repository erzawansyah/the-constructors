// Feature: ui-shell, Property 1: Copy placeholder round-trip
/**
 * Property 1 (Requirements 1.4, 7.3). For any copy text containing a set of
 * `{lower_snake_case}` placeholders and any mapping that supplies a string or
 * number value for each, `fillPlaceholders` returns a string in which every
 * placeholder token is replaced by its value and no placeholder token remains.
 *
 * Model: the generator keeps the text as data (literal segments interleaved
 * with placeholder names), so the expected output is built from the model by
 * concatenation and never by parsing the generated text.
 *
 * Literal segments and string values contain no `{` or `}`, so no token can
 * form outside the generated placeholders. A value containing a token is the
 * single-pass case, which the "no token remains" clause does not cover.
 *
 * Arbitrary names checked against the installed fast-check 4.11.0 type
 * definitions: `uniqueArray`, `stringMatching`, `string`, `oneof`, `integer`,
 * `double`, `array`, `record`, `nat`, `tuple`, `constant`, `shuffledSubarray`,
 * `chain`, `assert`, `property`.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fillPlaceholders, type PlaceholderValues } from "../interpolate";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const KEY = "test_only.round_trip"; // TEST ONLY

/** Same token shape the schema enforces and `interpolate.ts` matches. */
const TOKEN = /\{[a-z_]+\}/;

const placeholderName = fc.stringMatching(/^[a-z_]{1,12}$/);

/** Text with no brace, so it cannot create or break a token. */
const braceFree = fc
  .string({ maxLength: 20 })
  .map((s) => s.replace(/[{}]/g, ""));

const placeholderValue: fc.Arbitrary<string | number> = fc.oneof(
  braceFree,
  fc.integer(),
  fc.double({ noNaN: true }),
);

type Segment = { readonly literal: string; readonly nameIndex: number };
type Model = {
  readonly names: readonly string[];
  readonly values: readonly (string | number)[];
  readonly segments: readonly Segment[];
  readonly tail: string;
};

const model: fc.Arbitrary<Model> = fc
  .uniqueArray(placeholderName, { minLength: 1, maxLength: 6 })
  .chain((names) =>
    fc.record({
      names: fc.constant(names),
      values: fc.tuple(...names.map(() => placeholderValue)),
      // At least one segment per name, so the text uses every placeholder.
      segments: fc
        .array(
          fc.record({
            literal: braceFree,
            nameIndex: fc.nat({ max: names.length - 1 }),
          }),
          { maxLength: 8 },
        )
        .map((extra) => [
          ...names.map((_, nameIndex) => ({ literal: "", nameIndex })),
          ...extra,
        ])
        .chain((all) => fc.shuffledSubarray(all, { minLength: all.length })),
      tail: braceFree,
    }),
  );

function textOf(m: Model): string {
  return (
    m.segments.map((s) => `${s.literal}{${m.names[s.nameIndex]}}`).join("") +
    m.tail
  );
}

function expectedOf(m: Model): string {
  return (
    m.segments
      .map((s) => `${s.literal}${String(m.values[s.nameIndex])}`)
      .join("") + m.tail
  );
}

function valuesOf(m: Model): PlaceholderValues {
  return Object.fromEntries(m.names.map((name, i) => [name, m.values[i]]));
}

describe("Feature: ui-shell, Property 1: Copy placeholder round-trip", () => {
  it("replaces every placeholder with its value and leaves no token", () => {
    fc.assert(
      fc.property(model, (m) => {
        const result = fillPlaceholders(KEY, textOf(m), valuesOf(m));
        expect(result).toBe(expectedOf(m));
        expect(TOKEN.test(result)).toBe(false);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
