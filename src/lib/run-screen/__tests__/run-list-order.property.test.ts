/**
 * run-screen property test for orderRunList (design "Correctness Properties").
 *
 * fast-check API checked against the installed fast-check 4.11.0 types
 * (lib/cjs/fast-check.d.ts): fc.assert, fc.property, fc.array, fc.tuple,
 * fc.constantFrom, fc.nat, fc.date({ min, max, noInvalidDate }).
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { RunStatus } from "@/pipeline/state-machine";
import { isTerminalStatus, orderRunList, RUN_STATUSES } from "../view";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

type Row = { id: number; status: RunStatus; createdAt: string };

const dateArb = fc
  .date({
    min: new Date("2020-01-01T00:00:00.000Z"),
    max: new Date("2030-01-01T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

// A small timestamp pool that every row picks from forces duplicate timestamps.
const rowsArb: fc.Arbitrary<Row[]> = fc
  .tuple(
    fc.array(dateArb, { minLength: 1, maxLength: 4 }),
    fc.array(
      fc.tuple(fc.constantFrom(...RUN_STATUSES), fc.nat()),
      { maxLength: 30 },
    ),
  )
  .map(([pool, picks]) =>
    picks.map(([status, pick], id) => ({
      id,
      status,
      createdAt: pool[pick % pool.length],
    })),
  );

describe("run-screen Property 1: Run_List order", () => {
  // Feature: run-screen, Property 1: Run_List order
  // Validates: Requirements 11.3, 11.4, 11.10, 15.1
  it("is a stable permutation, non-terminal first, newest first per group", () => {
    fc.assert(
      fc.property(rowsArb, (rows) => {
        const snapshot = rows.map((r) => ({ ...r }));
        const out = orderRunList(rows);

        // input is not mutated; result is a new array
        expect(rows).toEqual(snapshot);
        expect(out).not.toBe(rows);

        // permutation (same rows, same multiset)
        expect(out.length).toBe(rows.length);
        expect([...out].sort((a, b) => a.id - b.id)).toEqual(rows);

        // non-terminal before terminal
        const firstTerminal = out.findIndex((r) => isTerminalStatus(r.status));
        if (firstTerminal !== -1) {
          for (const r of out.slice(firstTerminal)) {
            expect(isTerminalStatus(r.status)).toBe(true);
          }
        }

        // newest first inside each group; ties keep input order
        for (let i = 1; i < out.length; i++) {
          const a = out[i - 1];
          const b = out[i];
          if (isTerminalStatus(a.status) !== isTerminalStatus(b.status)) continue;
          const ta = Date.parse(a.createdAt);
          const tb = Date.parse(b.createdAt);
          expect(ta).toBeGreaterThanOrEqual(tb);
          if (ta === tb) expect(a.id).toBeLessThan(b.id);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
