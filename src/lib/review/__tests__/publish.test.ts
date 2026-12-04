/**
 * Tests for src/lib/review/publish.ts (report-and-review task 2.5).
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.constantFrom, fc.oneof, fc.string, fc.uniqueArray, fc.array.
 * Seed: fixed at 20260101 (TEST ONLY).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { ScaleItem } from "../items";
import { checkPublishable, dataPolicyFor, hideResultsFor } from "../publish";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

function item(id: string, dimension: string): ScaleItem {
  return { id, text: `TEST ONLY ${id}`, dimension, reverse_keyed: false };
}

const roleArb = fc.constantFrom("scientist" as const, "business" as const);
// The pairs the database CHECK scales_app_built_role_policy_match accepts.
const ACCEPTED = new Set(["business:private", "scientist:research"]);

describe("dataPolicyFor", () => {
  it("maps each role to its policy", () => {
    expect(dataPolicyFor("scientist")).toBe("research");
    expect(dataPolicyFor("business")).toBe("private");
  });
});

describe("hideResultsFor", () => {
  it("Business follows the form; Scientist is always false", () => {
    expect(hideResultsFor("business", "hidden")).toBe(true);
    expect(hideResultsFor("business", "shown")).toBe(false);
    expect(hideResultsFor("business", null)).toBe(false);
    expect(hideResultsFor("scientist", "hidden")).toBe(false);
  });

  // Feature: report-and-review, Property 12: dataPolicyFor and hideResultsFor
  it("Property 12: the pair is accepted by the database CHECK; Scientist never hides", () => {
    fc.assert(
      fc.property(roleArb, fc.oneof(fc.constant(null), fc.string()), (role, choice) => {
        expect(ACCEPTED.has(`${role}:${dataPolicyFor(role)}`)).toBe(true);
        if (role === "scientist") {
          expect(hideResultsFor(role, choice)).toBe(false);
        }
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

describe("checkPublishable", () => {
  it("refuses an empty scale", () => {
    expect(checkPublishable({ items: [], dimensions: ["A"] })).toBe("publish_empty");
  });

  it("refuses a dimension with no item", () => {
    expect(
      checkPublishable({ items: [item("it-1", "A")], dimensions: ["A", "B"] }),
    ).toBe("publish_dimension_empty");
  });

  it("accepts when every dimension has an item", () => {
    expect(
      checkPublishable({
        items: [item("it-1", "A"), item("it-2", "B")],
        dimensions: ["A", "B"],
      }),
    ).toBeNull();
  });

  it("a removed-then-added item counts once it is back", () => {
    const back = [item("it-1", "A"), item("it-2", "B")];
    expect(checkPublishable({ items: back.slice(0, 1), dimensions: ["A", "B"] })).toBe(
      "publish_dimension_empty",
    );
    expect(checkPublishable({ items: back, dimensions: ["A", "B"] })).toBeNull();
  });

  // Feature: report-and-review, Property 13: checkPublishable
  it("Property 13: null exactly when there is an item and every dimension has one", () => {
    const dimArb = fc.constantFrom("A", "B", "C", "D");
    fc.assert(
      fc.property(
        fc.array(dimArb, { maxLength: 8 }),
        fc.uniqueArray(dimArb, { maxLength: 4 }),
        (itemDims, dimensions) => {
          const items = itemDims.map((d, i) => item(`it-${i + 1}`, d));
          const expectedOk =
            items.length > 0 &&
            dimensions.every((d) => itemDims.includes(d));
          expect(checkPublishable({ items, dimensions }) === null).toBe(expectedOk);
        },
      ),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});
