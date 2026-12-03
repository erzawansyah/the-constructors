/**
 * Properties 2, 3 and 4 (item-pool design "Correctness Properties").
 * fast-check names used (checked against node_modules/fast-check/lib/fast-check.d.ts):
 * fc.assert, fc.property, fc.record, fc.array, fc.uniqueArray, fc.integer,
 * fc.constantFrom, fc.boolean.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing agent property tests.
 * Fixture values are TEST ONLY.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  buildPoolRecord,
  openRevisionRequests,
  openRewriteDimensions,
} from "../record";
import {
  ITEM_STATUSES,
  parseEntry,
  serializeEntry,
  type PoolEntry,
} from "../schemas";
import {
  decisionEntry,
  decisionPayload,
  itemVersion,
  requestEntry,
  statusEntry,
  statusPayload,
  versionEntry,
} from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;

interface ItemSpec {
  dim: number;
  origin: "ai_initial" | "ai_added";
  round: number;
  nVersions: number;
  statuses: ("active" | "dropped" | "reserve")[];
  requestVersions: number[];
}

interface DecisionSpec {
  dim: number;
  round: number;
  choice: "rewrite" | "merge" | "drop" | "continue";
}

interface PoolSpec {
  items: ItemSpec[];
  decisions: DecisionSpec[];
}

const itemSpecArb: fc.Arbitrary<ItemSpec> = fc.record({
  dim: fc.integer({ min: 1, max: 3 }),
  origin: fc.constantFrom("ai_initial" as const, "ai_added" as const),
  round: fc.integer({ min: 0, max: 4 }),
  nVersions: fc.integer({ min: 1, max: 3 }),
  statuses: fc.array(fc.constantFrom(...ITEM_STATUSES), { maxLength: 3 }),
  requestVersions: fc.array(fc.integer({ min: 1, max: 3 }), { maxLength: 3 }),
});

const decisionSpecArb: fc.Arbitrary<DecisionSpec> = fc.record({
  dim: fc.integer({ min: 1, max: 3 }),
  round: fc.integer({ min: 0, max: 5 }),
  choice: fc.constantFrom(
    "rewrite" as const,
    "merge" as const,
    "drop" as const,
    "continue" as const,
  ),
});

const poolSpecArb: fc.Arbitrary<PoolSpec> = fc.record({
  items: fc.array(itemSpecArb, { maxLength: 5 }),
  decisions: fc.uniqueArray(decisionSpecArb, {
    maxLength: 5,
    selector: (d) => `${d.dim}#${d.round}`,
  }),
});

/** Valid entry sequence for a spec; ascending seq, valid subjects. */
function entriesOf(spec: PoolSpec): PoolEntry[] {
  const out: PoolEntry[] = [];
  let seq = 0;
  spec.items.forEach((it, idx) => {
    const n = idx + 1;
    for (let v = 1; v <= it.nVersions; v++) {
      out.push(
        versionEntry(
          ++seq,
          itemVersion(n, v, {
            dimensionId: `d${it.dim}`,
            indicatorId: `d${it.dim}.i1`,
            origin: v === 1 ? it.origin : "ai_revision",
            round: it.round,
          }),
        ),
      );
    }
  });
  spec.items.forEach((it, idx) => {
    const n = idx + 1;
    it.statuses.forEach((s, r) => {
      out.push(statusEntry(++seq, statusPayload(`it-${n}`, s, r)));
    });
    const versions = [
      ...new Set(it.requestVersions.filter((v) => v <= it.nVersions)),
    ];
    versions.forEach((v, r) => {
      out.push(
        requestEntry(++seq, {
          itemId: `it-${n}`,
          version: v,
          round: r,
          failed: ["TEST_ONLY_criterion"],
        }),
      );
    });
  });
  for (const d of spec.decisions) {
    out.push(
      decisionEntry(
        ++seq,
        decisionPayload(
          `d${d.dim}`,
          d.choice,
          d.round,
          d.choice === "merge" ? `d${(d.dim % 3) + 1}` : null,
        ),
      ),
    );
  }
  return out;
}

describe("item-pool record properties", () => {
  // Feature: item-pool, Property 2: Pool_Record round trip
  // **Validates: Requirements FR-ITEM-11.8**
  it("Property 2: Pool_Record round trip", () => {
    fc.assert(
      fc.property(poolSpecArb, (spec) => {
        const entries = entriesOf(spec);
        const rows = entries.map((e) => ({
          seq: e.seq,
          kind: e.kind,
          subject: e.subject,
          payload: JSON.parse(JSON.stringify(serializeEntry(e))) as unknown,
        }));
        const parsed = rows.map(parseEntry);
        expect(parsed).toEqual(entries);
        expect(buildPoolRecord(parsed)).toEqual(buildPoolRecord(entries));
        // the record is JSON-safe
        const record = buildPoolRecord(entries);
        expect(JSON.parse(JSON.stringify(record))).toEqual(record);
      }),
      PARAMS,
    );
  });

  // Feature: item-pool, Property 3: Current version and status rules
  // **Validates: Requirements FR-ITEM-11.7**
  it("Property 3: Current version and status rules", () => {
    fc.assert(
      fc.property(poolSpecArb, (spec) => {
        const record = buildPoolRecord(entriesOf(spec));
        expect(record.itemIds).toHaveLength(spec.items.length);
        spec.items.forEach((it, idx) => {
          const state = record.items[`it-${idx + 1}`];
          if (state === undefined) throw new Error("missing item state");
          expect(state.current.version).toBe(it.nVersions);
          expect(state.versions.map((v) => v.version)).toEqual(
            Array.from({ length: it.nVersions }, (_, i) => i + 1),
          );
          expect(state.status).toBe(it.statuses[it.statuses.length - 1] ?? "active");
        });
      }),
      PARAMS,
    );
  });

  // Feature: item-pool, Property 4: Open requests close exactly when a newer version exists
  // **Validates: Requirements FR-ITEM-12.3, FR-ITEM-12.5**
  it("Property 4: Open requests close exactly when a newer version exists", () => {
    fc.assert(
      fc.property(poolSpecArb, (spec) => {
        const entries = entriesOf(spec);
        const record = buildPoolRecord(entries);

        const expectedOpen: string[] = [];
        spec.items.forEach((it, idx) => {
          const versions = [
            ...new Set(it.requestVersions.filter((v) => v <= it.nVersions)),
          ];
          for (const v of versions) {
            if (v === it.nVersions) expectedOpen.push(`it-${idx + 1}@v${v}`);
          }
        });
        expect(
          openRevisionRequests(record).map((q) => `${q.itemId}@v${q.version}`),
        ).toEqual(expectedOpen);

        const expectedRewrites = spec.decisions
          .filter(
            (d) =>
              d.choice === "rewrite" &&
              !spec.items.some(
                (it) =>
                  it.origin === "ai_added" &&
                  it.dim === d.dim &&
                  it.round > d.round,
              ),
          )
          .map((d) => `d${d.dim}#r${d.round}`);
        expect(
          openRewriteDimensions(record).map(
            (d) => `${d.dimensionId}#r${d.round}`,
          ),
        ).toEqual(expectedRewrites);
      }),
      PARAMS,
    );
  });
});
