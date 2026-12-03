/**
 * Item_Writer core (item-pool design "One Stage_Attempt of the Item_Writer_Stage"
 * and "Item_Writer core"; FR-ITEM-1 to 8, 12, 13).
 *
 * One Stage_Attempt:
 *  1. read config (a null key throws ConfigError before any model call);
 *  2. compute the Pool_Plan and return `pool_too_large` before any call;
 *  3. generate the missing items per indicator, resuming from stored counts;
 *  4. revise every open revision request;
 *  5. add items for every open `rewrite` Coverage_Decision;
 *  6. return the output built from the stored pool.
 *
 * Every model call goes through `runTracedStructuredCall`. The code assigns
 * the Item_Id, dimension, indicator, direction, origin and round. No module
 * state; imports nothing from `src/pipeline/`.
 */
import type { LoadOptions, PromptStage } from "@/lib/config";
import { get, getByPath } from "@/lib/config/get";

import type { CallContext, Clock } from "../decision/decide";
import type { BuiltModel } from "../models/targets";
import type { LiteratureReport } from "../literature/schemas";
import type { DroppedItemWriter, DroppedItemRow } from "../pool/dropped-writer";
import { formatItemId } from "../pool/ids";
import type { PoolStore } from "../pool/pool-store";
import {
  activeCountByDimension,
  activeItems,
  buildPoolRecord,
  itemTexts,
  openRevisionRequests,
  openRewriteDimensions,
  storedInitialCounts,
  type PoolRecord,
} from "../pool/record";
import {
  responseFormatSchema,
  type ItemVersion,
  type NewPoolEntry,
  type ResponseFormat,
} from "../pool/schemas";
import { itemStatusSubject, itemVersionSubject } from "../pool/subjects";
import type { PromptTemplate } from "../prompt-registry/registry";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import type { TraceSink } from "../trace/sink";
import { planAdded, planPool, type PoolPlan } from "./plan";
import {
  loadItemWriterPrompts,
  renderGenerationInput,
  renderRevisionInput,
  type ItemWriterPrompts,
} from "./prompts";
import {
  generationSchema,
  itemWriterOutputSchema,
  revisionSchema,
  type ItemWriterOutput,
} from "./schemas";

export interface ItemWriterDeps {
  /** Real: `buildStageModel("item_writer", config)`. Called at most once per attempt, before the first call. */
  buildModel(config?: LoadOptions): BuiltModel;
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly sink: TraceSink;
  readonly pool: PoolStore;
  readonly dropped: DroppedItemWriter;
  readonly clock: Clock;
  /** Hash of the Procedure_Config file (`getConfigHash("procedure")`). */
  configHash(): string;
  readonly config?: LoadOptions;
}

export interface ItemWriterArgs {
  readonly runId: string;
  readonly stageResultId: string | null;
  /** `ctx.resumeState.loopRound`. */
  readonly round: number;
  readonly report: LiteratureReport;
  readonly creatorRole: "scientist" | "business";
}

export type ItemWriterResult =
  | { kind: "completed"; output: ItemWriterOutput }
  | { kind: "pool_too_large"; poolSize: number; maxPoolSize: number };

const DUPLICATE_REASON = "duplicate_text";

/** Trim, collapse whitespace, fold case (FR-ITEM-3.4). */
function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

interface DuplicateDrop {
  readonly itemId: string;
  readonly version: number;
  readonly duplicateOf: string;
}

function locate(
  report: LiteratureReport,
  dimensionId: string,
  indicatorId: string,
): {
  dimension: { id: string; name: string; definition: string };
  indicator: { id: string; description: string };
} {
  const dimension = report.framework.dimensions.find(
    (d) => d.id === dimensionId,
  );
  const indicator = dimension?.indicators.find((i) => i.id === indicatorId);
  if (dimension === undefined || indicator === undefined) {
    throw new Error(
      `Indicator ${indicatorId} does not belong to dimension ${dimensionId} in the Literature_Report.`,
    );
  }
  return {
    dimension: {
      id: dimension.id,
      name: dimension.name,
      definition: dimension.definition.text,
    },
    indicator: {
      id: indicator.id,
      description: indicator.description.text,
    },
  };
}

export function createItemWriter(deps: ItemWriterDeps): {
  run(args: ItemWriterArgs): Promise<ItemWriterResult>;
} {
  const config = deps.config;

  async function run(args: ItemWriterArgs): Promise<ItemWriterResult> {
    const { runId, stageResultId, round, report } = args;

    // 1. Config reads, before the first model call.
    const targetPerDimension = get(
      "procedure",
      "item_generation.target_items_per_dimension",
      config,
    );
    const multiplier = get(
      "procedure",
      "item_generation.pool_multiplier",
      config,
    );
    const rounding = get("procedure", "item_generation.pool_rounding", config);
    const maxPoolSize = get(
      "procedure",
      "item_generation.max_pool_size",
      config,
    );
    // `response_format` is a section, not a leaf: read its three leaves.
    const responseFormat: ResponseFormat = responseFormatSchema.parse({
      min_option: getByPath(
        "procedure",
        "item_generation.response_format.min_option",
        config,
      ),
      max_option: getByPath(
        "procedure",
        "item_generation.response_format.max_option",
        config,
      ),
      options: getByPath(
        "procedure",
        "item_generation.response_format.options",
        config,
      ),
    });
    get("procedure", "content_panel.min_items_per_dimension", config);
    get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);

    // 2. Pool_Plan and the size check, before any call.
    const plan: PoolPlan = planPool({
      dimensions: report.framework.dimensions.map((d) => ({
        id: d.id,
        indicatorIds: d.indicators.map((i) => i.id),
      })),
      targetPerDimension,
      multiplier,
      rounding,
    });
    if (plan.total > maxPoolSize) {
      return { kind: "pool_too_large", poolSize: plan.total, maxPoolSize };
    }

    let record: PoolRecord = await deps.pool.load(runId);
    const prompts: ItemWriterPrompts = loadItemWriterPrompts({
      loadPrompt: deps.loadPrompt,
      ...(config === undefined ? {} : { config }),
    });

    let built: BuiltModel | undefined;
    const model = (): BuiltModel => {
      built ??= deps.buildModel(config);
      return built;
    };

    const writeDropped = async (
      drops: readonly DuplicateDrop[],
    ): Promise<void> => {
      for (const drop of drops) {
        const row: DroppedItemRow = {
          runId,
          itemRef: `${drop.itemId}@v${drop.version}`,
          stage: "item_writer",
          reason: DUPLICATE_REASON,
          metricValues: { duplicateOf: drop.duplicateOf },
          thresholdValue: null,
          configHash: deps.configHash(),
        };
        await deps.dropped.writeOnce(row);
      }
    };

    const appendEntries = async (
      entries: readonly NewPoolEntry[],
    ): Promise<void> => {
      const stored = await deps.pool.append(runId, stageResultId, entries);
      record = buildPoolRecord([...record.entries, ...stored]);
    };

    // Reconcile: a duplicate stored by an earlier attempt whose row was not written.
    {
      const existing = await deps.dropped.listForRun(runId);
      const missing: DuplicateDrop[] = [];
      for (const entry of record.entries) {
        if (
          entry.kind !== "item_status" ||
          entry.payload.status !== "dropped" ||
          entry.payload.stage !== "item_writer" ||
          entry.payload.reason !== DUPLICATE_REASON
        ) {
          continue;
        }
        const item = record.items[entry.payload.itemId];
        if (item === undefined) continue;
        const itemRef = `${item.itemId}@v${item.current.version}`;
        if (
          existing.some(
            (r) =>
              r.itemRef === itemRef &&
              r.stage === "item_writer" &&
              r.reason === DUPLICATE_REASON,
          )
        ) {
          continue;
        }
        const normalized = normalizeText(item.current.text);
        const original = itemTexts(record).find(
          (t) =>
            t.itemId !== item.itemId && normalizeText(t.text) === normalized,
        );
        if (original === undefined) continue;
        missing.push({
          itemId: item.itemId,
          version: item.current.version,
          duplicateOf: original.itemId,
        });
      }
      await writeDropped(missing);
    }

    /** Builds the entries of new versions, dropping duplicates (FR-ITEM-3.4). */
    const buildEntries = (
      versions: readonly ItemVersion[],
      ownerOf: (v: ItemVersion) => string | null,
    ): { entries: NewPoolEntry[]; drops: DuplicateDrop[] } => {
      const seen: Record<string, string> = Object.create(null) as Record<
        string,
        string
      >;
      for (const t of itemTexts(record)) {
        const key = normalizeText(t.text);
        if (!(key in seen)) seen[key] = t.itemId;
      }
      const entries: NewPoolEntry[] = [];
      const drops: DuplicateDrop[] = [];
      for (const version of versions) {
        entries.push({
          kind: "item_version",
          subject: itemVersionSubject(version),
          payload: version,
        });
        const key = normalizeText(version.text);
        const earlier = seen[key];
        const self = ownerOf(version);
        if (earlier !== undefined && earlier !== self) {
          const payload = {
            itemId: version.itemId,
            status: "dropped" as const,
            stage: "item_writer" as const,
            reason: DUPLICATE_REASON,
            round: version.round,
          };
          entries.push({
            kind: "item_status",
            subject: itemStatusSubject(payload),
            payload,
          });
          drops.push({
            itemId: version.itemId,
            version: version.version,
            duplicateOf: earlier,
          });
        } else if (earlier === undefined) {
          seen[key] = version.itemId;
        }
      }
      return { entries, drops };
    };

    /** One generation call for one indicator, then one append (FR-ITEM-3.5). */
    const generate = async (
      dimensionId: string,
      indicatorId: string,
      count: number,
      origin: "ai_initial" | "ai_added",
    ): Promise<void> => {
      const { dimension, indicator } = locate(report, dimensionId, indicatorId);
      const context: CallContext = {
        runId,
        stageResultId,
        itemId: null,
        indicator: indicator.id,
      };
      const result = await runTracedStructuredCall({
        built: model(),
        prompt: prompts.generation,
        input: renderGenerationInput({
          report,
          dimension,
          indicator,
          count,
          responseFormat,
          adaptive: itemTexts(record),
        }),
        schema: generationSchema(count),
        callKind: "item_generation",
        context,
        sink: deps.sink,
        clock: deps.clock,
        ...(config === undefined ? {} : { config }),
      });
      let next = record.nextItemNumber;
      const versions: ItemVersion[] = result.value.items.map((item) => ({
        itemId: formatItemId(next++),
        version: 1,
        text: item.text,
        dimensionId: dimension.id,
        indicatorId: indicator.id,
        direction: "aligned" as const,
        feature: item.feature,
        context: item.context,
        origin,
        round,
        basedOnVersion: null,
      }));
      const { entries, drops } = buildEntries(versions, () => null);
      await appendEntries(entries);
      await writeDropped(drops);
    };

    // 3. Initial pool, per indicator in framework order, from stored counts.
    const stored = storedInitialCounts(record);
    for (const planned of plan.dimensions) {
      for (const indicator of planned.indicators) {
        const have = stored[indicator.indicatorId] ?? 0;
        const missing = indicator.count - have;
        if (missing > 0) {
          await generate(
            planned.dimensionId,
            indicator.indicatorId,
            missing,
            "ai_initial",
          );
        }
      }
    }

    // 4. Revisions, in seq order.
    for (const request of openRevisionRequests(record)) {
      const item = record.items[request.itemId];
      if (item === undefined || item.current.version > request.version)
        continue;
      const { dimension, indicator } = locate(
        report,
        item.current.dimensionId,
        item.current.indicatorId,
      );
      const result = await runTracedStructuredCall({
        built: model(),
        prompt: prompts.revision,
        input: renderRevisionInput({
          report,
          item: {
            itemId: item.itemId,
            text: item.current.text,
            dimensionId: dimension.id,
            indicatorId: indicator.id,
            failed: request.failed,
          },
          responseFormat,
          adaptive: itemTexts(record),
        }),
        schema: revisionSchema,
        callKind: "item_revision",
        context: {
          runId,
          stageResultId,
          itemId: item.itemId,
          indicator: indicator.id,
        },
        sink: deps.sink,
        clock: deps.clock,
        ...(config === undefined ? {} : { config }),
      });
      const revised: ItemVersion = {
        itemId: item.itemId,
        version: item.current.version + 1,
        text: result.value.text,
        dimensionId: dimension.id,
        indicatorId: indicator.id,
        direction: "aligned",
        feature: result.value.feature,
        context: result.value.context,
        origin: "ai_revision",
        round,
        basedOnVersion: request.version,
      };
      const { entries, drops } = buildEntries([revised], (v) => v.itemId);
      await appendEntries(entries);
      await writeDropped(drops);
    }

    // 5. Added items for every open rewrite decision, in framework order.
    const dimensionOrder = report.framework.dimensions.map((d) => d.id);
    const open = [...openRewriteDimensions(record)].sort(
      (a, b) =>
        dimensionOrder.indexOf(a.dimensionId) -
        dimensionOrder.indexOf(b.dimensionId),
    );
    if (open.length > 0) {
      const active = activeCountByDimension(record);
      const addedPlans = open.map((decision) => ({
        dimensionId: decision.dimensionId,
        counts: planAdded(
          plan,
          decision.dimensionId,
          active[decision.dimensionId] ?? 0,
        ),
      }));
      const added = addedPlans.reduce(
        (sum, p) => sum + p.counts.reduce((s, c) => s + c.count, 0),
        0,
      );
      const poolSize = activeItems(record).length + added;
      if (poolSize > maxPoolSize) {
        return { kind: "pool_too_large", poolSize, maxPoolSize };
      }
      for (const addedPlan of addedPlans) {
        for (const entry of addedPlan.counts) {
          await generate(
            addedPlan.dimensionId,
            entry.indicatorId,
            entry.count,
            "ai_added",
          );
        }
      }
    }

    // 6. Output from the stored pool.
    const active = activeItems(record);
    const output: ItemWriterOutput = itemWriterOutputSchema.parse({
      report,
      responseFormat,
      plan,
      round,
      activeItemIds: active.map((i) => i.itemId),
      changedItemIds: active
        .filter((i) => i.versions.some((v) => v.round === round))
        .map((i) => i.itemId),
    });
    return { kind: "completed", output };
  }

  return { run };
}
