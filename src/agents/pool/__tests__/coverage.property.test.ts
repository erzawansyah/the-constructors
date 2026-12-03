/**
 * Properties 9, 10 and 11 of item-pool (Coverage_Gate).
 * fast-check names used (checked against node_modules/fast-check/lib/fast-check.d.ts):
 * fc.assert, fc.property, fc.record, fc.array, fc.integer, fc.boolean,
 * fc.constantFrom, fc.oneof, fc.string, fc.tuple, fc.uniqueArray.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing agent property tests.
 * All fixture values are TEST ONLY.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { planCoverage, type DimensionRef } from "../coverage";
import { formatCoveragePurpose, parseCoveragePurpose } from "../purpose";
import { buildPoolRecord } from "../record";
import type { PoolEntry } from "../schemas";
import { decisionEntry, decisionPayload, itemVersion, statusEntry, statusPayload, versionEntry } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;
const CURRENT_ROUND = 5; // TEST ONLY

interface Scenario {
  dims: DimensionRef[];
  items: { dim: number; active: boolean }[];
  /** one decision at most per dimension */
  decisions: { dim: number; kind: "drop" | "merge" | "rewrite" | "continue"; to: number; thisRound: boolean }[];
  minimum: number;
  role: "scientist" | "business";
  bound: boolean;
}

function scenarioArb(allowThisRound: boolean): fc.Arbitrary<Scenario> {
  return fc.integer({ min: 1, max: 4 }).chain((n) =>
    fc.record({
      dims: fc.constant(Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}`, name: `TEST ONLY dim ${i + 1}` }))),
      items: fc.array(fc.record({ dim: fc.integer({ min: 0, max: n - 1 }), active: fc.boolean() }), { maxLength: 14 }),
      decisions: fc.uniqueArray(
        fc.record({
          dim: fc.integer({ min: 0, max: n - 1 }),
          kind: fc.constantFrom(...(allowThisRound ? (["drop", "merge", "rewrite", "continue"] as const) : (["drop", "merge"] as const))),
          to: fc.integer({ min: 0, max: n - 1 }),
          thisRound: allowThisRound ? fc.boolean() : fc.constant(false),
        }),
        { selector: (d) => d.dim, maxLength: n },
      ),
      minimum: fc.integer({ min: 1, max: 5 }),
      role: fc.constantFrom("scientist" as const, "business" as const),
      bound: fc.boolean(),
    }),
  );
}

function build(s: Scenario) {
  const entries: PoolEntry[] = [];
  s.items.forEach((it, i) => {
    entries.push(versionEntry(entries.length + 1, itemVersion(i + 1, 1, { dimensionId: `d${it.dim + 1}`, indicatorId: `d${it.dim + 1}.i1` })));
  });
  s.items.forEach((it, i) => {
    if (!it.active) entries.push(statusEntry(entries.length + 1, statusPayload(`it-${i + 1}`, "dropped")));
  });
  for (const d of s.decisions) {
    const merge = d.kind === "merge";
    if (merge && d.to === d.dim) continue; // a merge needs another dimension
    const round = d.thisRound ? CURRENT_ROUND : CURRENT_ROUND - 1;
    entries.push(
      decisionEntry(entries.length + 1, decisionPayload(`d${d.dim + 1}`, d.kind, round, merge ? `d${d.to + 1}` : null)),
    );
  }
  return buildPoolRecord(entries);
}

/** Independent oracle: ids of non-dropped, non-merged-away dimensions below the minimum. */
function deficientOracle(s: Scenario): string[] {
  const gone = new Set<number>();
  const target = new Map<number, number>();
  for (const d of s.decisions) {
    if (d.kind === "drop") gone.add(d.dim);
    if (d.kind === "merge" && d.to !== d.dim) {
      gone.add(d.dim);
      target.set(d.dim, d.to);
    }
  }
  const counts = s.dims.map(() => 0);
  for (const it of s.items) {
    if (!it.active) continue;
    const eff = target.get(it.dim) ?? it.dim;
    counts[eff] = (counts[eff] ?? 0) + 1;
  }
  return s.dims.filter((_, i) => !gone.has(i) && (counts[i] ?? 0) < s.minimum).map((d) => d.id);
}

describe("item-pool Coverage_Gate properties", () => {
  it("Property 9: planCoverage is pass iff coverage holds", () => {
    // Feature: item-pool, Property 9: planCoverage is pass iff coverage holds
    // Validates: FR-ITEM-9.12. Records carry no decision of the current round,
    // because a rewrite or continue decision of this round makes a deficient
    // dimension plan `pass`/`loop_back` by design (FR-ITEM-9.8, 9.10, 9.15).
    fc.assert(
      fc.property(scenarioArb(false), (s) => {
        const record = build(s);
        const plan = planCoverage({
          record, creatorRole: s.role, minimum: s.minimum, boundReached: s.bound,
          round: CURRENT_ROUND, stage: "content_panel", dimensions: s.dims,
        });
        const passNoEntries =
          plan.kind === "pass" || (plan.kind === "decided" && plan.outcome === "pass" && plan.entries.length === 0);
        expect(passNoEntries).toBe(deficientOracle(s).length === 0);
      }),
      PARAMS,
    );
  });

  it("Property 10: at most one question, never for a non-deficient dimension", () => {
    // Feature: item-pool, Property 10: at most one question, never for a non-deficient dimension
    // Validates: FR-ITEM-9.13
    fc.assert(
      fc.property(scenarioArb(true), (s) => {
        const record = build(s);
        const plan = planCoverage({
          record, creatorRole: s.role, minimum: s.minimum, boundReached: s.bound,
          round: CURRENT_ROUND, stage: "content_panel", dimensions: s.dims,
        });
        const deficient = deficientOracle(s);
        const decidedNow = new Set(
          s.decisions.filter((d) => d.thisRound && !(d.kind === "merge" && d.to === d.dim)).map((d) => `d${d.dim + 1}`),
        );
        if (plan.kind === "ask") {
          expect(s.role).toBe("scientist");
          expect(deficient).toContain(plan.dimensionId);
          expect(decidedNow.has(plan.dimensionId)).toBe(false);
          expect(plan.dimensionId).toBe(deficient.find((id) => !decidedNow.has(id)));
          if (plan.step === "choice" && s.bound) expect(plan.options).not.toContain("rewrite");
        } else {
          if (s.role === "scientist") expect(deficient.every((id) => decidedNow.has(id))).toBe(true);
          if (s.bound && plan.kind === "decided") expect(plan.outcome).toBe("pass");
        }
      }),
      PARAMS,
    );
  });

  it("Property 11: parseCoveragePurpose accepts exactly what formatCoveragePurpose makes", () => {
    // Feature: item-pool, Property 11: parseCoveragePurpose accepts exactly what formatCoveragePurpose makes
    // Validates: FR-ITEM-9.3
    const accepted = /^coverage(_merge)?:d[1-9][0-9]*$/;
    const text = fc.oneof(
      fc.string(),
      fc.tuple(fc.constantFrom("coverage:", "coverage_merge:", "coverage", "coverage_merge", ""), fc.constantFrom("d", "D", ""), fc.integer({ min: 0, max: 30 }), fc.constantFrom("", " ", "x"))
        .map(([p, d, n, tail]) => `${p}${d}${n}${tail}`),
    );
    fc.assert(
      fc.property(text, (t) => {
        if (accepted.test(t)) {
          const parsed = parseCoveragePurpose(t, "row-x");
          expect(formatCoveragePurpose(parsed)).toBe(t);
        } else {
          expect(() => parseCoveragePurpose(t, "row-x")).toThrow(/row-x/);
        }
      }),
      PARAMS,
    );
  });
});
