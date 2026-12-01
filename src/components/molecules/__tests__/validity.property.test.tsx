// @vitest-environment jsdom
/**
 * Feature: ui-shell, Property 5: Validity tier bounds
 *
 * **Validates: Requirements 3.9, 3.10**
 *
 * For all integers 0-5, ValidityBadge renders a badge whose visible text is
 * the badge template filled with the rung number and that rung's label. For
 * any value outside the integers 0-5, ValidityBadge and ValidityLadderFull
 * throw an Error naming the received value.
 *
 * Template, labels and gate/disclaimer texts are TEST ONLY.
 * Seed: fixed at 20260520 (TEST ONLY) so failures reproduce.
 */
import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, it, expect } from "vitest";
import { ValidityBadge } from "../ValidityBadge";
import { ValidityLadderFull } from "../ValidityLadderFull";

const SEED = 20260520; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const TEMPLATE = "Rung {rung} of 5 · {label}"; // TEST ONLY

afterEach(cleanup);

const arbLabel = fc.string({ maxLength: 30 }).filter((s) => !/[{}]/.test(s));
const arbTier = fc.integer({ min: 0, max: 5 });

const arbInvalidNumber = fc.oneof(
  fc.integer({ min: -1000, max: -1 }),
  fc.integer({ min: 6, max: 1000 }),
  fc.double({ noDefaultInfinity: false }).filter(
    (n) => !(Number.isInteger(n) && n >= 0 && n <= 5) && !Object.is(n, -0),
  ),
);
const arbInvalidString = fc.string({ maxLength: 10 });

function labelsFor(label: string) {
  return { 0: label, 1: label, 2: label, 3: label, 4: label, 5: label } as const;
}

describe("Feature: ui-shell, Property 5: Validity tier bounds", () => {
  it("renders the filled template for every integer 0-5", () => {
    fc.assert(
      fc.property(arbTier, arbLabel, (tier, label) => {
        const { container, unmount } = render(
          <ValidityBadge tier={tier} label={label} template={TEMPLATE} />,
        );
        expect(container.textContent).toBe(`Rung ${tier} of 5 · ${label}`);
        unmount();
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("throws an Error naming the received number outside the integers 0-5", () => {
    fc.assert(
      fc.property(arbInvalidNumber, (value) => {
        expect(() =>
          ValidityBadge({ tier: value, label: "x", template: TEMPLATE }),
        ).toThrowError(new RegExp(escape(String(value))));
        expect(() =>
          ValidityLadderFull({
            tier: value,
            rungLabels: labelsFor("x"),
            humanGate: "gate",
            disclaimer: "disclaimer",
          }),
        ).toThrowError(new RegExp(escape(String(value))));
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("throws an Error naming a received non-number value", () => {
    fc.assert(
      fc.property(arbInvalidString, (value) => {
        const named = JSON.stringify(value);
        expect(() =>
          ValidityBadge({
            tier: value as unknown as number,
            label: "x",
            template: TEMPLATE,
          }),
        ).toThrowError(new RegExp(escape(named)));
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
