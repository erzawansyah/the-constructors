/**
 * Property test for the literature-agent identifiers (design "Identifiers", LD4).
 *
 * Property 9: Identifier round trip. Validates Requirement 4.13.
 *
 * fast-check names used (fc.assert, fc.property, fc.record, fc.integer,
 * fc.constantFrom, fc.oneof, fc.string, fc.nat, fc.uniqueArray, fc.tuple,
 * fc.double) were checked against the installed fast-check 4.11.0
 * node_modules/fast-check/lib/fast-check.d.ts.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed
 * of the existing property tests in src/agents/__tests__/.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  WORK_KEY_PATTERN,
  TOOL_CALL_ID_PATTERN,
  formatToolCallId,
  formatWorkKey,
  nextNumber,
  parseToolCallId,
  parseWorkKey,
} from "../ids";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const positiveSafeArb = fc.oneof(
  fc.integer({ min: 1, max: 1000 }),
  fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  fc.constantFrom(1, Number.MAX_SAFE_INTEGER),
);

const digitsArb = fc.stringMatching(/^[0-9]{1,6}$/);
const wsArb = fc.constantFrom(" ", "\t", "\n", "\u00a0", "\u2003");

/** Strings that never match `<prefix><positive integer without leading zeros>`. */
function nonMatchingArb(prefix: "w-" | "t-"): fc.Arbitrary<string> {
  const other = prefix === "w-" ? "t-" : "w-";
  return fc
    .oneof(
      digitsArb.map((d) => `${prefix}0${d}`), // leading zero
      fc.constant(`${prefix}0`),
      fc.constant(""),
      fc.constant(prefix), // no number
      fc.constant("0"),
      wsArb,
      fc.array(wsArb, { minLength: 1, maxLength: 4 }).map((w) => w.join("")),
      fc.tuple(wsArb, positiveSafeArb).map(([w, n]) => `${w}${prefix}${n}`),
      fc.tuple(positiveSafeArb, wsArb).map(([n, w]) => `${prefix}${n}${w}`),
      positiveSafeArb.map((n) => `${other}${n}`), // other kind's prefix
      positiveSafeArb.map((n) => `x-${n}`), // wrong prefix
      positiveSafeArb.map((n) => `${prefix.toUpperCase()}${n}`), // wrong case
      positiveSafeArb.map((n) => `${n}`), // no prefix
      positiveSafeArb.map((n) => `${prefix}-${n}`), // sign
      positiveSafeArb.map((n) => `${prefix}${n}.5`), // not an integer
      fc
        .string()
        .filter(
          (s) => !WORK_KEY_PATTERN.test(s) && !TOOL_CALL_ID_PATTERN.test(s),
        ),
    )
    .filter((s) =>
      prefix === "w-"
        ? !WORK_KEY_PATTERN.test(s)
        : !TOOL_CALL_ID_PATTERN.test(s),
    );
}

const badNumberArb = fc.oneof(
  fc.integer({ max: 0 }),
  fc.double({ noNaN: false }).filter((x) => !Number.isSafeInteger(x) || x < 1),
  fc.constantFrom(
    0,
    -0,
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ),
);

// Feature: literature-agent, Property 9: Identifier round trip
describe("literature-agent identifier properties", () => {
  it("Property 9: Identifier round trip", () => {
    fc.assert(
      fc.property(
        fc.record({
          n: positiveSafeArb,
          badWork: nonMatchingArb("w-"),
          badTool: nonMatchingArb("t-"),
          badNumber: badNumberArb,
          used: fc.uniqueArray(positiveSafeArb, { maxLength: 30 }),
        }),
        ({ n, badWork, badTool, badNumber, used }) => {
          // format then parse returns the number; the text has the fixed form
          const workKey = formatWorkKey(n);
          const toolId = formatToolCallId(n);
          expect(workKey).toBe(`w-${n}`);
          expect(toolId).toBe(`t-${n}`);
          expect(WORK_KEY_PATTERN.test(workKey)).toBe(true);
          expect(TOOL_CALL_ID_PATTERN.test(toolId)).toBe(true);
          expect(parseWorkKey(workKey)).toBe(n);
          expect(parseToolCallId(toolId)).toBe(n);
          // a Work_Key is not a Tool_Call_Record id and the reverse
          expect(() => parseWorkKey(toolId)).toThrow();
          expect(() => parseToolCallId(workKey)).toThrow();

          // non-matching text throws and the message names the text
          expect(() => parseWorkKey(badWork)).toThrow(JSON.stringify(badWork));
          expect(() => parseToolCallId(badTool)).toThrow(
            JSON.stringify(badTool),
          );

          // format rejects anything but a positive safe integer
          expect(() => formatWorkKey(badNumber)).toThrow();
          expect(() => formatToolCallId(badNumber)).toThrow();

          // nextNumber: one past the largest used number, never one in use
          // when MAX_SAFE_INTEGER is in use, max + 1 is not a safe integer: throws
          if (used.includes(Number.MAX_SAFE_INTEGER)) {
            expect(() => nextNumber(used)).toThrow(/not a safe integer/);
          } else {
            const next = nextNumber(used);
            expect(next).toBe(used.length === 0 ? 1 : Math.max(...used) + 1);
            expect(used).not.toContain(next);
            expect(parseWorkKey(formatWorkKey(next))).toBe(next);
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
