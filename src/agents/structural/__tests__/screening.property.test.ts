/**
 * Properties 4, 5 and 15 (structural half) of structural-and-rehearsal, over
 * `createStructuralCore` with fakes: a fake embedding client, a fake R_Client
 * that removes generated subsets, an in-memory pool port and dropped-items
 * writer, and a `planCoverage` stub that always passes.
 *
 * fast-check names used: fc.assert, fc.asyncProperty, fc.integer,
 * fc.uniqueArray, fc.array, fc.constant, fc.constantFrom, fc.record
 * (`.chain` on arbitraries). Seed is a fixed TEST ONLY constant. Every config
 * value is TEST ONLY and goes through a temp config dir; `app-config/` is
 * never written.
 *
 * **Validates: Requirements FR-STRUCT-20, FR-STRUCT-21, FR-STRUCT-22, FR-STRUCT-23, FR-STRUCT-24, FR-STRUCT-29**
 */
import fc from "fast-check";
import YAML from "yaml";
import { describe, expect, it } from "vitest";

import type { LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  type TempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { EmbeddingClient } from "@/lib/embeddings/client";
import type { RClient } from "@/lib/r-service/client";
import { toRItemId } from "@/lib/r-service/ids";
import type { EgaRequest, EgaResponse } from "@/lib/r-service/schemas";

import {
  CONFIG_HASH,
  RUN_ID,
  STAGE_RESULT_ID,
  itemVersionEntry,
  type SeedItem,
} from "../../content-panel/__tests__/panel-fixtures";
import { testReport } from "../../item-writer/__tests__/helpers";
import { writerOutput } from "../../language-reviewer/__tests__/helpers";
import { literatureReportSchema } from "../../literature/schemas";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { MemoryStructuralPoolPort } from "../pool-port";
import {
  createStructuralCore,
  type StructuralDecisionWriter,
  type StructuralOutcome,
  type StructuralStageContext,
} from "../screening";

const SEED = 20260202; // TEST ONLY
const NUM_RUNS = 40; // TEST ONLY

type Fate = "keep" | "uva" | "boot";

interface Scenario {
  /** Numeric parts of the Item_Ids, in seeding order. */
  readonly ids: readonly number[];
  readonly dimCount: number;
  readonly dimOf: readonly number[];
  readonly fate: readonly Fate[];
  readonly score: readonly number[];
}

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({
    // Up to 40 so ids of one and two digits mix (numeric order is not text order).
    ids: fc.uniqueArray(fc.integer({ min: 1, max: 40 }), {
      minLength: 3,
      maxLength: 12,
    }),
    dimCount: fc.integer({ min: 1, max: 4 }),
  })
  .chain(({ ids, dimCount }) =>
    fc.record({
      ids: fc.constant(ids),
      dimCount: fc.constant(dimCount),
      dimOf: fc.array(fc.integer({ min: 0, max: dimCount - 1 }), {
        minLength: ids.length,
        maxLength: ids.length,
      }),
      fate: fc.array(fc.constantFrom<Fate>("keep", "uva", "boot"), {
        minLength: ids.length,
        maxLength: ids.length,
      }),
      score: fc.array(
        fc.integer({ min: 0, max: 4 }).map((n) => n / 4),
        {
          minLength: ids.length,
          maxLength: ids.length,
        },
      ),
    }),
  );

// ---------------------------------------------------------------------------
// Fakes and harness
// ---------------------------------------------------------------------------

function writeConfig(dirs: TempDirs): LoadOptions {
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as Record<
    string,
    Record<string, unknown>
  >;
  Object.assign(procedure.structural_screening as Record<string, unknown>, {
    wto_threshold: 0.2, // TEST ONLY
    stability_threshold: 0.75, // TEST ONLY
    boot_iterations: 10, // TEST ONLY
    network_method: "glasso", // TEST ONLY
    community_algorithm: "walktrap", // TEST ONLY
    random_seed: 7, // TEST ONLY
    uva_method: "mbr",
    bootstrap_type: "parametric", // TEST ONLY
    selection_order: ["i_cvi", "kappa_star", "stability", "attribute_flags"], // TEST ONLY
  });
  procedure.item_generation = {
    ...procedure.item_generation,
    target_items_per_dimension: 2, // TEST ONLY
  };
  procedure.content_panel = {
    ...procedure.content_panel,
    min_items_per_dimension: 1, // TEST ONLY
  };
  const model = YAML.parse(readCommittedConfigText("model")) as Record<
    string,
    unknown
  >;
  const copy = YAML.parse(readCommittedConfigText("copy")) as Record<
    string,
    unknown
  >;
  return { configDir: dirs.writeConfigDir({ procedure, model, copy }) };
}

function buildReport(dimCount: number) {
  const base = testReport();
  const template = base.framework.dimensions[0];
  if (template === undefined) throw new Error("testReport has no dimension");
  const indicator = template.indicators[0];
  if (indicator === undefined) throw new Error("testReport has no indicator");
  const dimensions = Array.from({ length: dimCount }, (_, j) => ({
    ...template,
    id: `d${j + 1}`,
    name: `TEST ONLY dimension ${j + 1}`,
    indicators: [{ ...indicator, id: `d${j + 1}.i1` }],
  }));
  return literatureReportSchema.parse({
    ...base,
    framework: { ...base.framework, dimensions },
  });
}

const sortedNumeric = (s: Scenario): number[] =>
  [...s.ids].sort((a, b) => a - b);

class FakeDecisions implements StructuralDecisionWriter {
  readonly rows: unknown[] = [];
  async writeCommitteeOnce(row: unknown): Promise<void> {
    this.rows.push(row);
  }
}

interface Stores {
  readonly pool: MemoryStructuralPoolPort;
  readonly dropped: MemoryDroppedItemWriter;
  readonly decisions: FakeDecisions;
}

function newStores(s: Scenario): Promise<Stores> {
  const pool = new MemoryStructuralPoolPort();
  const items: SeedItem[] = s.ids.map((n, i) => ({
    id: `it-${n}`,
    dimensionId: `d${(s.dimOf[i] ?? 0) + 1}`,
    indicatorId: `d${(s.dimOf[i] ?? 0) + 1}.i1`,
    text: `TEST ONLY text it-${n}`,
  }));
  return pool.memoryStore
    .append(RUN_ID, STAGE_RESULT_ID, items.map(itemVersionEntry))
    .then(() => ({
      pool,
      dropped: new MemoryDroppedItemWriter(),
      decisions: new FakeDecisions(),
    }));
}

interface Attempt {
  readonly outcome: StructuralOutcome;
  readonly embedCalls: string[][];
  readonly rRequests: EgaRequest[];
  readonly vectors: number[][][];
}

async function attempt(
  s: Scenario,
  stores: Stores,
  config: LoadOptions,
): Promise<Attempt> {
  const embedCalls: string[][] = [];
  const vectors: number[][][] = [];
  const rRequests: EgaRequest[] = [];
  const embeddings: EmbeddingClient = {
    async embedTexts(texts) {
      embedCalls.push([...texts]);
      // The vector of text i encodes the numeric Item_Id inside that text.
      const v = texts.map((t) => [
        Number(t.slice(t.lastIndexOf("-") + 1)),
        1,
        0,
      ]);
      vectors.push(v);
      return {
        vectors: v,
        provider: "test-only-provider",
        model: "test-only-model",
        dimensions: 3,
        batchCount: 1,
        latencyMs: 1,
        tokenUsage: null,
      };
    },
  };
  const scoreOf = (n: number): number => s.score[s.ids.indexOf(n)] ?? 0;
  const fateOf = (n: number): Fate => s.fate[s.ids.indexOf(n)] ?? "keep";
  const rClient: RClient = {
    async health() {
      throw new Error("health not expected");
    },
    async cfa() {
      throw new Error("cfa not expected");
    },
    async ega(req) {
      rRequests.push(req);
      const sentNums = req.item_ids.map((r) => Number(r.slice(3)));
      const uva = sentNums.filter((n) => fateOf(n) === "uva");
      const boot = sentNums.filter((n) => fateOf(n) === "boot");
      const keep = sentNums.filter((n) => fateOf(n) === "keep");
      const response: EgaResponse = {
        status: "success",
        uva: {
          removed_items: uva.map((n) => toRItemId(`it-${n}`)),
          removed_wto_scores: Object.fromEntries(
            uva.map((n) => [
              toRItemId(`it-${n}`),
              { redundant_with: null, wto: scoreOf(n) },
            ]),
          ),
          reason: "TEST ONLY",
          last_pass_discarded: false,
        },
        bootega: {
          removed_items: boot.map((n) => toRItemId(`it-${n}`)),
          removed_stability_scores: Object.fromEntries(
            boot.map((n) => [toRItemId(`it-${n}`), scoreOf(n)]),
          ),
          reason: "TEST ONLY",
          stability_per_item: Object.fromEntries(
            keep.map((n) => [toRItemId(`it-${n}`), scoreOf(n)]),
          ),
        },
        retained_items: keep.map((n) => toRItemId(`it-${n}`)),
        nmi: { initial: 0.5, final: 0.6 },
      };
      return response;
    },
  };
  let t = 0;
  const core = createStructuralCore({
    pool: stores.pool,
    dropped: stores.dropped,
    decisions: stores.decisions,
    interrupts: { latestAnswered: async () => null },
    embeddings,
    rClient,
    planCoverage: () => ({ kind: "pass" }),
    applyCoverageAnswer: () => {
      throw new Error("applyCoverageAnswer not expected");
    },
    clock: { now: () => (t += 1) },
    configHash: () => CONFIG_HASH,
    config,
  });
  const report = buildReport(s.dimCount);
  const writer = writerOutput([]);
  const input = {
    report,
    responseFormat: writer.responseFormat,
    round: 0,
    activeItemIds: s.ids.map((n) => `it-${n}`),
    droppedItemIds: [],
    panel: [],
    uncertainRule: "count_as_not_relevant",
    attainableICviValues: [],
    revisionRoundsUsed: 0,
    sCviAve: null,
    sCviMeetsThreshold: null,
    items: [],
    copyKeys: {
      label: "labels.llm_content_screening",
      statement: "statements.llm_judges",
    },
  };
  const ctx: StructuralStageContext = {
    runId: RUN_ID,
    stageResultId: STAGE_RESULT_ID,
    creatorRole: "scientist",
    input,
    resumeState: { loopRound: 0 },
  };
  const outcome = await core.run(ctx);
  return { outcome, embedCalls, rRequests, vectors };
}

const removedNums = (s: Scenario): number[] =>
  sortedNumeric(s).filter((n) => s.fate[s.ids.indexOf(n)] !== "keep");

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe("structural screening properties", () => {
  const dirs = useTempDirs();

  it("Property 4: the ega request is aligned, ordered by numeric item id and in framework dimension order", async () => {
    const config = writeConfig(dirs);
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const stores = await newStores(s);
        const a = await attempt(s, stores, config);
        expect(a.outcome.kind).toBe("completed");
        expect(a.rRequests).toHaveLength(1);
        expect(a.embedCalls).toHaveLength(1);
        const req = a.rRequests[0] as EgaRequest;
        const order = sortedNumeric(s);
        // Texts are embedded in numeric Item_Id order.
        expect(a.embedCalls[0]).toEqual(
          order.map((n) => `TEST ONLY text it-${n}`),
        );
        // Equal lengths.
        expect(req.item_ids).toHaveLength(order.length);
        expect(req.embeddings).toHaveLength(order.length);
        expect(req.intended_dimensions).toHaveLength(order.length);
        // Ordered by numeric Item_Id, as R item ids.
        expect(req.item_ids).toEqual(order.map((n) => toRItemId(`it-${n}`)));
        // Vector i belongs to text i (it encodes the item number).
        req.embeddings.forEach((v, i) => expect(v[0]).toBe(order[i]));
        // Intended dimension = framework position of the item's dimension.
        order.forEach((n, i) => {
          const dim = s.dimOf[s.ids.indexOf(n)] as number;
          expect(req.intended_dimensions[i]).toBe(dim);
          expect(req.intended_dimensions[i]).toBeGreaterThanOrEqual(0);
          expect(req.intended_dimensions[i]).toBeLessThanOrEqual(
            s.dimCount - 1,
          );
        });
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("Property 5: dropped ids equal uva and bootega removals, one row each, and a second attempt adds none", async () => {
    const config = writeConfig(dirs);
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const stores = await newStores(s);
        await attempt(s, stores, config);
        const expected = removedNums(s).map((n) => `it-${n}`);
        const snapshot = async () => {
          const rows = await stores.dropped.listForRun(RUN_ID);
          const entries = (await stores.pool.memoryStore.load(RUN_ID)).entries;
          const statusDropped = entries.filter(
            (e) => e.kind === "item_status" && e.payload.status === "dropped",
          );
          return { rows, statusDropped, total: entries.length };
        };
        const first = await snapshot();

        // Exactly one dropped_items row per removed item, none for others.
        expect(first.rows.map((r) => r.itemRef.split("@v")[0]).sort()).toEqual(
          [...expected].sort(),
        );
        for (const n of removedNums(s)) {
          const fate = s.fate[s.ids.indexOf(n)];
          const rows = first.rows.filter((r) => r.itemRef === `it-${n}@v1`);
          expect(rows).toHaveLength(1);
          expect(rows[0]?.stage).toBe("structural_screening");
          expect(rows[0]?.reason).toBe(
            fate === "uva" ? "uva_redundant" : "bootega_unstable",
          );
        }
        // Exactly one item_status dropped entry per removed item.
        expect(
          first.statusDropped
            .map((e) => (e.payload as { itemId: string }).itemId)
            .sort(),
        ).toEqual([...expected].sort());

        // A second attempt over the stored entry adds nothing.
        await attempt(s, stores, config);
        const second = await snapshot();
        expect(second.rows).toEqual(first.rows);
        expect(second.statusDropped).toHaveLength(first.statusDropped.length);
        expect(second.total).toBe(first.total);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("Property 15 (structural half): a second attempt over a complete store makes no embedding or R call and writes nothing", async () => {
    const config = writeConfig(dirs);
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const stores = await newStores(s);
        const first = await attempt(s, stores, config);
        expect(first.outcome.kind).toBe("completed");
        const before = {
          entries: (await stores.pool.memoryStore.load(RUN_ID)).entries.length,
          rows: (await stores.dropped.listForRun(RUN_ID)).length,
          decisions: stores.decisions.rows.length,
        };
        const second = await attempt(s, stores, config);
        expect(second.embedCalls).toHaveLength(0);
        expect(second.rRequests).toHaveLength(0);
        expect(
          (await stores.pool.memoryStore.load(RUN_ID)).entries.length,
        ).toBe(before.entries);
        expect((await stores.dropped.listForRun(RUN_ID)).length).toBe(
          before.rows,
        );
        expect(stores.decisions.rows.length).toBe(before.decisions);
        // The stored entries give the same output.
        expect(second.outcome).toEqual(first.outcome);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
