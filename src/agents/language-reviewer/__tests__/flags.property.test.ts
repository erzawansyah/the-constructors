import fc from "fast-check";
import { describe, it } from "vitest";
import { validateCriterion } from "../../decision/criterion";
import { FLAG_SPECS, criterionFor } from "../flags";

describe("Property 13: Every Flag_Spec builds a valid Criterion", () => {
  /** **Validates: Requirements FR-LANG-1.8** */
  it("holds for every spec and any non-blank question", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...FLAG_SPECS),
        fc.string({ minLength: 1 }).filter((s) => s.trim() !== ""),
        (spec, question) => {
          const c = criterionFor(spec, question);
          validateCriterion(c);
          return (
            c.allowUncertain === true &&
            c.key === spec.decisionKey &&
            c.question === question
          );
        },
      ),
      { numRuns: 100, seed: 20260101 }, // TEST ONLY, shared seed
    );
  });
});
