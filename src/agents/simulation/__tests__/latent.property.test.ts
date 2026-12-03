/**
 * Properties 7, 8 and 11 of structural-and-rehearsal.
 * fast-check names used (verified in node_modules): fc.assert, fc.property, fc.integer, fc.constantFrom, fc.array.
 * Seed fixed, all values TEST ONLY.
 * **Validates: Requirements FR-SIM-08, FR-SIM-12, FR-SIM-13**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sampleLatent } from "../latent";
import { mulberry32, shuffle } from "../prng";

const SEED = 20260101; // TEST ONLY
const RUNS = 100; // TEST ONLY

describe("simulation latent properties", () => {
  // Feature: structural-and-rehearsal, Property 7: Sampler determinism
  it("Property 7: same arguments give identical vectors; a different seed differs", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        fc.integer({ min: 2, max: 20 }),
        fc.constantFrom(1, 2, 3, 4),
        fc.constantFrom(0, 0.3, 0.6),
        (s1, s2, count, k, correlation) => {
          const dimensionIds = Array.from({ length: k }, (_, i) => `d${i}`);
          const mk = (seed: number) => ({ seed, count, dimensionIds, mean: 3, sd: 2, correlation });
          expect(sampleLatent(mk(s1))).toEqual(sampleLatent(mk(s1)));
          fc.pre(s1 !== s2);
          expect(sampleLatent(mk(s1))).not.toEqual(sampleLatent(mk(s2)));
        },
      ),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  // Feature: structural-and-rehearsal, Property 8: Sample moments
  it("Property 8: sample mean, sd and pair correlation lie within a stated band", () => {
    // TEST ONLY band (n = 400): |mean - m| <= 0.3 sd (6 standard errors), |sd/sd0 - 1| <= 0.2, |r_hat - r| <= 0.2.
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        fc.constantFrom(0, 3),
        fc.constantFrom(0.5, 1, 2),
        fc.constantFrom(2, 3, 4),
        fc.constantFrom(0, 0.3, 0.6),
        (seed, mean, sd, k, correlation) => {
          const ids = Array.from({ length: k }, (_, i) => `d${i}`);
          const rows = sampleLatent({ seed, count: 400, dimensionIds: ids, mean, sd, correlation });
          const col = (id: string) => rows.map((r) => r.latent[id]!);
          const avg = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
          const sdev = (x: number[]) => {
            const m = avg(x);
            return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
          };
          for (const id of ids) {
            const x = col(id);
            expect(Math.abs(avg(x) - mean)).toBeLessThanOrEqual(0.3 * sd);
            expect(Math.abs(sdev(x) / sd - 1)).toBeLessThanOrEqual(0.2);
          }
          const x = col(ids[0]!);
          const y = col(ids[1]!);
          const mx = avg(x);
          const my = avg(y);
          const cov = x.reduce((a, v, i) => a + (v - mx) * (y[i]! - my), 0) / (x.length - 1);
          expect(Math.abs(cov / (sdev(x) * sdev(y)) - correlation)).toBeLessThanOrEqual(0.2);
        },
      ),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  // Feature: structural-and-rehearsal, Property 11: Shuffle
  it("Property 11: shuffle returns a permutation and is deterministic for a seed", () => {
    fc.assert(
      fc.property(fc.array(fc.integer(), { maxLength: 40 }), fc.integer({ min: 0, max: 2 ** 32 - 1 }), (items, seed) => {
        const copy = items.slice();
        const a = shuffle(items, mulberry32(seed));
        expect(items).toEqual(copy);
        expect(a.slice().sort((x, y) => x - y)).toEqual(items.slice().sort((x, y) => x - y));
        expect(shuffle(items, mulberry32(seed))).toEqual(a);
      }),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });
});
