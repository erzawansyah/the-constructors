/**
 * Language_Reviewer core (item-pool design "One Stage_Attempt of the
 * Language_Reviewer_Stage"; FR-LANG-1 to 7).
 *
 * One Stage_Attempt:
 *  1. read config and validate the Active_Flag_Set, load every prompt, all
 *     before the first model call (a null key throws ConfigError; an invalid
 *     set returns `flag_config_invalid`);
 *  2. reconcile: write the `dropped_items` row of every drop already stored;
 *  3. Review_Set = `changedItemIds` whose current status is `active`;
 *  4. one task per item through `runLimited`: per decision key reuse or
 *     `decide()`, quote entry for a raised flag, then drop;
 *  5. dimension and scale flags over the items still active;
 *  6. return the output with `metrics`.
 *
 * Decisions go through `decide()` (`Criterion.key` = decision key); quotes go
 * through `runTracedStructuredCall`. No module state; imports nothing from
 * `src/pipeline/`.
 */
import { Uncertain } from "@strands-agents/sdk";

import type { LoadOptions, PromptStage } from "@/lib/config";
import { get } from "@/lib/config/get";

import { decide, type CallContext, type Clock } from "../decision/decide";
import type { BuiltModel } from "../models/targets";
import type { DroppedItemRow, DroppedItemWriter } from "../pool/dropped-writer";
import type { PoolStore } from "../pool/pool-store";
import {
  activeItems,
  buildPoolRecord,
  effectiveDimensionOf,
  type ItemState,
  type PoolRecord,
} from "../pool/record";
import type {
  LanguageFlagPayload,
  NewPoolEntry,
  PoolEntry,
} from "../pool/schemas";
import { itemStatusSubject, languageFlagSubject } from "../pool/subjects";
import type { PromptTemplate } from "../prompt-registry/registry";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import type { TraceSink } from "../trace/sink";
import type { ItemWriterOutput } from "../item-writer/schemas";
import { itemWriterOutputSchema } from "../item-writer/schemas";
import {
  validateActiveFlags,
  type FlagKind,
  type FlagSpec,
} from "./flags";
import { runLimited } from "./limit";
import {
  loadLanguagePrompts,
  renderItemDecisionInput,
  renderItemsDecisionInput,
  renderTriggerInput,
  type LoadedCriterion,
} from "./prompts";
import {
  languageReviewOutputSchema,
  triggerSchema,
  type LanguageReviewOutput,
} from "./schemas";

export interface LanguageReviewerDeps {
  /** Real: `buildStageModel("language_reviewer", config)`. Called at most once per attempt, before the first call. */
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

export interface LanguageReviewerArgs {
  readonly runId: string;
  readonly stageResultId: string | null;
  /** `ctx.resumeState.loopRound`. */
  readonly round: number;
  /** The Item_Writer output. Parsed again here. */
  readonly input: ItemWriterOutput;
}

export type FlagConfigInvalidReason =
  | "not_in_lists"
  | "no_spec"
  | "unsupported"
  | "duplicate"
  | "no_template";

export type LanguageReviewResult =
  | { kind: "completed"; output: LanguageReviewOutput }
  | { kind: "flag_config_invalid"; flag: string; reason: FlagConfigInvalidReason };

type DecisionPayload = Extract<LanguageFlagPayload, { part: "decision" }>;
type StoredAnswer = DecisionPayload["answer"];

const STAGE = "language_reviewer" as const;

function toStoredAnswer(answer: string | boolean | Uncertain): StoredAnswer {
  if (answer instanceof Uncertain) return { kind: "uncertain" };
  if (typeof answer === "boolean") return { kind: "boolean", value: answer };
  return { kind: "option", value: answer };
}

function answerValue(answer: StoredAnswer): string | boolean {
  return answer.kind === "uncertain" ? "uncertain" : answer.value;
}

export function createLanguageReviewer(deps: LanguageReviewerDeps): {
  run(args: LanguageReviewerArgs): Promise<LanguageReviewResult>;
} {
  const config = deps.config;

  async function run(args: LanguageReviewerArgs): Promise<LanguageReviewResult> {
    const { runId, stageResultId, round } = args;
    const input = itemWriterOutputSchema.parse(args.input);
    const report = input.report;

    // 1. Config, flag validation and prompts, before the first model call.
    const defect = get("procedure", "language_review.defect_flags", config);
    const attribute = get("procedure", "language_review.attribute_flags", config);
    const active = get("procedure", "language_review.active_flags", config);
    const uncertainRule = get(
      "procedure",
      "language_review.uncertain_defect_rule",
      config,
    );
    const maxConcurrent = get("runtime", "decisions.max_concurrent", config);
    get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);

    const validation = validateActiveFlags({ active, defect, attribute });
    if (!validation.ok) {
      return {
        kind: "flag_config_invalid",
        flag: validation.flag,
        reason: validation.reason,
      };
    }
    const kindOf: ReadonlyMap<string, FlagKind> = validation.kindOf;
    const activeSet = new Set(active);
    const prompts = loadLanguagePrompts(
      { loadPrompt: deps.loadPrompt, ...(config === undefined ? {} : { config }) },
      validation.keys,
    );
    if (!prompts.ok) {
      return {
        kind: "flag_config_invalid",
        flag: prompts.decisionKey,
        reason: "no_template",
      };
    }
    const itemKeys = validation.keys.filter((s) => s.level === "item");
    const dimensionKeys = validation.keys.filter((s) => s.level === "dimension");
    const scaleKeys = validation.keys.filter((s) => s.level === "scale");

    // Shared state of the attempt. Appends are serialized by the store.
    const entries: PoolEntry[] = [...(await deps.pool.load(runId)).entries];
    const byKey = new Map<string, PoolEntry>();
    const index = (e: PoolEntry): void => {
      byKey.set(`${e.kind}\u0000${e.subject}`, e);
    };
    entries.forEach(index);
    const lookup = (kind: PoolEntry["kind"], subject: string) =>
      byKey.get(`${kind}\u0000${subject}`);
    const append = async (entry: NewPoolEntry): Promise<void> => {
      const stored = await deps.pool.append(runId, stageResultId, [entry]);
      for (const e of stored) {
        entries.push(e);
        index(e);
      }
    };

    const metrics = {
      decisions: 0,
      reused: 0,
      uncertain: 0,
      quotes: 0,
      skippedAfterDrop: 0,
    };

    let built: BuiltModel | undefined;
    const model = (): BuiltModel => {
      built ??= deps.buildModel(config);
      return built;
    };

    const decisionOf = (subject: string): DecisionPayload | undefined => {
      const e = lookup("language_flag", subject);
      return e !== undefined &&
        e.kind === "language_flag" &&
        e.payload.part === "decision"
        ? e.payload
        : undefined;
    };
    const quoteOf = (subject: string): string | undefined => {
      const e = lookup("language_flag", subject);
      return e !== undefined &&
        e.kind === "language_flag" &&
        e.payload.part === "quote"
        ? e.payload.quote
        : undefined;
    };

    /** The `dropped_items` row of a stored drop, rebuilt from the stored entries. */
    const droppedRowFor = (
      item: ItemState,
      reason: string,
    ): DroppedItemRow => {
      let decision: DecisionPayload | undefined;
      for (const e of entries) {
        if (
          e.kind === "language_flag" &&
          e.payload.part === "decision" &&
          e.payload.scope === "item" &&
          e.payload.itemId === item.itemId &&
          e.payload.flags.some(
            (f) => f.flag === reason || `${f.flag}_uncertain` === reason,
          )
        ) {
          decision = e.payload;
        }
      }
      const flag =
        decision?.flags.find(
          (f) => f.flag === reason || `${f.flag}_uncertain` === reason,
        )?.flag ?? reason;
      const version = decision?.version ?? item.current.version;
      const quote =
        decision === undefined
          ? undefined
          : quoteOf(
              languageFlagSubject({
                part: "quote",
                itemId: item.itemId,
                version,
                decisionKey: decision.decisionKey,
                quote: "-",
                modelId: "-",
              }),
            );
      return {
        runId,
        itemRef: `${item.itemId}@v${version}`,
        stage: STAGE,
        reason,
        metricValues: {
          flag,
          answer: decision === undefined ? null : answerValue(decision.answer),
          quote: quote ?? null,
        },
        thresholdValue: null,
        configHash: deps.configHash(),
      };
    };

    // 2. Reconcile: a drop stored by an earlier attempt without its row.
    {
      const record0 = buildPoolRecord(entries);
      const existing = await deps.dropped.listForRun(runId);
      for (const e of entries) {
        if (
          e.kind !== "item_status" ||
          e.payload.status !== "dropped" ||
          e.payload.stage !== STAGE
        ) {
          continue;
        }
        const item = record0.items[e.payload.itemId];
        if (item === undefined) continue;
        const row = droppedRowFor(item, e.payload.reason);
        if (
          !existing.some(
            (r) =>
              r.itemRef === row.itemRef &&
              r.stage === row.stage &&
              r.reason === row.reason,
          )
        ) {
          await deps.dropped.writeOnce(row);
        }
      }
    }

    /** Reuse the stored decision or ask once and store it (FR-LANG-5.2). */
    const getDecision = async (a: {
      loaded: LoadedCriterion;
      scope: DecisionPayload["scope"];
      itemId: string | null;
      version: number | null;
      dimensionId: string | null;
      userInput: string;
      context: CallContext;
    }): Promise<DecisionPayload> => {
      const spec = a.loaded.spec;
      const base = {
        part: "decision" as const,
        scope: a.scope,
        itemId: a.itemId,
        version: a.version,
        dimensionId: a.dimensionId,
        decisionKey: spec.decisionKey,
        round,
      };
      const subject = languageFlagSubject({
        ...base,
        flags: [{ flag: "-", kind: "defect", raised: false }],
        answer: { kind: "uncertain" },
        uncertainRule: null,
        criterionVersion: "-",
        modelId: "-",
      });
      const stored = decisionOf(subject);
      if (stored !== undefined) {
        metrics.reused += 1;
        if (stored.answer.kind === "uncertain") metrics.uncertain += 1;
        return stored;
      }

      const result = await decide({
        built: model(),
        prompt: prompts.system,
        input: a.userInput,
        criterion: a.loaded.criterion,
        context: a.context,
        sink: deps.sink,
        clock: deps.clock,
        ...(config === undefined ? {} : { config }),
      });
      metrics.decisions += 1;
      const answer = toStoredAnswer(result.answer);
      if (answer.kind === "uncertain") metrics.uncertain += 1;
      const covered = spec.covers.filter((c) => activeSet.has(c));
      const raised =
        result.answer instanceof Uncertain
          ? []
          : spec.raisedBy(result.answer);
      const flags = covered.map((flag) => ({
        flag,
        kind: kindOf.get(flag) ?? "attribute",
        raised: raised.includes(flag),
      }));
      const payload: DecisionPayload = {
        ...base,
        flags,
        answer,
        uncertainRule:
          answer.kind === "uncertain" && flags.some((f) => f.kind === "defect")
            ? uncertainRule
            : null,
        criterionVersion: a.loaded.version,
        modelId: model().modelId,
      };
      await append({
        kind: "language_flag",
        subject: languageFlagSubject(payload),
        payload,
      });
      return payload;
    };

    const loadedOf = (spec: FlagSpec): LoadedCriterion => {
      const loaded = prompts.criteria.get(spec.decisionKey);
      if (loaded === undefined) {
        throw new Error(`No Flag_Criterion loaded for ${spec.decisionKey}.`);
      }
      return loaded;
    };

    // 3. Review_Set.
    const record1 = buildPoolRecord(entries);
    const reviewSet: ItemState[] = input.changedItemIds.flatMap((id) => {
      const item = record1.items[id];
      return item !== undefined && item.status === "active" ? [item] : [];
    });

    // 4. One task per item; the keys of one item run in sequence (D-IP6).
    const itemTask = (item: ItemState) => async (): Promise<void> => {
      const { itemId, text, dimensionId, indicatorId } = item.current;
      const version = item.current.version;
      const context: CallContext = {
        runId,
        stageResultId,
        itemId,
        indicator: indicatorId,
      };
      for (let i = 0; i < itemKeys.length; i += 1) {
        const spec = itemKeys[i];
        if (spec === undefined) continue;
        const loaded = loadedOf(spec);
        const decision = await getDecision({
          loaded,
          scope: "item",
          itemId,
          version,
          dimensionId: null,
          userInput: renderItemDecisionInput({
            spec,
            report,
            item: { itemId, text, dimensionId, indicatorId },
          }),
          context,
        });

        const raisedFlags = decision.flags.filter((f) => f.raised);
        let quote: string | undefined;
        const quoteSubject = languageFlagSubject({
          part: "quote",
          itemId,
          version,
          decisionKey: spec.decisionKey,
          quote: "-",
          modelId: "-",
        });
        if (raisedFlags.length > 0) {
          quote = quoteOf(quoteSubject);
          if (quote === undefined) {
            const result = await runTracedStructuredCall({
              built: model(),
              prompt: prompts.trigger,
              input: renderTriggerInput({
                itemId,
                text,
                criterionText: loaded.criterion.question,
              }),
              schema: triggerSchema(text),
              callKind: "language_trigger",
              context,
              sink: deps.sink,
              clock: deps.clock,
              ...(config === undefined ? {} : { config }),
            });
            quote = result.value.quote;
            metrics.quotes += 1;
            await append({
              kind: "language_flag",
              subject: quoteSubject,
              payload: {
                part: "quote",
                itemId,
                version,
                decisionKey: spec.decisionKey,
                quote,
                modelId: model().modelId,
              },
            });
          }
        }

        // Drop rule (FR-LANG-2.1 to 2.3, 2.6).
        const defectRaised = decision.flags.find(
          (f) => f.raised && f.kind === "defect",
        );
        let reason: string | undefined = defectRaised?.flag;
        if (
          reason === undefined &&
          decision.answer.kind === "uncertain" &&
          decision.uncertainRule === "drop"
        ) {
          const f = decision.flags.find((x) => x.kind === "defect");
          if (f !== undefined) reason = `${f.flag}_uncertain`;
        }
        if (reason !== undefined) {
          const status = {
            itemId,
            status: "dropped" as const,
            stage: STAGE,
            reason,
            round,
          };
          if (lookup("item_status", itemStatusSubject(status)) === undefined) {
            await append({
              kind: "item_status",
              subject: itemStatusSubject(status),
              payload: status,
            });
          }
          await deps.dropped.writeOnce(droppedRowFor(item, reason));
          metrics.skippedAfterDrop += itemKeys.length - i - 1;
          return;
        }
      }
    };
    await runLimited(reviewSet.map(itemTask), maxConcurrent);

    // 5. Dimension and scale flags, over the items still active (FR-LANG-6.5).
    const record2 = buildPoolRecord(entries);
    const stillActive = activeItems(record2);
    const texts = (items: readonly ItemState[]) =>
      items.map((i) => ({ itemId: i.itemId, text: i.current.text }));
    const wide: (() => Promise<void>)[] = [];
    for (const dimension of report.framework.dimensions) {
      const items = stillActive.filter(
        (i) => effectiveDimensionOf(record2, i) === dimension.id,
      );
      if (items.length === 0) continue;
      for (const spec of dimensionKeys) {
        wide.push(async () => {
          await getDecision({
            loaded: loadedOf(spec),
            scope: "dimension",
            itemId: null,
            version: null,
            dimensionId: dimension.id,
            userInput: renderItemsDecisionInput(texts(items), {
              spec,
              report,
            }),
            context: { runId, stageResultId, itemId: null, indicator: null },
          });
        });
      }
    }
    if (stillActive.length > 0) {
      for (const spec of scaleKeys) {
        wide.push(async () => {
          await getDecision({
            loaded: loadedOf(spec),
            scope: "scale",
            itemId: null,
            version: null,
            dimensionId: null,
            userInput: renderItemsDecisionInput(texts(stillActive), {
              spec,
              report,
            }),
            context: { runId, stageResultId, itemId: null, indicator: null },
          });
        });
      }
    }
    await runLimited(wide, maxConcurrent);

    // 6. Output from the stored pool.
    const final: PoolRecord = buildPoolRecord(entries);
    const output = languageReviewOutputSchema.parse({
      report,
      responseFormat: input.responseFormat,
      plan: input.plan,
      round,
      activeItemIds: activeItems(final).map((i) => i.itemId),
      reviewedItemIds: reviewSet.map((i) => i.itemId),
      droppedItemIds: reviewSet
        .filter((i) => final.items[i.itemId]?.status === "dropped")
        .map((i) => i.itemId),
      metrics,
    });
    return { kind: "completed", output };
  }

  return { run };
}
