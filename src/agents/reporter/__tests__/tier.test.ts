/**
 * Tests for src/agents/reporter/tier.ts (report-and-review task 2.1).
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.boolean, fc.record.
 * Seed: fixed at 20260101 (TEST ONLY).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  computeTier,
  deriveEvidence,
  latestSucceeded,
  type ReportSourceLike,
  type StageRow,
} from "../tier";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

function source(over: Partial<ReportSourceLike> = {}): ReportSourceLike {
  return {
    input: { skipped: false, rehearsal: { rehearsalPassed: true } },
    contentPanel: { attemptId: "a1", output: { activeItemIds: ["it-1"] } },
    structural: { attemptId: "a2", output: { selectedItemIds: ["it-1"] } },
    simulationAttemptId: "a3",
    ...over,
  };
}

describe("computeTier", () => {
  it("gives tier 0 to 3 for each example", () => {
    expect(computeTier({ content: false, structural: false, rehearsal: false })).toBe(0);
    expect(computeTier({ content: true, structural: false, rehearsal: false })).toBe(1);
    expect(computeTier({ content: true, structural: true, rehearsal: false })).toBe(2);
    expect(computeTier({ content: true, structural: true, rehearsal: true })).toBe(3);
  });

  it("a true rung above a false rung does not count", () => {
    expect(computeTier({ content: false, structural: true, rehearsal: true })).toBe(0);
    expect(computeTier({ content: true, structural: false, rehearsal: true })).toBe(1);
  });

  // Feature: report-and-review, Property 1: Tier bounds and order
  it("Property 1: bounds 0..3 and monotone in each flag", () => {
    const evArb = fc.record({
      content: fc.boolean(),
      structural: fc.boolean(),
      rehearsal: fc.boolean(),
    });
    fc.assert(
      fc.property(evArb, (e) => {
        const t = computeTier(e);
        expect(t).toBeGreaterThanOrEqual(0);
        expect(t).toBeLessThanOrEqual(3);
        for (const key of ["content", "structural", "rehearsal"] as const) {
          if (!e[key]) {
            expect(computeTier({ ...e, [key]: true })).toBeGreaterThanOrEqual(t);
          }
        }
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

describe("latestSucceeded", () => {
  const row = (
    stage_name: string,
    loop_round: number,
    attempt: number,
    status = "succeeded",
  ): StageRow & { id: string } => ({
    id: `${stage_name}-${loop_round}-${attempt}-${status}`,
    stage_name,
    loop_round,
    attempt,
    status,
  });

  it("picks the highest loop_round, then the highest attempt", () => {
    const rows = [row("content_panel", 0, 3), row("content_panel", 1, 1), row("content_panel", 1, 2), row("other", 5, 9)];
    expect(latestSucceeded(rows, "content_panel")?.id).toBe("content_panel-1-2-succeeded");
  });

  it("ignores a failed newer attempt", () => {
    const rows = [row("content_panel", 0, 1), row("content_panel", 0, 2, "failed")];
    expect(latestSucceeded(rows, "content_panel")?.attempt).toBe(1);
  });

  it("returns null when nothing succeeded", () => {
    expect(latestSucceeded([row("content_panel", 0, 1, "failed")], "content_panel")).toBeNull();
    expect(latestSucceeded([], "content_panel")).toBeNull();
  });
});

describe("deriveEvidence", () => {
  it("holds all three rungs for a full source", () => {
    const { evidence, rows } = deriveEvidence(source());
    expect(computeTier(evidence)).toBe(3);
    expect(rows.map((r) => r.attemptId)).toEqual(["a1", "a2", "a3"]);
  });

  it("rung 3 is false when the rehearsal was skipped", () => {
    const { evidence, rows } = deriveEvidence(
      source({ input: { skipped: true, rehearsal: null } }),
    );
    expect(evidence.rehearsal).toBe(false);
    expect(computeTier(evidence)).toBe(2);
    expect(rows[2]).toMatchObject({ skipped: true, rehearsalPassed: false });
  });

  it("rung 3 is false when the rehearsal did not pass", () => {
    const { evidence } = deriveEvidence(
      source({ input: { skipped: false, rehearsal: { rehearsalPassed: false } } }),
    );
    expect(evidence.rehearsal).toBe(false);
  });

  it("rungs are false for a missing or empty stage output", () => {
    expect(deriveEvidence(source({ contentPanel: null })).evidence.content).toBe(false);
    expect(
      deriveEvidence(source({ structural: { attemptId: "x", output: { selectedItemIds: [] } } }))
        .evidence.structural,
    ).toBe(false);
  });
});
