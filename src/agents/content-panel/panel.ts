/**
 * Content_Panel core (content-panel design "Attempt rules", "One decide call",
 * "Error handling"; FR-PANEL-05 to 16 and 24 to 37).
 *
 * One Stage_Attempt:
 *  1. read config, copy, prompts and the Judges, all before the first model call;
 *  2. parse the input and rebuild the Pool_Record;
 *  3. Rateable_Items = active items whose current version has no verdict entry;
 *  4. one `decide()` per Judge, item and criterion, stored right after the call;
 *  5. one verdict entry per rated item (pure indices);
 *  6. failing items: `loop_back panel_revision` while `boundReached` is
 *     undefined, drops once it is set;
 *  7. Coverage_Gate (`applyCoverageAnswer`, `planCoverage`) and its IO;
 *  8. output.
 *
 * Imports nothing from `src/pipeline/` and nothing from `src/agents/pool/*`
 * at runtime (types come through `pool-port.ts`). The stage context and the
 * outcome are declared structurally below, as the adapter's `StageContext`
 * and `StageOutcome` are assignable to them.
 */
import { Uncertain } from "@strands-agents/sdk";

import type { Judge, LoadOptions, PromptStage } from "@/lib/config";
import { get } from "@/lib/config/get";

import { UNCERTAIN_VALUE, type Criterion } from "../decision/criterion";
import { decide, type CallContext, type Clock } from "../decision/decide";
import { languageReviewOutputSchema } from "../language-reviewer/schemas";
import type { BuiltModel } from "../models/targets";
import {
  renderPrompt,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompt-registry/registry";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import type { TraceSink } from "../trace/sink";
import {
  attainableICviValues,
  chanceAgreement,
  iCvi as computeICvi,
  modifiedKappa,
  sCviAve,
  tally,
  type UncertainRule,
} from "./indices";
import type {
  ApplyCoverageAnswerArgs,
  ApplyCoverageAnswerResult,
  CommitteeRow,
  CoverageOption,
  CoveragePlan,
  DroppedItemRow,
  DroppedItemWriter,
  DroppedRowDraft,
  PanelPoolPort,
  PlanCoverageArgs,
  VerdictPayload,
} from "./pool-port";
import {
  buildDistinctivenessInput,
  buildRelevanceInput,
  DISTINCTIVENESS_PROMPT_STAGE,
  RELEVANCE_PROMPT_STAGE,
} from "./prompts";
import {
  contentPanelOutputSchema,
  panelRatingPayloadSchema,
  ratingSubject,
  verdictSubject,
  type ContentPanelOutput,
} from "./schemas";
import { comparisonTargets } from "./targets";
import { panelVerdict, type PanelThresholds } from "./verdict";

// ---------------------------------------------------------------------------
// Structural stage types (no import from src/pipeline/)
// ---------------------------------------------------------------------------

export type PanelLoopReason = "panel_revision" | "too_few_items";

export interface PanelStageContext {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  /** Parsed here with `languageReviewOutputSchema`. */
  readonly input: unknown;
  /** Present only on resume after an ask. */
  readonly answer?: unknown;
  readonly boundReached?: { readonly reason: PanelLoopReason };
  readonly resumeState: { readonly loopRound: number };
  readonly stageResultId?: string;
}

export type PanelOutcome =
  | { kind: "completed"; output: ContentPanelOutput }
  | {
      kind: "ask";
      question: string;
      options: string[] | null;
      purpose: string;
    }
  | { kind: "loop_back"; reason: PanelLoopReason };

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

/** The answered coverage question the resumed attempt applies. */
export interface PanelInterruptRow {
  readonly id: string;
  readonly purpose: string | null;
  /** The option texts that were shown, in order. */
  readonly options: readonly string[];
  readonly answer: string | null;
}

export interface PanelInterruptSource {
  /** The latest answered Interrupt_Row of this run with stage `content_panel`, or null. */
  latestAnswered(runId: string): Promise<PanelInterruptRow | null>;
}

export interface PanelCommitteeRecord {
  readonly runId: string;
  readonly stageResultId: string | null;
  readonly stage: CommitteeRow["stage"];
  readonly dimensionId: string;
  readonly choice: CommitteeRow["choice"];
  readonly round: number;
  /** Text from `pool.committee_rationale`, with the option label for `{choice}`. */
  readonly rationale: string;
  readonly configHash: string;
}

export interface PanelDecisionWriter {
  /** Idempotent on (runId, stage, dimensionId, round): a second call writes no second row. */
  writeCommitteeOnce(row: PanelCommitteeRecord): Promise<void>;
}

export interface ContentPanelDeps {
  /** Real: `getJudges`. Throws the `contract` ConfigError for a one-vendor Panel. */
  getJudges(config?: LoadOptions): Judge[];
  /** Real: `buildModel`. Called at most once per Judge and attempt, after all config reads. */
  buildModel(judgeId: string, config?: LoadOptions): BuiltModel;
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly sink: TraceSink;
  readonly pool: PanelPoolPort;
  readonly dropped: DroppedItemWriter;
  readonly decisions: PanelDecisionWriter;
  readonly interrupts: PanelInterruptSource;
  planCoverage(args: PlanCoverageArgs): CoveragePlan;
  applyCoverageAnswer(args: ApplyCoverageAnswerArgs): ApplyCoverageAnswerResult;
  readonly clock: Clock;
  /** Hash of the Procedure_Config file (`getConfigHash("procedure")`). */
  configHash(): string;
  readonly config?: LoadOptions;
}

/** A model answer that is neither a configured option nor `uncertain` (FR-PANEL-14). */
export class PanelAnswerError extends Error {
  override readonly name = "PanelAnswerError";
  readonly judgeId: string;
  readonly itemId: string;
  readonly criterionKey: string;
  constructor(judgeId: string, itemId: string, criterionKey: string) {
    super(
      `Judge '${judgeId}' answered item ${itemId} on criterion '${criterionKey}' with a value that is neither a configured option nor '${UNCERTAIN_VALUE}'.`,
    );
    this.judgeId = judgeId;
    this.itemId = itemId;
    this.criterionKey = criterionKey;
  }
}

function fill(template: string, values: Readonly<Record<string, string>>): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.split(`{${name}}`).join(value),
    template,
  );
}

function nonEmpty(list: readonly string[], key: string): [string, ...string[]] {
  const [first, ...rest] = list;
  if (first === undefined) {
    throw new Error(`Config key ${key} holds an empty list.`);
  }
  return [first, ...rest];
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

export function createContentPanelCore(deps: ContentPanelDeps): {
  run(ctx: PanelStageContext): Promise<PanelOutcome>;
} {
  const config = deps.config;

  async function run(ctx: PanelStageContext): Promise<PanelOutcome> {
    const { runId } = ctx;
    const stageResultId = ctx.stageResultId ?? null;
    const round = ctx.resumeState.loopRound;
    const bound = ctx.boundReached !== undefined;

    // 1. Config, copy, prompts and Judges, before the first model call.
    const relevanceOptions = nonEmpty(
      get("procedure", "content_panel.relevance_options", config),
      "content_panel.relevance_options",
    );
    const relevantOptions = new Set(
      get("procedure", "content_panel.relevant_options", config),
    );
    const uncertainRule: UncertainRule = get(
      "procedure",
      "content_panel.uncertain_rule",
      config,
    );
    const mode = get("procedure", "content_panel.distinctiveness_mode", config);
    const thresholds: PanelThresholds = {
      iCvi: get("procedure", "content_panel.i_cvi_threshold", config),
      iCviCmp: get("procedure", "content_panel.i_cvi_comparison", config),
      kappaStar: get("procedure", "content_panel.kappa_star_threshold", config),
      kappaStarCmp: get("procedure", "content_panel.kappa_star_comparison", config),
    };
    const sCviThreshold = get("procedure", "content_panel.s_cvi_ave_threshold", config);
    get("procedure", "content_panel.max_revision_rounds", config);
    const minimum = get("procedure", "content_panel.min_items_per_dimension", config);
    const distinctivenessOptions =
      mode === "record"
        ? nonEmpty(
            get("procedure", "content_panel.distinctiveness_options", config),
            "content_panel.distinctiveness_options",
          )
        : null;
    const relevanceQuestion = get("copy", "content_panel.relevance_question", config);
    const distinctivenessQuestion =
      mode === "record"
        ? get("copy", "content_panel.distinctiveness_question", config)
        : null;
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
    get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);
    const relevancePrompt: RenderedPrompt = renderPrompt(
      deps.loadPrompt(RELEVANCE_PROMPT_STAGE, config),
      {},
    );
    const distinctivenessPrompt: RenderedPrompt | null =
      mode === "record"
        ? renderPrompt(deps.loadPrompt(DISTINCTIVENESS_PROMPT_STAGE, config), {})
        : null;
    const judges = deps.getJudges(config);
    const configHash = deps.configHash();

    // 2. Input.
    const input = languageReviewOutputSchema.parse(ctx.input);
    const report = input.report;
    const dimensionName = (id: string): string =>
      report.framework.dimensions.find((d) => d.id === id)?.name ?? id;

    // 3. Pool.
    const loaded = await deps.pool.load(runId);
    const ratings: Record<string, Record<string, unknown>> = {
      ...loaded.ratings,
    };
    const activeOf = (record: typeof loaded.record) =>
      record.itemIds.flatMap((id) => {
        const item = record.items[id];
        return item !== undefined && item.status === "active" ? [item] : [];
      });
    const verdictOf = (itemId: string, version: number): VerdictPayload | undefined => {
      const raw = ratings[verdictSubject(itemId, version)];
      if (raw === undefined) return undefined;
      const parsed = panelRatingPayloadSchema.parse(raw);
      if (parsed.criterion !== "verdict") {
        throw new Error(
          `Entry ${verdictSubject(itemId, version)} does not hold a verdict payload.`,
        );
      }
      return parsed;
    };
    const toRate = activeOf(loaded.record).filter(
      (item) => verdictOf(item.itemId, item.current.version) === undefined,
    );

    // 4. Ratings, one call at a time.
    const builtByJudge = new Map<string, BuiltModel>();
    const modelOf = (judgeId: string): BuiltModel => {
      let built = builtByJudge.get(judgeId);
      if (built === undefined) {
        built = deps.buildModel(judgeId, config);
        builtByJudge.set(judgeId, built);
      }
      return built;
    };

    const rate = async (a: {
      judgeIndex: number;
      judge: Judge;
      itemId: string;
      version: number;
      indicator: string;
      key: string;
      question: string;
      options: [string, ...string[]];
      prompt: RenderedPrompt;
      userInput: string;
      targetId: string | null;
    }): Promise<void> => {
      const subject =
        a.targetId === null
          ? ratingSubject(a.judgeIndex + 1, a.itemId, a.version, "relevance")
          : ratingSubject(
              a.judgeIndex + 1,
              a.itemId,
              a.version,
              "distinctiveness",
              a.targetId,
            );
      if (ratings[subject] !== undefined) return;
      const built = modelOf(a.judge.id);
      const criterion: Criterion = {
        key: a.key,
        question: a.question,
        choices: a.options,
        allowUncertain: true,
      };
      const context: CallContext = {
        runId,
        stageResultId,
        itemId: a.itemId,
        indicator: a.indicator,
      };
      // shortcut: sequential calls, a few dozen items times a few Judges fits the attempt timeout; add bounded concurrency if the owner's timeout key proves too tight.
      const result = await decide({
        built,
        prompt: a.prompt,
        input: a.userInput,
        criterion,
        context,
        sink: deps.sink,
        clock: deps.clock,
        ...(config === undefined ? {} : { config }),
      });
      const answer =
        result.answer instanceof Uncertain ? UNCERTAIN_VALUE : result.answer;
      if (
        typeof answer !== "string" ||
        (answer !== UNCERTAIN_VALUE && !a.options.includes(answer))
      ) {
        throw new PanelAnswerError(a.judge.id, a.itemId, a.key);
      }
      const base = {
        judgeId: a.judge.id,
        vendor: built.vendor,
        modelId: built.modelId,
        itemId: a.itemId,
        version: a.version,
        answer,
        round,
      };
      const payload =
        a.targetId === null
          ? ({ criterion: "relevance", ...base } as const)
          : ({ criterion: "distinctiveness", ...base, targetId: a.targetId } as const);
      await deps.pool.appendRating(runId, stageResultId, a.judgeIndex + 1, payload);
      ratings[subject] = payload;
    };

    for (const item of toRate) {
      const { itemId, version, dimensionId, indicatorId, text } = item.current;
      const dimension = report.framework.dimensions.find((d) => d.id === dimensionId);
      const indicator = dimension?.indicators.find((i) => i.id === indicatorId);
      if (dimension === undefined || indicator === undefined) {
        throw new Error(
          `Item ${itemId} names dimension ${dimensionId} and indicator ${indicatorId}, which the Literature_Report does not contain.`,
        );
      }
      const relevanceInput = buildRelevanceInput(
        { text },
        { id: indicator.id, definition: indicator.description.text },
        { id: dimension.id, definition: dimension.definition.text },
      );
      const targets =
        mode === "record" ? comparisonTargets(report, dimensionId) : [];
      for (const [judgeIndex, judge] of judges.entries()) {
        await rate({
          judgeIndex,
          judge,
          itemId,
          version,
          indicator: indicatorId,
          key: "relevance",
          question: relevanceQuestion,
          options: relevanceOptions,
          prompt: relevancePrompt,
          userInput: relevanceInput,
          targetId: null,
        });
        if (
          distinctivenessOptions !== null &&
          distinctivenessPrompt !== null &&
          distinctivenessQuestion !== null
        ) {
          for (const target of targets) {
            await rate({
              judgeIndex,
              judge,
              itemId,
              version,
              indicator: indicatorId,
              key: `distinctiveness:${target.id}`,
              question: distinctivenessQuestion,
              options: distinctivenessOptions,
              prompt: distinctivenessPrompt,
              userInput: buildDistinctivenessInput({ text }, target),
              targetId: target.id,
            });
          }
        }
      }
    }

    // 5. Verdicts, from the stored relevance answers.
    for (const item of toRate) {
      const { itemId, version } = item.current;
      const answers = judges.map((judge, index) => {
        const stored = ratings[ratingSubject(index + 1, itemId, version, "relevance")];
        const answer = stored?.answer;
        if (typeof answer !== "string") {
          throw new Error(
            `Relevance rating of judge ${judge.id} for ${itemId}@v${version} is missing from the pool.`,
          );
        }
        return answer;
      });
      const t = tally(answers, relevantOptions, uncertainRule);
      const i = computeICvi(t);
      const pc = t.n >= 1 ? chanceAgreement(t.n, t.a) : null;
      const kappaStar = i !== null && pc !== null ? modifiedKappa(i, pc) : null;
      const { verdict, failed } = panelVerdict(
        { iCvi: i, kappaStar, n: t.n, pc },
        thresholds,
      );
      const payload: VerdictPayload = {
        criterion: "verdict",
        itemId,
        version,
        round,
        a: t.a,
        n: t.n,
        uncertain: t.uncertain,
        uncertainRule,
        iCvi: i,
        pc,
        kappaStar,
        thresholds,
        verdict,
        failed,
      };
      await deps.pool.appendVerdict(runId, stageResultId, payload);
      ratings[verdictSubject(itemId, version)] = payload;
    }

    // 6. Failing items.
    const failing = activeOf(loaded.record).flatMap((item) => {
      const v = verdictOf(item.itemId, item.current.version);
      return v !== undefined && v.verdict === "fail" ? [v] : [];
    });
    const droppedIds: string[] = [];
    if (failing.length > 0 && !bound) {
      for (const v of failing) {
        await deps.pool.appendRevisionRequest(runId, stageResultId, {
          itemId: v.itemId,
          version: v.version,
          round,
          failed: [...v.failed],
        });
      }
      return { kind: "loop_back", reason: "panel_revision" };
    }
    for (const v of failing) {
      const reason = v.failed[0];
      if (reason === undefined) {
        throw new Error(`Verdict of ${v.itemId}@v${v.version} fails without a failed criterion.`);
      }
      const thresholdValue =
        reason === "i_cvi_below_threshold"
          ? v.thresholds.iCvi
          : reason === "kappa_star_below_threshold"
            ? v.thresholds.kappaStar
            : null;
      // The row first: a crash between the two writes leaves the item active and
      // failing, so the retry finds it again and the store makes both writes once.
      await deps.dropped.writeOnce({
        runId,
        itemRef: `${v.itemId}@v${v.version}`,
        stage: "content_panel",
        reason,
        metricValues: {
          i_cvi: v.iCvi,
          kappa_star: v.kappaStar,
          n: v.n,
          a: v.a,
          uncertain: v.uncertain,
          round,
        },
        thresholdValue,
        configHash,
      });
      await deps.pool.appendDropped(runId, stageResultId, {
        itemId: v.itemId,
        status: "dropped",
        stage: "content_panel",
        reason,
        round,
      });
      droppedIds.push(v.itemId);
    }

    // 7. Coverage_Gate and its IO.
    const draftRow = (d: DroppedRowDraft): DroppedItemRow => ({
      runId,
      itemRef: d.itemRef,
      stage: d.stage,
      reason: d.reason,
      metricValues: d.metricValues === null ? null : { ...d.metricValues },
      thresholdValue: d.thresholdValue,
      configHash,
    });
    const writeDropped = async (drafts: readonly DroppedRowDraft[]): Promise<void> => {
      for (const d of drafts) {
        await deps.dropped.writeOnce(draftRow(d));
        const id = d.itemRef.split("@v")[0];
        if (id !== undefined) droppedIds.push(id);
      }
    };
    const dimensions = report.framework.dimensions.map((d) => ({
      id: d.id,
      name: d.name,
    }));
    const askOutcome = (
      plan: Extract<CoveragePlan, { kind: "ask" }>,
    ): PanelOutcome => {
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

    let record = (await deps.pool.load(runId)).record;

    if (ctx.answer !== undefined) {
      const row = await deps.interrupts.latestAnswered(runId);
      const answer =
        typeof ctx.answer === "string" ? ctx.answer : row?.answer ?? null;
      if (row === null || row.purpose === null || answer === null) {
        throw new Error(
          `Run ${runId} resumed with an answer but has no answered content_panel question with a purpose.`,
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
          stage: "content_panel",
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
        record = (await deps.pool.load(runId)).record;
      }
    }

    const plan = deps.planCoverage({
      record,
      creatorRole: ctx.creatorRole,
      minimum,
      boundReached: bound,
      round,
      stage: "content_panel",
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
          // The gate never plans this; the orchestrator would throw InvalidLoopBack.
          throw new Error(
            "Coverage_Gate planned loop_back while a Loop_Bound is reached.",
          );
        }
        return { kind: "loop_back", reason: "too_few_items" };
      }
    }

    // 8. Output from the stored pool.
    const finalPool = await deps.pool.load(runId);
    const finalRatings = finalPool.ratings;
    const finalVerdict = (itemId: string, version: number): VerdictPayload | undefined => {
      const raw = finalRatings[verdictSubject(itemId, version)];
      if (raw === undefined) return undefined;
      const parsed = panelRatingPayloadSchema.parse(raw);
      return parsed.criterion === "verdict" ? parsed : undefined;
    };
    const rows = finalPool.record.itemIds.flatMap((id) => {
      const item = finalPool.record.items[id];
      if (item === undefined) return [];
      const v = finalVerdict(id, item.current.version);
      if (v === undefined) return [];
      return [
        {
          itemId: id,
          version: v.version,
          a: v.a,
          n: v.n,
          uncertain: v.uncertain,
          iCvi: v.iCvi,
          kappaStar: v.kappaStar,
          c: null,
          d: null,
          verdict: v.verdict,
          failed: [...v.failed],
          dropped: item.status === "dropped",
          active: item.status === "active",
        },
      ];
    });
    const s = sCviAve(rows.filter((r) => r.active).map((r) => r.iCvi));
    const revisionRounds = new Set<number>();
    for (const e of finalPool.record.entries) {
      if (e.kind === "revision_request") revisionRounds.add(e.payload.round);
    }
    const output = contentPanelOutputSchema.parse({
      report,
      responseFormat: input.responseFormat,
      round,
      activeItemIds: activeOf(finalPool.record).map((i) => i.itemId),
      droppedItemIds: [...new Set(droppedIds)],
      panel: judges.map((j) => ({
        judgeId: j.id,
        vendor: j.vendor,
        modelId: j.model,
      })),
      uncertainRule,
      attainableICviValues: attainableICviValues(judges.length),
      revisionRoundsUsed: revisionRounds.size,
      sCviAve: s,
      // Owner decision, Polit & Beck (2006), Research in Nursing & Health 29: recommends an S-CVI/Ave of .90 or higher, so `>=`.
      sCviMeetsThreshold: s === null ? null : s >= sCviThreshold,
      items: rows.map(({ active: _active, ...row }) => row),
      copyKeys: {
        label: "labels.llm_content_screening",
        statement: "statements.llm_judges",
      },
    });
    return { kind: "completed", output };
  }

  return { run };
}
