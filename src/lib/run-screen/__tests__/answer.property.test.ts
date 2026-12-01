/**
 * run-screen property test for buildAnswer (design "Correctness Properties").
 *
 * fast-check API checked against the installed fast-check 4.11.0 types
 * (lib/cjs/fast-check.d.ts): fc.assert, fc.property, fc.array, fc.string,
 * fc.integer, fc.double, fc.constantFrom, fc.oneof, fc.nat, fc.tuple.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { buildAnswer } from "../answer";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const PARAMS = { seed: SEED, numRuns: NUM_RUNS };

// Option strings: arbitrary text, HTML-like text, and a small pool that forces duplicates.
const optionArb = fc.oneof(
  fc.string(),
  fc.constantFrom(
    "<b>yes</b>",
    "<script>alert(1)</script>",
    "&amp; <img src=x onerror=1>",
    "yes",
    "yes",
    "",
    " ",
  ),
);
const optionsArb = fc.array(optionArb, { minLength: 1, maxLength: 12 });

const WHITESPACE = [" ", "\t", "\n", "\r", "\u00a0", "\u2003", "\u3000"];
const whitespaceOnlyArb = fc
  .array(fc.constantFrom(...WHITESPACE), { maxLength: 10 })
  .map((chars) => chars.join(""));
const nonBlankTextArb = fc.oneof(
  fc.string().filter((s) => s.trim() !== ""),
  fc.constantFrom("<b>x</b>", "  padded  ", "\tTEST ONLY\n"),
);
const anyTextArb = fc.oneof(fc.string(), whitespaceOnlyArb, nonBlankTextArb);

describe("run-screen Property 10: Answer builder", () => {
  // Feature: run-screen, Property 10: Answer builder
  // Validates: Requirements 7.2, 7.3, 7.4, 7.5
  it("with options, a valid index returns that option string unchanged (text ignored)", () => {
    fc.assert(
      fc.property(
        optionsArb,
        fc.nat(),
        anyTextArb,
        (options, pick, text) => {
          const index = pick % options.length;
          const result = buildAnswer(options, { optionIndex: index, text });
          expect(result).toEqual({ ok: true, answer: options[index] });
        },
      ),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 10: Answer builder
  // Validates: Requirements 7.2, 7.3
  it("with options, null, negative, out-of-range or non-integer indexes are refused", () => {
    const badIndexArb = (length: number) =>
      fc.oneof(
        fc.constant(null),
        fc.integer({ min: -1000, max: -1 }),
        fc.integer({ min: length, max: length + 1000 }),
        fc.double().filter((n) => !Number.isInteger(n)),
        fc.constantFrom(
          Number.NaN,
          Number.POSITIVE_INFINITY,
          Number.NEGATIVE_INFINITY,
        ),
      );
    fc.assert(
      fc.property(
        fc.array(optionArb, { maxLength: 12 }),
        fc.nat(),
        anyTextArb,
        (options, salt, text) => {
          const sample = fc.sample(badIndexArb(options.length), {
            seed: SEED + salt,
            numRuns: 5,
          });
          for (const optionIndex of sample) {
            expect(buildAnswer(options, { optionIndex, text })).toEqual({
              ok: false,
            });
          }
        },
      ),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 10: Answer builder
  // Validates: Requirements 7.4
  it("without options, non-blank text is returned unchanged (index ignored)", () => {
    fc.assert(
      fc.property(
        nonBlankTextArb,
        fc.option(fc.integer(), { nil: null }),
        (text, optionIndex) => {
          expect(buildAnswer(null, { optionIndex, text })).toEqual({
            ok: true,
            answer: text,
          });
        },
      ),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 10: Answer builder
  // Validates: Requirements 7.5
  it("without options, empty or whitespace-only text is refused", () => {
    fc.assert(
      fc.property(
        whitespaceOnlyArb,
        fc.option(fc.integer(), { nil: null }),
        (text, optionIndex) => {
          expect(buildAnswer(null, { optionIndex, text })).toEqual({
            ok: false,
          });
        },
      ),
      PARAMS,
    );
  });
});
