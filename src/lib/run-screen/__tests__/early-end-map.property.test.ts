/**
 * run-screen property test for earlyEndCopyKey.
 *
 * fast-check API checked against the installed fast-check 4.11.0 types
 * (lib/cjs/fast-check.d.ts): fc.assert, fc.property, fc.string,
 * fc.constantFrom, fc.oneof.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { earlyEndCopyKey } from "../project";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const MAPPED_CODE = "existing_scale";
const MAPPED_KEY = "pipeline_run.early_end_existing_scale";

// Arbitrary strings plus names that live on Object.prototype and the one mapped code.
const codeArb = fc.oneof(
  fc.string(),
  fc.constantFrom("__proto__", "constructor", "toString", MAPPED_CODE),
);

// Feature: run-screen, Property 7: Early_End_Copy_Map lookup
// Validates: Requirements 9.3, 9.4
describe("run-screen Property 7: Early_End_Copy_Map lookup", () => {
  it("maps only existing_scale; every other code throws naming the code", () => {
    fc.assert(
      fc.property(codeArb, (code) => {
        if (code === MAPPED_CODE) {
          expect(earlyEndCopyKey(code)).toBe(MAPPED_KEY);
        } else {
          expect(() => earlyEndCopyKey(code)).toThrow(
            new RegExp(
              code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            ),
          );
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("rejects prototype-chain names explicitly", () => {
    for (const code of ["__proto__", "constructor", "toString"]) {
      expect(() => earlyEndCopyKey(code)).toThrow(code);
    }
  });
});
