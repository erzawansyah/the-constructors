import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { planSeed } from "../plan";
import { seedFileSchema } from "../schema";
import { MemorySeedWriter } from "../writer";
import { runSeed } from "../run";
import { input, validSeed } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY

const itemTextArb = fc.string({ minLength: 1, maxLength: 30 }).filter((s) => s.trim().length > 0);

const validFileArb = fc
  .tuple(fc.array(itemTextArb, { minLength: 1, maxLength: 6 }), fc.nat({ max: 9999 }))
  .map(([texts, n]) =>
    validSeed({
      doi: `10.0000/test-only-${n}`,
      items: texts.map((t, i) => ({ id: `i${i}`, text: t, dimension: "TEST ONLY dim A" })),
    }),
  );

const anyArb = fc.oneof(fc.anything(), validFileArb);

describe("catalog seed plan properties", () => {
  // Feature: catalog-respondent, Property 1: planSeed never throws and returns ok or failures
  it("planSeed never throws and returns ok or failures", () => {
    fc.assert(
      fc.property(fc.array(anyArb, { maxLength: 4 }), fc.boolean(), (raws, local) => {
        const r = planSeed(
          raws.map((raw, i) => input(`f${i}.json`, raw)),
          new Set<string>(),
          { local },
        );
        if (r.ok) {
          for (const a of r.actions) {
            // The planned row, in file form, passes the schema.
            const fileForm = {
              name: a.row.name,
              construct_name: a.row.construct_name,
              citation: a.row.citation,
              doi: a.row.doi,
              license: "open",
              verification_note: a.row.verification_note,
              dimensions: a.row.dimensions,
              response_format: a.row.response_format,
              items: a.row.items,
            };
            expect(seedFileSchema.safeParse(fileForm).success).toBe(true);
          }
        } else {
          expect(r.failures.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Feature: catalog-respondent, Property 2: item text, order and count are preserved
  it("item text, order and count are preserved", () => {
    fc.assert(
      fc.property(validFileArb, (raw) => {
        const parsed = seedFileSchema.parse(raw);
        const r = planSeed([input("a.json", raw)], new Set<string>(), { local: true });
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.actions[0]?.row.items.map((i) => i.text)).toEqual(parsed.items.map((i) => i.text));
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Feature: catalog-respondent, Property 3: a second run leaves one row per DOI
  it("a second run leaves one row per DOI", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.nat({ max: 9999 }), { minLength: 1, maxLength: 4 }), async (ns) => {
        const files = ns.map((n) => input(`f${n}.json`, validSeed({ doi: `10.0000/test-only-${n}` })));
        const writer = new MemorySeedWriter();
        const deps = { readFiles: () => files, writer, log: () => undefined };
        const opts = { dir: "x", confirmWrite: true, host: "127.0.0.1" };
        await runSeed(opts, deps);
        const second = await runSeed(opts, deps);
        expect(writer.rows().length).toBe(ns.length);
        expect(second.written.length).toBe(ns.length);
        expect(second.printed.some((l) => l.startsWith("insert"))).toBe(false);
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});
