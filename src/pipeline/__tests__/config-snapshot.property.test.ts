/**
 * Property test for the Config_Snapshot planner (pipeline-skeleton, task 5.8).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.array, fc.record, fc.constantFrom, fc.oneof, fc.integer,
 * fc.string, fc.boolean, fc.constant, fc.dictionary, fc.uniqueArray.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  PER_RUN_KEYS,
  UNRECORDED_KEYS,
  planValueEntries,
  type ConfigRead,
  type ValueEntry,
} from "../config-snapshot";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS } as const;

// A small value pool makes repeated values, change and change-back likely.
const valueArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom<unknown>(
    null,
    true,
    false,
    0,
    1,
    2,
    "TEST ONLY a",
    "TEST ONLY b",
  ),
  fc.integer({ min: 0, max: 3 }),
  // fc.dictionary builds null-prototype objects; config values come from parsed
  // YAML/JSON (plain objects), so copy into a plain object. This keeps the
  // model's isDeepStrictEqual from comparing prototypes, which is not value equality.
  fc
    .dictionary(fc.constantFrom("x", "y"), fc.integer({ min: 0, max: 1 }), {
      maxKeys: 2,
    })
    .map((d) => ({ ...d })),
);

const slotArb = fc.constantFrom(...PER_RUN_KEYS, {
  file: "psychometric-procedure.yaml",
  key: "TEST ONLY stage.key",
});
const atArb = fc.constantFrom(
  "2026-01-01T00:00:00Z",
  "2026-01-02T00:00:00Z",
  "2026-01-03T00:00:00Z",
);

const readArb: fc.Arbitrary<ConfigRead> = fc
  .record({ s: slotArb, at: atArb, value: valueArb })
  .map(({ s, at, value }) => ({ at, file: s.file, key: s.key, value }));
const readsArb = fc.array(readArb, { maxLength: 25 });
const recordedArb: fc.Arbitrary<ValueEntry[]> = fc.array(readArb, {
  maxLength: 10,
});

/** Independent model: last value per slot, compared with deep equality. */
function model(recorded: ValueEntry[], reads: ConfigRead[]): ValueEntry[] {
  const latest = new Map<string, unknown>();
  for (const e of recorded) latest.set(`${e.file}|${e.key}`, e.value);
  const out: ValueEntry[] = [];
  for (const r of reads) {
    const id = `${r.file}|${r.key}`;
    if (latest.has(id) && isDeepStrictEqual(latest.get(id), r.value)) continue;
    latest.set(id, r.value);
    out.push({ at: r.at, key: r.key, file: r.file, value: r.value });
  }
  return out;
}

describe("pipeline-skeleton Config_Snapshot planner properties", () => {
  // Feature: pipeline-skeleton, Property 9: Config value entries are recorded once and appended only on change
  // **Validates: Requirements 11.2, 11.3**
  it("plans the first read and later reads only on change, matching an independent model", () => {
    fc.assert(
      fc.property(recordedArb, readsArb, (recorded, reads) => {
        expect(planValueEntries(recorded, reads)).toEqual(
          model(recorded, reads),
        );
      }),
      PARAMS,
    );
  });

  // Feature: pipeline-skeleton, Property 9: Config value entries are recorded once and appended only on change
  // **Validates: Requirements 11.2, 11.3**
  it("never changes earlier entries; re-planning a read equal to the latest recorded value returns nothing", () => {
    fc.assert(
      fc.property(recordedArb, readsArb, (recorded, reads) => {
        const before = structuredClone(recorded);
        const planned = planValueEntries(recorded, reads);
        expect(recorded).toEqual(before); // input not mutated
        const applied = [...recorded, ...planned];
        expect(applied.slice(0, recorded.length)).toEqual(before);
        // The final read of every key and file equals its latest recorded value.
        const finalReads = new Map<string, ConfigRead>();
        for (const r of reads) finalReads.set(`${r.file}|${r.key}`, r);
        expect(planValueEntries(applied, [...finalReads.values()])).toEqual([]);
        // Any read equal to the latest recorded value of its slot plans nothing.
        const latest = new Map<string, ValueEntry>();
        for (const e of applied) latest.set(`${e.file}|${e.key}`, e);
        for (const e of latest.values()) {
          expect(planValueEntries(applied, [{ ...e }])).toEqual([]);
        }
      }),
      PARAMS,
    );
  });

  // Feature: pipeline-skeleton, Property 9: Config value entries are recorded once and appended only on change
  // **Validates: Requirements 11.2, 11.3**
  it("records change and change back as separate entries, and no entry repeats its predecessor", () => {
    fc.assert(
      fc.property(
        slotArb,
        fc.array(valueArb, { minLength: 1, maxLength: 12 }),
        (s, values) => {
          const reads = values.map((value, i) => ({
            at: `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`,
            file: s.file,
            key: s.key,
            value,
          }));
          const planned = planValueEntries([], reads);
          expect(planned.length).toBeGreaterThanOrEqual(1);
          expect(planned[0].value).toEqual(values[0]);
          for (let i = 1; i < planned.length; i++) {
            expect(
              isDeepStrictEqual(planned[i].value, planned[i - 1].value),
            ).toBe(false);
          }
          // Every run of equal consecutive reads collapses to one entry.
          let runs = 1;
          for (let i = 1; i < values.length; i++) {
            if (!isDeepStrictEqual(values[i], values[i - 1])) runs++;
          }
          expect(planned.length).toBe(runs);
        },
      ),
      PARAMS,
    );
  });

  // Feature: pipeline-skeleton, Property 9: Config value entries are recorded once and appended only on change
  // **Validates: Requirements 11.2, 11.3**
  it("refuses worker-level and Start_Path keys", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...UNRECORDED_KEYS),
        valueArb,
        readsArb,
        (u, value, reads) => {
          const bad: ConfigRead = {
            at: "2026-01-01T00:00:00Z",
            file: u.file,
            key: u.key,
            value,
          };
          expect(() => planValueEntries([], [...reads, bad])).toThrow(u.key);
        },
      ),
      PARAMS,
    );
  });
});
