/**
 * Structural_Screening core (structural-and-rehearsal design "Attempt rules";
 * FR-STRUCT-18 to FR-STRUCT-38).
 *
 * One Stage_Attempt:
 *  1. read config before any call;
 *  2. parse the input;
 *  3. read the pool (active items, numeric Item_Id order);
 *  4. embed and call R only when the `ega#r<round>` entry is absent;
 *  5. removals (UVA, then bootEGA): `dropped_items` row, then `item_status`;
 *  6. Coverage_Gate (`applyCoverageAnswer`, `planCoverage`) and its IO;
 *  7. selection (stored entry reused);
 *  8. output.
 *
 * Imports nothing from `src/pipeline/` (failures are thrown as
 * `StructuralScreeningFailure`; the stage adapter maps it to a
 * NonRetryableStageFailure with the same code, copy key and details), and nothing
 * from `src/agents/pool/*` (pool access goes through `pool-port.ts`). The stage
 * context and outcome are declared structurally, as the adapter's types are
 * assignable to them.
 *
 * shortcut: embeddings are not stored, only the R response. A retry after an R failure embeds again (a few dozen short texts). Store vectors only if the owner's provider proves slow or paid enough to matter.
 */
import type { LoadOptions } from "@/lib/config";
import { buildEgaConfig } from "@/lib/config/ega";
import { get } from "@/lib/config/get";
import { getConfigHash } from "@/lib/config/hash";
import type { EmbeddingClient } from "@/lib/embeddings/client";
import { mapEgaIds, toRItemId } from "@/lib/r-service/ids";
import { RServiceError } from "@/lib/r-service/errors";
import type { RClient } from "@/lib/r-service/client";
import type { EgaRequest, EgaResponse } from "@/lib/r-service/schemas";

import {
  contentPanelOutputSchema,
  panelRatingPayloadSchema,
} from "../content-panel/schemas";
import {
  itemRefOf,
  toDroppedRow,
  type ApplyCoverageAnswerArgs,
  type ApplyCoverageAnswerResult,
  type CommitteeRow,
  type CoverageOption,
  type CoveragePlan,
  type DroppedItemRow,
  type DroppedItemWriter,
  type DroppedRowDraft,
  type ItemStatusPayload,
  type PlanCoverageArgs,
  type StructuralItem,
  type StructuralPoolPort,
} from "./pool-port";
import {
  resultSubject,
  selectionPayloadSchema,
  selectionSubject,
  structuralOutputSchema,
  structuralResultPayloadSchema,
  type SelectionPayload,
  type StructuralOutput,
  type StructuralResultPayload,
} from "./schemas";
import {
  selectFinal,
  type SelectionCandidate,
  type SelectionCriterion,
} from "./selection";

// ---------------------------------------------------------------------------
// Structural stage types (no import of the pipeline's stage types)
// ---------------------------------------------------------------------------

export type StructuralLoopReason = "panel_revision" | "too_few_items";

export interface StructuralStageContext {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  /** Parsed here with `contentPanelOutputSchema`. */
  readonly input: unknown;
  /** Present only on resume after an ask. */
  readonly answer?: unknown;
  readonly boundReached?: { readonly reason: StructuralLoopReason };
  readonly resumeState: { readonly loopRound: number };
  readonly stageResultId?: string;
}

export type StructuralOutcome =
  | { kind: "completed"; output: StructuralOutput }
  | {
      kind: "ask";
      question: string;
      options: string[] | null;
      purpose: string;
    }
  | { kind: "loop_back"; reason: "too_few_items" };

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

/** The answered coverage question the resumed attempt applies. */
export interface StructuralInterruptRow {
  readonly id: string;
  readonly purpose: string | null;
  /** The option texts that were shown, in order. */
  readonly options: readonly string[];
  readonly answer: string | null;
}

export interface StructuralInterruptSource {
  /** The latest answered Interrupt_Row of this run with stage `structural_screening`, or null. */
  latestAnswered(runId: string): Promise<StructuralInterruptRow | null>;
}

export interface StructuralCommitteeRecord {
  readonly runId: string;
  readonly stageResultId: string | null;
  readonly stage: CommitteeRow["stage"];
  readonly dimensionId: string;
  readonly choice: CommitteeRow["choice"];
  readonly round: number;
  readonly rationale: string;
  readonly configHash: string;
}

export interface StructuralDecisionWriter {
  /** Idempotent on (runId, stage, dimensionId, round). */
  writeCommitteeOnce(row: StructuralCommitteeRecord): Promise<void>;
}

export interface StructuralDeps {
  readonly pool: StructuralPoolPort;
  readonly dropped: DroppedItemWriter;
  readonly decisions: StructuralDecisionWriter;
  readonly interrupts: StructuralInterruptSource;
  readonly embeddings: EmbeddingClient;
  readonly rClient: RClient;
  planCoverage(args: PlanCoverageArgs): CoveragePlan;
  applyCoverageAnswer(args: ApplyCoverageAnswerArgs): ApplyCoverageAnswerResult;
  readonly clock?: { now(): number };
  /** Hash of the Procedure_Config file. Defaults to `getConfigHash("procedure")`. */
  configHash?(): string;
  readonly config?: LoadOptions;
}

const FAILURE_COPY_KEY = "pipeline_run.failed_generic";

/**
 * A failure no retry can fix. The core does not import `src/pipeline/`; the
 * stage adapter maps this error to a NonRetryableStageFailure with the same
 * code, copy key and details.
 */
export class StructuralScreeningFailure extends Error {
  override readonly name = "StructuralScreeningFailure";
  readonly code: string;
  readonly copyKey: string;
  readonly details: Readonly<Record<string, string>>;
  constructor(input: {
    code: string;
    copyKey: string;
    details?: Readonly<Record<string, string>>;
    message: string;
  }) {
    super(input.message);
    this.code = input.code;
    this.copyKey = input.copyKey;
    this.details = Object.freeze({ ...(input.details ?? {}) });
  }
}

function failure(code: string, message: string): StructuralScreeningFailure {
  return new StructuralScreeningFailure({
    code,
    copyKey: FAILURE_COPY_KEY,
    message,
  });
}

function fill(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.split(`{${name}}`).join(value),
    template,
  );
}

function numericPart(itemId: string): number {
  return Number(itemId.slice(itemId.indexOf("-") + 1));
}

const byNumericId = (a: string, b: string): number =>
  numericPart(a) - numericPart(b);

/** Same item ids twice, or an id outside `allowed`. */
function checkEgaSets(sent: readonly string[], res: EgaResponse): void {
  const allowed = new Set(sent);
  const seen = new Set<string>();
  const parts: [string, readonly string[]][] = [
    ["uva.removed_items", res.uva.removed_items],
    ["bootega.removed_items", res.bootega.removed_items],
    ["retained_items", res.retained_items],
  ];
  for (const [name, ids] of parts) {
    for (const id of ids) {
      if (!allowed.has(id)) {
        throw failure(
          "ega_result_mismatch",
          `The R service returned item ${id} in ${name}, but it was not sent.`,
        );
      }
      if (seen.has(id)) {
        throw failure(
          "ega_result_mismatch",
          `The R service returned item ${id} more than once across removed and retained items.`,
        );
      }
      seen.add(id);
    }
  }
  for (const id of sent) {
    if (!seen.has(id)) {
      throw failure(
        "ega_result_mismatch",
        `The R service did not return item ${id} as removed or retained.`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

export function createStructuralCore(deps: StructuralDeps): {
  run(ctx: StructuralStageContext): Promise<StructuralOutcome>;
} {
  const config = deps.config;
  const now = deps.clock?.now.bind(deps.clock) ?? (() => performance.now());

  async function run(ctx: StructuralStageContext): Promise<StructuralOutcome> {
    const { runId } = ctx;
    const stageResultId = ctx.stageResultId ?? null;
    const round = ctx.resumeState.loopRound;
    const bound = ctx.boundReached !== undefined;

    // 1. Config, before any embedding or R call.
    const egaConfig = buildEgaConfig(config);
    const order: SelectionCriterion[] = [
      ...get("procedure", "structural_screening.selection_order", config),
    ];
    const target = get(
      "procedure",
      "item_generation.target_items_per_dimension",
      config,
    );
    const minimum = get(
      "procedure",
      "content_panel.min_items_per_dimension",
      config,
    );
    get("model", "embedding.provider", config);
    get("model", "embedding.model", config);
    get("model", "embedding.dimensions", config);
    get("model", "embedding.max_batch_size", config);
    const copy = {
      coverageQuestion: get("copy", "pool.coverage_question", config),
      mergeQuestion: get("copy", "pool.merge_question", config),
      rationale: get("copy", "pool.committee_rationale", config),
      label: {
        rewrite: get("copy", "pool.option_rewrite", config),
        merge: get("copy", "pool.option_merge", config),
        drop: get("copy", "pool.option_drop", config),
        continue: get("copy", "pool.option_continue", config),
      },
    };
    const configHash =
      deps.configHash === undefined
        ? getConfigHash("procedure", config)
        : deps.configHash();

    // 2. Input.
    const input = contentPanelOutputSchema.parse(ctx.input);
    const report = input.report;
    const framework = report.framework.dimensions;
    const dimensionName = (id: string): string =>
      framework.find((d) => d.id === id)?.name ?? id;
    const dimensions = framework.map((d) => ({ id: d.id, name: d.name }));

    // 3. Pool.
    const view = await deps.pool.read(runId);
    const active = view.items;
    const activeById = new Map<string, StructuralItem>(
      active.map((i) => [i.itemId, i]),
    );

    // 4. R result.
    const storedRaw = await deps.pool.findEntry(
      runId,
      "structural_result",
      resultSubject(round),
    );
    let stored: StructuralResultPayload;
    if (storedRaw !== null) {
      stored = structuralResultPayloadSchema.parse(storedRaw);
    } else {
      // The minimum mirrors the /ega request minimum of 3 rows (R validator EGA_MIN_ITEMS).
      if (active.length < 3) {
        throw failure(
          "too_few_active_items",
          `Structural screening needs at least three active items; the pool has ${active.length}.`,
        );
      }
      const intended = active.map((item) => {
        const position = framework.findIndex((d) => d.id === item.dimensionId);
        if (position === -1) {
          throw new Error(
            `Item ${item.itemId} belongs to dimension ${item.dimensionId}, which the Literature_Report does not contain.`,
          );
        }
        return position;
      });
      const embedded = await deps.embeddings.embedTexts(
        active.map((i) => i.text),
      );
      const request: EgaRequest = {
        embeddings: embedded.vectors,
        item_ids: active.map((i) => toRItemId(i.itemId)),
        intended_dimensions: intended,
        config: egaConfig,
      };
      const started = now();
      let response: EgaResponse;
      try {
        response = mapEgaIds(await deps.rClient.ega(request));
      } catch (e) {
        if (e instanceof RServiceError && !e.retryable) {
          throw new StructuralScreeningFailure({
            code: "r_service_contract",
            copyKey: FAILURE_COPY_KEY,
            details: e.fieldPath === null ? {} : { field_path: e.fieldPath },
            message: `The R service rejected the /ega request or returned a body outside its contract${
              e.fieldPath === null ? "" : ` (field ${e.fieldPath})`
            }: ${e.serviceMessage ?? e.message}`,
          });
        }
        throw e;
      }
      const durationMs = Math.round(now() - started);
      const sent = active.map((i) => i.itemId);
      checkEgaSets(sent, response);
      const payload: StructuralResultPayload =
        structuralResultPayloadSchema.parse({
          round,
          configHash,
          embedding: {
            provider: embedded.provider,
            model: embedded.model,
            dimensions: embedded.dimensions,
            batchCount: embedded.batchCount,
            latencyMs: Math.round(embedded.latencyMs),
            tokenUsage: embedded.tokenUsage,
          },
          rCall: { durationMs },
          itemIds: sent,
          intendedDimensions: intended,
          response,
        });
      await deps.pool.appendResult(
        runId,
        stageResultId,
        resultSubject(round),
        payload,
      );
      stored = payload;
    }
    const ega = stored.response;

    // 5. Removals: UVA first, then bootEGA, each in Item_Id order.
    const droppedIds: string[] = [];
    const remove = async (
      itemId: string,
      reason: "uva_redundant" | "bootega_unstable",
      metricValues: Record<string, unknown>,
      thresholdValue: number,
    ): Promise<void> => {
      const item = activeById.get(itemId);
      // Not active any more: an earlier attempt already dropped it.
      if (item === undefined) return;
      const row: DroppedItemRow = {
        runId,
        itemRef: itemRefOf(itemId, item.version),
        stage: "structural_screening",
        reason,
        metricValues,
        thresholdValue,
        configHash,
      };
      // The row first: a crash between the writes leaves the item active, and the retry writes both once.
      await deps.dropped.writeOnce(row);
      await deps.pool.appendDropped(runId, stageResultId, {
        itemId,
        status: "dropped",
        stage: "structural_screening",
        reason,
        round,
      });
      droppedIds.push(itemId);
    };
    for (const id of [...ega.uva.removed_items].sort(byNumericId)) {
      const score = ega.uva.removed_wto_scores[id];
      await remove(
        id,
        "uva_redundant",
        {
          wto: score?.wto ?? null,
          redundant_with: score?.redundant_with ?? null,
          round,
        },
        egaConfig.wto_threshold,
      );
    }
    for (const id of [...ega.bootega.removed_items].sort(byNumericId)) {
      await remove(
        id,
        "bootega_unstable",
        { stability: ega.bootega.removed_stability_scores[id] ?? null, round },
        egaConfig.stability_threshold,
      );
    }

    // 6. Coverage_Gate and its IO.
    const writeDropped = async (
      drafts: readonly DroppedRowDraft[],
    ): Promise<void> => {
      for (const d of drafts) {
        await deps.dropped.writeOnce(toDroppedRow(d, runId, configHash));
        const id = d.itemRef.split("@v")[0];
        if (id !== undefined) droppedIds.push(id);
      }
    };
    const askOutcome = (
      plan: Extract<CoveragePlan, { kind: "ask" }>,
    ): StructuralOutcome => {
      if (plan.step === "choice") {
        return {
          kind: "ask",
          question: fill(copy.coverageQuestion, {
            dimension_name: dimensionName(plan.dimensionId),
            active_count: String(plan.activeCount),
            minimum: String(plan.minimum),
          }),
          options: plan.options.map((o) => copy.label[o]),
          purpose: plan.purpose,
        };
      }
      return {
        kind: "ask",
        question: fill(copy.mergeQuestion, {
          dimension_name: dimensionName(plan.dimensionId),
        }),
        options: plan.targets.map((t) => t.name),
        purpose: plan.purpose,
      };
    };

    let record = (await deps.pool.read(runId)).record;

    if (ctx.answer !== undefined) {
      const row = await deps.interrupts.latestAnswered(runId);
      const answer =
        typeof ctx.answer === "string" ? ctx.answer : (row?.answer ?? null);
      if (row === null || row.purpose === null || answer === null) {
        throw new Error(
          `Run ${runId} resumed with an answer but has no answered structural_screening question with a purpose.`,
        );
      }
      const answered = record.entries.some(
        (e) =>
          e.kind === "coverage_decision" && e.payload.interruptId === row.id,
      );
      if (!answered) {
        let optionKinds: CoverageOption[] | undefined;
        if (!row.purpose.startsWith("coverage_merge:")) {
          const kinds: CoverageOption[] = [];
          for (const text of row.options) {
            const kind = (["rewrite", "merge", "drop"] as const).find(
              (k) => copy.label[k] === text,
            );
            if (kind === undefined) {
              throw new Error(
                `Shown option ${JSON.stringify(text)} of question ${row.id} matches no pool option label.`,
              );
            }
            kinds.push(kind);
          }
          optionKinds = kinds;
        }
        const applied = deps.applyCoverageAnswer({
          record,
          purpose: row.purpose,
          answer,
          round,
          stage: "structural_screening",
          interruptId: row.id,
          options: row.options,
          dimensions,
          ...(optionKinds === undefined ? {} : { optionKinds }),
        });
        await writeDropped(applied.dropped);
        await deps.pool.appendEntries(runId, stageResultId, applied.entries);
        if (applied.followUp !== null) {
          if (applied.followUp.kind !== "ask") {
            throw new Error("A coverage follow-up must be an ask plan.");
          }
          return askOutcome(applied.followUp);
        }
        record = (await deps.pool.read(runId)).record;
      }
    }

    const plan = deps.planCoverage({
      record,
      creatorRole: ctx.creatorRole,
      minimum,
      boundReached: bound,
      round,
      stage: "structural_screening",
      dimensions,
    });
    if (plan.kind === "ask") return askOutcome(plan);
    if (plan.kind === "decided") {
      await writeDropped(plan.dropped);
      await deps.pool.appendEntries(runId, stageResultId, plan.entries);
      for (const row of plan.committee) {
        await deps.decisions.writeCommitteeOnce({
          runId,
          stageResultId,
          stage: row.stage,
          dimensionId: row.dimensionId,
          choice: row.choice,
          round: row.round,
          rationale: fill(copy.rationale, {
            dimension_name: row.dimensionName,
            active_count: String(row.activeCount),
            minimum: String(row.minimum),
            choice: copy.label[row.choice],
          }),
          configHash,
        });
      }
      if (plan.outcome === "loop_back") {
        if (bound) {
          throw new Error(
            "Coverage_Gate planned loop_back while a Loop_Bound is reached.",
          );
        }
        return { kind: "loop_back", reason: "too_few_items" };
      }
    }

    // 7. Selection, from stored values only.
    const afterCoverage = await deps.pool.read(runId);
    const selectionRaw = await deps.pool.findEntry(
      runId,
      "selection",
      selectionSubject(round),
    );
    let selection: SelectionPayload;
    if (selectionRaw !== null) {
      selection = selectionPayloadSchema.parse(selectionRaw);
    } else {
      const candidates: SelectionCandidate[] = afterCoverage.items.map(
        (item) => {
          const raw = afterCoverage.verdictFor(item.itemId, item.version);
          const verdict =
            raw === null ? null : panelRatingPayloadSchema.parse(raw);
          const iCvi = verdict?.criterion === "verdict" ? verdict.iCvi : null;
          const kappaStar =
            verdict?.criterion === "verdict" ? verdict.kappaStar : null;
          return {
            itemId: item.itemId,
            dimensionId: item.dimensionId,
            iCvi,
            kappaStar,
            stability: ega.bootega.stability_per_item[item.itemId] ?? null,
            attributeFlagCount: item.attributeFlagCount,
          };
        },
      );
      const result = selectFinal({
        candidates,
        dimensionOrder: framework.map((d) => d.id),
        order,
        target,
      });
      selection = selectionPayloadSchema.parse({
        round,
        order,
        target,
        dimensions: result.dimensions.map((d) => ({
          dimensionId: d.dimensionId,
          selected: d.selected,
          reserve: d.reserve,
          ranking: d.ranking.map((c) => ({
            itemId: c.itemId,
            iCvi: c.iCvi,
            kappaStar: c.kappaStar,
            stability: c.stability,
            attributeFlagCount: c.attributeFlagCount,
          })),
        })),
      });
      const reserve: ItemStatusPayload[] = selection.dimensions.flatMap((d) =>
        d.reserve.map(
          (itemId): ItemStatusPayload => ({
            itemId,
            status: "reserve",
            stage: "structural_screening",
            reason: "reserve_beyond_target",
            round,
          }),
        ),
      );
      await deps.pool.appendSelection(
        runId,
        stageResultId,
        selectionSubject(round),
        selection,
        reserve,
      );
    }

    // 8. Output.
    const nmi = ega.nmi;
    const output = structuralOutputSchema.parse({
      report,
      responseFormat: input.responseFormat,
      round,
      selectedItemIds: selection.dimensions.flatMap((d) => d.selected),
      reserveItemIds: selection.dimensions.flatMap((d) => d.reserve),
      removed: {
        uva: [...ega.uva.removed_items].sort(byNumericId),
        bootega: [...ega.bootega.removed_items].sort(byNumericId),
      },
      nmi: { initial: nmi.initial, final: nmi.final },
      nmiDrop:
        nmi.initial !== null && nmi.final !== null && nmi.final < nmi.initial,
      embedding: {
        provider: stored.embedding.provider,
        model: stored.embedding.model,
        dimensions: stored.embedding.dimensions,
      },
      copyKeys: {
        label: "labels.structural_screening",
        statement: "statements.structural_screening",
      },
    });
    return { kind: "completed", output };
  }

  return { run };
}
