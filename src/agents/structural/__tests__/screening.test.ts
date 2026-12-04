/**
 * Unit tests of the structural core (structural-and-rehearsal task 7.3;
 * FR-STRUCT-17 to FR-STRUCT-38).
 *
 * Every config value, vector, score and id set here is TEST ONLY. Config goes
 * through temporary config directories built from the committed files; the
 * committed `app-config/` files are only read. Embeddings, the R client and
 * the stores are fakes; the pool store, dropped-items writer and the coverage
 * gate are item-pool's real in-memory code.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";

import type { LoadOptions } from "@/lib/config";
import { ConfigError } from "@/lib/config/errors";
import { buildEgaConfig } from "@/lib/config/ega";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { EmbeddingClient } from "@/lib/embeddings/client";
import type { RClient } from "@/lib/r-service/client";
import { RServiceError } from "@/lib/r-service/errors";
import type { EgaRequest, EgaResponse } from "@/lib/r-service/schemas";

import {
  contentPanelOutputSchema,
  verdictSubject,
} from "../../content-panel/schemas";
import {
  CONFIG_HASH,
  RUN_ID,
  STAGE_RESULT_ID,
  testReport,
} from "../../item-writer/__tests__/helpers";
import {
  SEED_ITEMS,
  itemVersionEntry,
  type SeedItem,
} from "../../language-reviewer/__tests__/helpers";
import {
  applyCoverageAnswer,
  planCoverage,
  type CommitteeRow,
  type PlanCoverageArgs,
} from "../../pool/coverage";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { coverageDecisionSubject } from "../../pool/subjects";
import type { NewPoolEntry } from "../pool-port";
import { MemoryStructuralPoolPort } from "../pool-port";
import {
  createStructuralCore,
  type StructuralCommitteeRecord,
  type StructuralDeps,
  type StructuralInterruptRow,
  StructuralScreeningFailure,
  type StructuralOutcome,
  type StructuralStageContext,
} from "../screening";
import {
  structuralOutputSchema,
  structuralResultPayloadSchema,
} from "../schemas";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

const MARKER = 7.123456; // TEST ONLY: first coordinate of the first fake vector
const WTO = 0.31; // TEST ONLY
const STABILITY = 0.62; // TEST ONLY
const INTERRUPT_ID = "00000000-0000-4000-8000-000000000009"; // TEST ONLY

class FakeEmbeddings implements EmbeddingClient {
  readonly calls: string[][] = [];
  async embedTexts(texts: readonly string[]) {
    this.calls.push([...texts]);
    return {
      vectors: texts.map((_, i) => [MARKER + i, i]),
      provider: "test-only-provider",
      model: "test-only-embedding-model",
      dimensions: 2,
      batchCount: 1,
      latencyMs: 1,
      tokenUsage: { inputTokens: texts.length },
    };
  }
}

/** A success response in R id space: nothing removed, every id retained. */
function okResponse(
  ids: readonly string[],
  over: Partial<EgaResponse> = {},
): EgaResponse {
  return {
    status: "success",
    uva: {
      removed_items: [],
      removed_wto_scores: {},
      reason: "TEST ONLY",
      last_pass_discarded: false,
    },
    bootega: {
      removed_items: [],
      removed_stability_scores: {},
      reason: "TEST ONLY",
      stability_per_item: Object.fromEntries(
        ids.map((id, i) => [id, 0.9 - i * 0.01]),
      ),
    },
    retained_items: [...ids],
    nmi: { initial: 0.5, final: 0.7 },
    ...over,
  };
}

type EgaHandler = (req: EgaRequest) => EgaResponse | Promise<EgaResponse>;

class FakeR implements RClient {
  readonly calls: EgaRequest[] = [];
  constructor(public handler: EgaHandler = (req) => okResponse(req.item_ids)) {}
  async health(): Promise<never> {
    throw new Error("health is not used");
  }
  async cfa(): Promise<never> {
    throw new Error("cfa is not used");
  }
  async ega(req: EgaRequest): Promise<EgaResponse> {
    this.calls.push(req);
    return this.handler(req);
  }
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

type Doc = Record<string, unknown>;
type FileKey = "procedure" | "model" | "copy";

function setPath(doc: Doc, keyPath: string, value: unknown): void {
  const parts = keyPath.split(".");
  let cur = doc;
  for (const part of parts.slice(0, -1)) cur = cur[part] as Doc;
  cur[parts[parts.length - 1] as string] = value;
}

interface VerdictSeed {
  iCvi: number | null;
  kappaStar: number | null;
}

interface HarnessOptions {
  /** Key paths to set per file (TEST ONLY). */
  set?: Partial<Record<FileKey, Record<string, unknown>>>;
  items?: readonly SeedItem[];
  verdicts?: Readonly<Record<string, VerdictSeed>>;
  extraEntries?: readonly NewPoolEntry[];
  handler?: EgaHandler;
  pool?: MemoryStructuralPoolPort;
  dropped?: MemoryDroppedItemWriter;
}

const temp = useTempDirs();

async function makeHarness(o: HarnessOptions = {}) {
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as Doc;
  const model = YAML.parse(readCommittedConfigText("model")) as Doc;
  const copy = YAML.parse(readCommittedConfigText("copy")) as Doc;
  setPath(procedure, "structural_screening.wto_threshold", WTO);
  setPath(procedure, "structural_screening.stability_threshold", STABILITY);
  setPath(procedure, "item_generation.target_items_per_dimension", 2);
  setPath(procedure, "content_panel.min_items_per_dimension", 1);
  const files = { procedure, model, copy };
  for (const [file, values] of Object.entries(o.set ?? {})) {
    for (const [keyPath, value] of Object.entries(values)) {
      setPath(files[file as FileKey], keyPath, value);
    }
  }
  const config: LoadOptions = { configDir: temp.writeConfigDir(files) };

  const pool = o.pool ?? new MemoryStructuralPoolPort();
  const dropped = o.dropped ?? new MemoryDroppedItemWriter();
  const embeddings = new FakeEmbeddings();
  const r = new FakeR(o.handler);
  const planCalls: PlanCoverageArgs[] = [];
  const committee: StructuralCommitteeRecord[] = [];
  const interrupts: { answered: StructuralInterruptRow | null } = {
    answered: null,
  };
  const items = o.items ?? SEED_ITEMS;

  if (o.pool === undefined) {
    const entries: NewPoolEntry[] = items.map(itemVersionEntry);
    for (const [itemId, v] of Object.entries(o.verdicts ?? {})) {
      entries.push({
        kind: "panel_rating",
        subject: verdictSubject(itemId, 1),
        payload: {
          criterion: "verdict",
          itemId,
          version: 1,
          round: 0,
          a: 2,
          n: 2,
          uncertain: 0,
          uncertainRule: "count_as_not_relevant",
          iCvi: v.iCvi,
          pc: null,
          kappaStar: v.kappaStar,
          thresholds: {
            iCvi: 0.5,
            iCviCmp: "gte",
            kappaStar: 0.5,
            kappaStarCmp: "gt",
          },
          verdict: "pass",
          failed: [],
        },
      });
    }
    entries.push(...(o.extraEntries ?? []));
    await pool.memoryStore.append(RUN_ID, STAGE_RESULT_ID, entries);
  }

  const deps: StructuralDeps = {
    pool,
    dropped,
    decisions: {
      async writeCommitteeOnce(row) {
        committee.push(row);
      },
    },
    interrupts: { latestAnswered: async () => interrupts.answered },
    embeddings,
    rClient: r,
    planCoverage: (args) => {
      planCalls.push(args);
      return planCoverage(args);
    },
    applyCoverageAnswer,
    configHash: () => CONFIG_HASH,
    config,
  };

  const input = contentPanelOutputSchema.parse({
    report: testReport(),
    responseFormat: {
      min_option: 1,
      max_option: 2,
      options: [
        { value: 1, label: "TEST ONLY one" },
        { value: 2, label: "TEST ONLY two" },
      ],
    },
    round: 0,
    activeItemIds: items.map((i) => i.id),
    droppedItemIds: [],
    panel: [{ judgeId: "judge_1", vendor: "test-only", modelId: "test-only" }],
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
  });

  const ctx = (
    overrides: Partial<StructuralStageContext> = {},
  ): StructuralStageContext => ({
    runId: RUN_ID,
    stageResultId: STAGE_RESULT_ID,
    creatorRole: "scientist",
    input,
    resumeState: { loopRound: 0 },
    ...overrides,
  });

  const entriesOf = async (kind: string) =>
    (await pool.memoryStore.load(RUN_ID)).entries.filter(
      (e) => e.kind === kind,
    );

  return {
    core: createStructuralCore(deps),
    deps,
    config,
    pool,
    dropped,
    embeddings,
    r,
    planCalls,
    committee,
    interrupts,
    ctx,
    entriesOf,
    fresh: () => createStructuralCore(deps),
  };
}

function completed(outcome: StructuralOutcome) {
  if (outcome.kind !== "completed") {
    throw new Error(`expected completed, got ${outcome.kind}`);
  }
  return outcome.output;
}

async function failureOf(
  p: Promise<unknown>,
): Promise<StructuralScreeningFailure> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(StructuralScreeningFailure);
    return e as StructuralScreeningFailure;
  }
  throw new Error("expected a StructuralScreeningFailure");
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("structural core", () => {
  describe("config and request", () => {
    const NULLED: readonly [FileKey, string][] = [
      ["procedure", "structural_screening.wto_threshold"],
      ["procedure", "structural_screening.selection_order"],
      ["procedure", "item_generation.target_items_per_dimension"],
      ["procedure", "content_panel.min_items_per_dimension"],
      ["model", "embedding.provider"],
      ["model", "embedding.max_batch_size"],
      ["copy", "pool.coverage_question"],
      ["copy", "pool.option_continue"],
    ];

    it.each(NULLED)(
      "reads every config key before the first embedding call (%s %s)",
      async (file, key) => {
        const h = await makeHarness({ set: { [file]: { [key]: null } } });
        const error = await h.core.run(h.ctx()).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(ConfigError);
        expect((error as ConfigError).message).toContain(key);
        expect(h.embeddings.calls).toHaveLength(0);
        expect(h.r.calls).toHaveLength(0);
      },
    );

    it("embeds active items in numeric item id order", async () => {
      const items: SeedItem[] = [10, 2, 1, 3].map((n) => ({
        id: `it-${n}`,
        dimensionId: "d1",
        indicatorId: "d1.i1",
        text: `TEST ONLY item ${n}`,
      }));
      const h = await makeHarness({ items });
      // d2 has no items here, so the coverage gate asks; the embedding call is what this test checks.
      await h.core.run(h.ctx());
      expect(h.embeddings.calls).toEqual([
        [
          "TEST ONLY item 1",
          "TEST ONLY item 2",
          "TEST ONLY item 3",
          "TEST ONLY item 10",
        ],
      ]);
    });

    it("builds the ega request with r item ids and framework-order dimensions", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      const req = h.r.calls[0] as EgaRequest;
      expect(req.item_ids).toEqual(["it_1", "it_2", "it_3", "it_4"]);
      // d1 is position 0 and d2 position 1 in the report's framework.
      expect(req.intended_dimensions).toEqual([0, 0, 0, 1]);
      expect(req.embeddings).toEqual([
        [MARKER, 0],
        [MARKER + 1, 1],
        [MARKER + 2, 2],
        [MARKER + 3, 3],
      ]);
    });

    it("uses buildEgaConfig and sends all eight fields", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      const req = h.r.calls[0] as EgaRequest;
      expect(req.config).toEqual(buildEgaConfig(h.config));
      expect(Object.keys(req.config)).toHaveLength(8);
      expect(req.config.wto_threshold).toBe(WTO);
      expect(req.config.stability_threshold).toBe(STABILITY);
    });

    it("merged dimension maps intended_dimensions to the target dimension", async () => {
      const merge = {
        dimensionId: "d2",
        choice: "merge" as const,
        toDimensionId: "d1",
        decidedBy: "creator" as const,
        round: 0,
        stage: "content_panel" as const,
        interruptId: null,
        decisionId: null,
      };
      const h = await makeHarness({
        extraEntries: [
          {
            kind: "coverage_decision",
            subject: coverageDecisionSubject(merge),
            payload: merge,
          },
        ],
      });
      completed(await h.core.run(h.ctx()));
      expect((h.r.calls[0] as EgaRequest).intended_dimensions).toEqual([
        0, 0, 0, 0,
      ]);
    });
  });

  describe("stored result and reuse", () => {
    it("stores the full ega response as one structural_result entry", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      const stored = await h.entriesOf("structural_result");
      expect(stored).toHaveLength(1);
      const entry = stored[0];
      expect(entry?.subject).toBe("ega#r0");
      const payload = structuralResultPayloadSchema.parse(entry?.payload);
      expect(payload.itemIds).toEqual(["it-1", "it-2", "it-3", "it-4"]);
      expect(payload.configHash).toBe(CONFIG_HASH);
      // The response is stored with Item_Ids, not R ids.
      expect(payload.response).toEqual(
        okResponse(["it-1", "it-2", "it-3", "it-4"]),
      );
    });

    it("second attempt makes no embedding and no r call", async () => {
      const h = await makeHarness();
      const first = completed(await h.core.run(h.ctx()));
      const second = completed(await h.fresh().run(h.ctx()));
      expect(h.embeddings.calls).toHaveLength(1);
      expect(h.r.calls).toHaveLength(1);
      expect(second).toEqual(first);
      expect(await h.entriesOf("structural_result")).toHaveLength(1);
    });

    it("resume after ask makes no embedding and no r call", async () => {
      const h = await makeHarness({
        set: { procedure: { "content_panel.min_items_per_dimension": 2 } },
      });
      const asked = await h.core.run(h.ctx());
      expect(asked.kind).toBe("ask");
      if (asked.kind !== "ask") return;
      const options = asked.options as string[];
      const answer = options[options.length - 1] as string; // the drop option
      h.interrupts.answered = {
        id: INTERRUPT_ID,
        purpose: asked.purpose,
        options,
        answer,
      };
      const output = completed(await h.core.run(h.ctx({ answer })));
      expect(h.embeddings.calls).toHaveLength(1);
      expect(h.r.calls).toHaveLength(1);
      expect(output.selectedItemIds.sort()).toEqual(["it-1", "it-2"]);
      const rows = await h.dropped.listForRun(RUN_ID);
      expect(rows.map((r) => [r.itemRef, r.reason])).toEqual([
        ["it-4@v1", "dimension_dropped"],
      ]);
    });

    it("no embedding vectors are stored in the pool", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      const record = await h.pool.memoryStore.load(RUN_ID);
      const text = JSON.stringify(record.entries);
      expect(text).not.toContain(String(MARKER));
      expect(text).not.toContain("embeddings");
    });

    it("no write to agent_calls", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      expect(Object.keys(h.deps).sort()).toEqual(
        [
          "applyCoverageAnswer",
          "config",
          "configHash",
          "decisions",
          "dropped",
          "embeddings",
          "interrupts",
          "planCoverage",
          "pool",
          "rClient",
        ].sort(),
      );
      const source = fs.readFileSync(
        path.join(process.cwd(), "src/agents/structural/screening.ts"),
        "utf8",
      );
      expect(source).not.toContain("agent_calls");
    });
  });

  describe("removals", () => {
    it("uva removal drops the item with a full dropped_items row", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, {
            uva: {
              removed_items: ["it_2"],
              removed_wto_scores: {
                it_2: { redundant_with: "it_1", wto: 0.5 },
              },
              reason: "TEST ONLY",
              last_pass_discarded: false,
            },
            retained_items: ["it_1", "it_3", "it_4"],
          }),
      });
      const output = completed(await h.core.run(h.ctx()));
      expect(await h.dropped.listForRun(RUN_ID)).toEqual([
        {
          runId: RUN_ID,
          itemRef: "it-2@v1",
          stage: "structural_screening",
          reason: "uva_redundant",
          metricValues: { wto: 0.5, redundant_with: "it-1", round: 0 },
          thresholdValue: WTO,
          configHash: CONFIG_HASH,
        },
      ]);
      const status = (await h.entriesOf("item_status")).map((e) => e.payload);
      expect(status).toContainEqual({
        itemId: "it-2",
        status: "dropped",
        stage: "structural_screening",
        reason: "uva_redundant",
        round: 0,
      });
      expect(output.removed).toEqual({ uva: ["it-2"], bootega: [] });
    });

    it("bootega removal drops the item with stability and threshold", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, {
            bootega: {
              removed_items: ["it_3"],
              removed_stability_scores: { it_3: 0.4 },
              reason: "TEST ONLY",
              stability_per_item: { it_1: 0.9, it_2: 0.8, it_4: 0.7 },
            },
            retained_items: ["it_1", "it_2", "it_4"],
          }),
      });
      const output = completed(await h.core.run(h.ctx()));
      expect(await h.dropped.listForRun(RUN_ID)).toEqual([
        {
          runId: RUN_ID,
          itemRef: "it-3@v1",
          stage: "structural_screening",
          reason: "bootega_unstable",
          metricValues: { stability: 0.4, round: 0 },
          thresholdValue: STABILITY,
          configHash: CONFIG_HASH,
        },
      ]);
      expect(output.removed).toEqual({ uva: [], bootega: ["it-3"] });
    });

    it("dropped_items rows are written once on a repeated attempt", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, {
            uva: {
              removed_items: ["it_2"],
              removed_wto_scores: {
                it_2: { redundant_with: "it_1", wto: 0.5 },
              },
              reason: "TEST ONLY",
              last_pass_discarded: false,
            },
            retained_items: ["it_1", "it_3", "it_4"],
          }),
      });
      completed(await h.core.run(h.ctx()));
      completed(await h.fresh().run(h.ctx()));
      expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(1);
      const dropped = (await h.entriesOf("item_status")).filter(
        (e) => (e.payload as { status?: string }).status === "dropped",
      );
      expect(dropped).toHaveLength(1);
    });

    it("nmi drop sets nmiDrop and does not fail", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, { nmi: { initial: 0.8, final: 0.6 } }),
      });
      const output = completed(await h.core.run(h.ctx()));
      expect(output.nmiDrop).toBe(true);
      expect(output.nmi).toEqual({ initial: 0.8, final: 0.6 });
    });

    it("null nmi sets nmiDrop false", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, { nmi: { initial: null, final: 0.5 } }),
      });
      const output = completed(await h.core.run(h.ctx()));
      expect(output.nmiDrop).toBe(false);
      expect(output.nmi).toEqual({ initial: null, final: 0.5 });
    });
  });

  describe("failures", () => {
    it("retained items that do not match the removals fail non-retryably", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, {
            retained_items: ["it_1", "it_2", "it_3"],
          }),
      });
      const failure = await failureOf(h.core.run(h.ctx()));
      expect(failure.code).toBe("ega_result_mismatch");
      expect(await h.entriesOf("structural_result")).toHaveLength(0);
    });

    it("an id that r returned but was not sent fails non-retryably", async () => {
      const h = await makeHarness({
        handler: (req) =>
          okResponse(req.item_ids, {
            retained_items: [...req.item_ids, "it_99"],
          }),
      });
      const failure = await failureOf(h.core.run(h.ctx()));
      expect(failure.code).toBe("ega_result_mismatch");
      expect(failure.message).toContain("it-99");
      expect(await h.entriesOf("structural_result")).toHaveLength(0);
    });

    it("fewer than three active items fail non-retryably", async () => {
      const h = await makeHarness({ items: [SEED_ITEMS[0] as SeedItem] });
      const failure = await failureOf(h.core.run(h.ctx()));
      expect(failure.code).toBe("too_few_active_items");
      expect(h.embeddings.calls).toHaveLength(0);
      expect(h.r.calls).toHaveLength(0);
    });

    it("two active items fail non-retryably before any embedding or R call", async () => {
      const h = await makeHarness({
        items: [SEED_ITEMS[0] as SeedItem, SEED_ITEMS[1] as SeedItem],
      });
      const failure = await failureOf(h.core.run(h.ctx()));
      expect(failure.code).toBe("too_few_active_items");
      expect(failure.message).toContain("at least three");
      expect(h.embeddings.calls).toHaveLength(0);
      expect(h.r.calls).toHaveLength(0);
    });

    it("r service 400 fails non-retryably with the field path", async () => {
      const h = await makeHarness({
        handler: () => {
          throw new RServiceError({
            message: "TEST ONLY bad request",
            endpoint: "ega",
            retryable: false,
            httpStatus: 400,
            fieldPath: "config.wto_threshold",
            serviceMessage: "TEST ONLY service message",
          });
        },
      });
      const failure = await failureOf(h.core.run(h.ctx()));
      expect(failure.code).toBe("r_service_contract");
      expect(failure.details).toEqual({ field_path: "config.wto_threshold" });
      expect(failure.message).toContain("config.wto_threshold");
    });

    it.each([
      ["500", { httpStatus: 500 }],
      ["timeout", { httpStatus: null }],
    ] as const)(
      "r service %s fails retryably and stores nothing",
      async (_name, extra) => {
        const error = new RServiceError({
          message: "TEST ONLY transient",
          endpoint: "ega",
          retryable: true,
          ...extra,
        });
        const h = await makeHarness({
          handler: () => {
            throw error;
          },
        });
        await expect(h.core.run(h.ctx())).rejects.toBe(error);
        expect(await h.entriesOf("structural_result")).toHaveLength(0);
        expect(await h.entriesOf("selection")).toHaveLength(0);
        expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(0);
      },
    );
  });

  describe("coverage gate", () => {
    const MIN_TWO = {
      procedure: { "content_panel.min_items_per_dimension": 2 },
    };

    it("coverage ask is returned unchanged and nothing is selected", async () => {
      const h = await makeHarness({ set: MIN_TWO });
      const outcome = await h.core.run(h.ctx());
      expect(outcome.kind).toBe("ask");
      if (outcome.kind !== "ask") return;
      expect(outcome.purpose).toMatch(/^coverage/);
      expect(outcome.question).toContain("TEST ONLY dimension two");
      expect(outcome.question).not.toContain("{");
      expect(outcome.options).toHaveLength(3);
      expect(await h.entriesOf("selection")).toHaveLength(0);
    });

    it("coverage loop_back is returned only when boundReached is false", async () => {
      const open = await makeHarness({ set: MIN_TWO });
      expect(
        await open.core.run(open.ctx({ creatorRole: "business" })),
      ).toEqual({ kind: "loop_back", reason: "too_few_items" });
      expect(open.committee).toHaveLength(1);
      expect(await open.entriesOf("selection")).toHaveLength(0);

      const bound = await makeHarness({ set: MIN_TWO });
      const outcome = await bound.core.run(
        bound.ctx({
          creatorRole: "business",
          boundReached: { reason: "too_few_items" },
        }),
      );
      expect(outcome.kind).toBe("completed");
    });

    it("planCoverage receives boundReached true when ctx.boundReached is set", async () => {
      const h = await makeHarness();
      completed(await h.core.run(h.ctx()));
      expect(h.planCalls.map((c) => c.boundReached)).toEqual([false]);

      const b = await makeHarness();
      completed(
        await b.core.run(b.ctx({ boundReached: { reason: "panel_revision" } })),
      );
      expect(b.planCalls.map((c) => c.boundReached)).toEqual([true]);
      expect(b.planCalls[0]?.stage).toBe("structural_screening");
      expect(b.planCalls[0]?.minimum).toBe(1);
    });

    it("committee rows carry the rationale text and config hash", async () => {
      const h = await makeHarness({
        set: MIN_TWO,
      });
      await h.core.run(h.ctx({ creatorRole: "business" }));
      const row = h.committee[0] as StructuralCommitteeRecord;
      const expected: Pick<CommitteeRow, "dimensionId" | "choice" | "round"> = {
        dimensionId: "d2",
        choice: "rewrite",
        round: 0,
      };
      expect(row).toMatchObject({ ...expected, configHash: CONFIG_HASH });
      expect(row.rationale).not.toContain("{");
    });
  });

  describe("selection", () => {
    const VERDICTS = {
      "it-1": { iCvi: 0.5, kappaStar: 0.9 },
      "it-2": { iCvi: 1, kappaStar: 0.9 },
      "it-3": { iCvi: 1, kappaStar: 0.6 },
      "it-4": { iCvi: 1, kappaStar: 0.9 },
    };

    it("selection picks at most target items per dimension and marks the rest reserve", async () => {
      const h = await makeHarness({ verdicts: VERDICTS });
      const output = completed(await h.core.run(h.ctx()));
      expect(output.selectedItemIds.filter((i) => i !== "it-4").sort()).toEqual(
        ["it-2", "it-3"],
      );
      expect(output.reserveItemIds).toEqual(["it-1"]);
      const reserve = (await h.entriesOf("item_status")).map((e) => e.payload);
      expect(reserve).toContainEqual({
        itemId: "it-1",
        status: "reserve",
        stage: "structural_screening",
        reason: "reserve_beyond_target",
        round: 0,
      });
    });

    it("selection reads icvi and kappa from the content panel output and stability from the stored response", async () => {
      const h = await makeHarness({
        verdicts: VERDICTS,
        handler: (req) =>
          okResponse(req.item_ids, {
            bootega: {
              removed_items: [],
              removed_stability_scores: {},
              reason: "TEST ONLY",
              stability_per_item: {
                it_1: 0.11,
                it_2: 0.77,
                it_3: 0.33,
                it_4: 0.44,
              },
            },
          }),
      });
      completed(await h.core.run(h.ctx()));
      const [entry] = await h.entriesOf("selection");
      expect(entry?.subject).toBe("final#r0");
      const dims = (
        entry?.payload as {
          dimensions: {
            dimensionId: string;
            ranking: Record<string, unknown>[];
          }[];
        }
      ).dimensions;
      const d1 = dims.find((d) => d.dimensionId === "d1");
      expect(d1?.ranking.find((c) => c.itemId === "it-2")).toEqual({
        itemId: "it-2",
        iCvi: 1,
        kappaStar: 0.9,
        stability: 0.77,
        attributeFlagCount: 0,
      });
      expect(d1?.ranking.find((c) => c.itemId === "it-1")).toMatchObject({
        iCvi: 0.5,
        stability: 0.11,
      });
    });

    it("a dimension below the target keeps all its items", async () => {
      const h = await makeHarness({ verdicts: VERDICTS });
      const output = completed(await h.core.run(h.ctx()));
      expect(output.selectedItemIds).toContain("it-4");
      expect(output.reserveItemIds).not.toContain("it-4");
    });

    it("selection entry is reused on a repeated attempt", async () => {
      const h = await makeHarness({ verdicts: VERDICTS });
      const first = completed(await h.core.run(h.ctx()));
      const second = completed(await h.fresh().run(h.ctx()));
      expect(second).toEqual(first);
      expect(await h.entriesOf("selection")).toHaveLength(1);
      const reserve = (await h.entriesOf("item_status")).filter(
        (e) => (e.payload as { status?: string }).status === "reserve",
      );
      expect(reserve).toHaveLength(1);
    });

    it("output validates and carries the copy keys", async () => {
      const h = await makeHarness({ verdicts: VERDICTS });
      const output = completed(await h.core.run(h.ctx()));
      expect(structuralOutputSchema.parse(output)).toEqual(output);
      expect(output.copyKeys).toEqual({
        label: "labels.structural_screening",
        statement: "statements.structural_screening",
      });
      expect(output.round).toBe(0);
      expect(output.embedding).toEqual({
        provider: "test-only-provider",
        model: "test-only-embedding-model",
        dimensions: 2,
      });
    });
  });

  describe("rounds", () => {
    it("round 1 screens only the items active in round 1 and keeps the round 0 entries", async () => {
      const h = await makeHarness({
        handler: (req) =>
          req.item_ids.includes("it_2")
            ? okResponse(req.item_ids, {
                uva: {
                  removed_items: ["it_2"],
                  removed_wto_scores: {
                    it_2: { redundant_with: "it_1", wto: 0.5 },
                  },
                  reason: "TEST ONLY",
                  last_pass_discarded: false,
                },
                retained_items: ["it_1", "it_3", "it_4"],
              })
            : okResponse(req.item_ids),
      });
      completed(await h.core.run(h.ctx()));
      const output = completed(
        await h.core.run(h.ctx({ resumeState: { loopRound: 1 } })),
      );
      expect(h.embeddings.calls).toHaveLength(2);
      expect(h.embeddings.calls[1]).toEqual([
        "TEST ONLY item 1",
        "TEST ONLY item 3",
        "TEST ONLY item 4",
      ]);
      expect((h.r.calls[1] as EgaRequest).item_ids).toEqual([
        "it_1",
        "it_3",
        "it_4",
      ]);
      const subjects = (await h.entriesOf("structural_result")).map(
        (e) => e.subject,
      );
      expect(subjects).toEqual(["ega#r0", "ega#r1"]);
      expect((await h.entriesOf("selection")).map((e) => e.subject)).toEqual([
        "final#r0",
        "final#r1",
      ]);
      expect(output.round).toBe(1);
      expect(output.removed).toEqual({ uva: [], bootega: [] });
    });
  });
});
