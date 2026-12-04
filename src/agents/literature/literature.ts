/**
 * Literature core (literature-agent design "Attempt rules" steps 1 to 10,
 * "Literature core"; decisions LD12 to LD15).
 *
 * One `runAttempt` is one Stage_Attempt. All attempt state lives in local
 * variables; the module holds none. The core imports nothing from
 * `src/pipeline/`: the stage adapter (task 15.4) maps `AttemptResult` and the
 * `LiteratureBoundFailure` error to Stage_Outcomes.
 *
 * No psychometric config value has a fallback: every key is read through the
 * Config_Loader, which throws `ConfigError` naming a null key.
 */
import { Uncertain } from "@strands-agents/sdk";

import type { LoadOptions, PromptStage } from "@/lib/config";
import { get, getByPath } from "@/lib/config/get";

import { decide, type CallContext, type Clock } from "../decision/decide";
import type { InterviewBrief } from "../interviewer/brief-schema";
import type { BuiltModel } from "../models/targets";
import type { PromptTemplate } from "../prompt-registry/registry";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import { FatalLatch } from "../structured/tool-loop-call";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import type { TraceSink } from "../trace/sink";
import type { CatalogWriter } from "./catalog-writer";
import {
  briefFollowingDecision,
  briefMarkOf,
  departingChoiceIds,
} from "./brief-settled";
import { renderDataBlock } from "./data-block";
import type { DecisionWriter } from "./decision-writer";
import {
  needsFrameworkRevision,
  runFrameworkRevision,
} from "./framework-revision";
import { buildExistingScaleGate, readGateCopy, type GateMatch } from "./gate";
import {
  deriveQuestionState,
  validateLiteratureInterrupts,
  type LiteratureInterruptRow,
  type QuestionState,
} from "./interrupts";
import type { LiteratureInterruptSource } from "./interrupt-source";
import {
  LITERATURE_PROMPT_STAGES,
  loadAllLiteraturePrompts,
  renderPlainPrompt,
  renderTheoryQuestionPrompt,
  type LiteraturePromptDeps,
} from "./prompts";
import { formatLiteraturePurpose, parseLiteraturePurpose } from "./purpose";
import { buildReport, type TheoryResolution } from "./report";
import type {
  KeyCheckEntry,
  ResearchStore,
  ScaleMatchEntry,
} from "./research-store";
import {
  createMutableRecord,
  researchToolDescriptions,
  runResearchLoop,
  withLiveRecord,
} from "./research-loop";
import {
  committeeDecisionSchema,
  literatureReportSchema,
  optionIndexOfLabel,
  optionLabel,
  orderedTheoryOptions,
  theoryQuestionSchema,
  type DraftReport,
  type LiteratureReport,
  type ResearchRecord,
  type Work,
} from "./schemas";
import { planTheory, type KeyCheckAnswer } from "./theory";
import {
  createSeqAllocator,
  createToolRecorder,
  type LiteratureToolSet,
  type ToolDescriptions,
  type ToolRecorder,
} from "./tools/tool-set";
import { canonicalWorkKeys, remapCitations } from "./works-merge";
import {
  doiStatusOf,
  formatCitationText,
  plannedDoiLookups,
  type ExistingScaleEntry,
} from "./verification";

// Re-exported so callers import the whole core surface from one module.
export type { LiteratureInterruptRow } from "./interrupts";
export type { LiteratureInterruptSource } from "./interrupt-source";

export interface LiteratureDeps {
  /** Real: `buildStageModel("literature", config)`. Called once per attempt. */
  buildModel(config?: LoadOptions): BuiltModel;
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  buildTools(
    recorder: ToolRecorder,
    latch: FatalLatch,
    descriptions: ToolDescriptions,
  ): LiteratureToolSet;
  readonly sink: TraceSink;
  readonly interrupts: LiteratureInterruptSource;
  readonly research: ResearchStore;
  readonly catalog: CatalogWriter;
  readonly decisions: DecisionWriter;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

export interface AttemptInput {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  readonly brief: InterviewBrief;
  readonly answer?: unknown;
  readonly stageResultId: string | null;
}

/** `end_early` basis (Requirement 8.10). */
export interface ExistingScaleBasis {
  readonly matching_scales: readonly {
    readonly work_key: string;
    readonly doi: string | null;
    readonly catalog_scale_id: string | null;
  }[];
}

export type AttemptResult =
  | {
      kind: "ask";
      question: string;
      options: readonly string[];
      purpose: string;
    }
  | { kind: "end_early"; basis: ExistingScaleBasis }
  | { kind: "completed"; report: LiteratureReport };

/** Config key naming the bound the Research_Loop reached. A key name, not a value. */
export const LITERATURE_BOUND_KEY = "literature.max_iterations";

/**
 * Literature_Bound_Failure (Requirement 3.6): the Research_Loop reached
 * `literature.max_iterations` without a report that passed validation. The
 * core does not import `src/pipeline/`; the stage adapter maps this error to
 * a NonRetryableStageFailure with the same code, copy key and details.
 */
export class LiteratureBoundFailure extends Error {
  override readonly name = "LiteratureBoundFailure";
  readonly code = "literature_incomplete" as const;
  readonly copyKey = "pipeline_run.failed_literature_incomplete" as const;
  readonly details = Object.freeze({
    literature_bound_key: LITERATURE_BOUND_KEY,
  });
  constructor() {
    super(
      `The literature research reached the bound ${LITERATURE_BOUND_KEY} without a report that passed validation. The research is not complete.`,
    );
  }
}

const LITERATURE_TOOLS_KEYS = [
  "literature_tools.openalex.timeout_seconds",
  "literature_tools.openalex.min_interval_seconds",
  "literature_tools.crossref.timeout_seconds",
  "literature_tools.crossref.min_interval_seconds",
  "literature_tools.semantic_scholar.timeout_seconds",
  "literature_tools.semantic_scholar.min_interval_seconds",
  "literature_tools.max_results_per_search",
] as const;

function readOwnerText(key: string, config: LoadOptions | undefined): string {
  const value = getByPath("procedure", key, config);
  if (typeof value === "string" && value !== "") return value;
  throw new TypeError(`Config key ${key} must be a non-empty string.`);
}

function readPositiveInt(key: string, config: LoadOptions | undefined): number {
  const value = getByPath("procedure", key, config);
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) {
    return value;
  }
  throw new TypeError(`Config key ${key} must be a positive integer.`);
}

function toAnswer(
  answer: string | boolean | Uncertain,
  subject: string,
): KeyCheckAnswer {
  if (answer instanceof Uncertain) return "uncertain";
  if (answer === true) return "true";
  if (answer === false) return "false";
  throw new Error(`Decision for ${subject} returned a non-boolean answer.`);
}

function workView(work: Work | undefined) {
  if (work === undefined) return null;
  return {
    work_key: work.workKey,
    title: work.title,
    authors: work.authors,
    year: work.year,
    doi: work.doi,
    container_title: work.containerTitle,
  };
}

export function createLiteratureCore(deps: LiteratureDeps): {
  runAttempt(input: AttemptInput): Promise<AttemptResult>;
} {
  const config = deps.config;

  async function runAttempt(input: AttemptInput): Promise<AttemptResult> {
    const { runId, brief } = input;

    // 1. Config, prompts and copy: every key, before any model call (LD14).
    const bound = readPositiveInt("literature.max_iterations", config);
    const citationMinimum = readPositiveInt(
      "literature.min_citations_per_decision",
      config,
    );
    const theoryBound = readPositiveInt(
      "literature.max_theory_questions",
      config,
    );
    const measuresQuestion = readOwnerText(
      "literature.criteria.measures_construct",
      config,
    );
    const keyDecisionQuestion = readOwnerText(
      "literature.criteria.business_key_decision",
      config,
    );
    get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);
    for (const key of LITERATURE_TOOLS_KEYS) {
      getByPath("runtime", key, config);
    }
    const gateCopy = readGateCopy(config);
    const promptDeps: LiteraturePromptDeps = {
      loadPrompt: (stage, options) => deps.loadPrompt(stage, options?.config),
      ...(config === undefined ? {} : { options: { config } }),
    };
    loadAllLiteraturePrompts(promptDeps);
    // The model is built once per attempt; it reads `stages.literature.*`.
    const built = deps.buildModel(config);

    const context: CallContext = {
      runId,
      stageResultId: input.stageResultId,
      itemId: null,
      indicator: null,
    };

    // 2. Interrupts of this run only.
    const rows = await deps.interrupts.listLiteratureRows(runId);
    validateLiteratureInterrupts(rows, input.answer);

    // 3. Research_Record.
    let record: ResearchRecord = await deps.research.load(runId);
    const seq = createSeqAllocator(record);
    const latch = new FatalLatch();
    const live = createMutableRecord(record);
    const recorder = withLiveRecord(
      createToolRecorder({
        store: deps.research,
        runId,
        stageResultId: input.stageResultId,
        initial: record,
        seq,
      }),
      live,
    );
    let toolSet: LiteratureToolSet | null = null;
    const getTools = (): LiteratureToolSet => {
      toolSet ??= deps.buildTools(
        recorder,
        latch,
        researchToolDescriptions({
          loadPrompt: deps.loadPrompt,
          ...(config === undefined ? {} : { config }),
        }),
      );
      return toolSet;
    };

    let state: QuestionState;
    if (record.draft !== null) {
      state = deriveQuestionState(rows, record.draft);
    } else if (rows.length === 0) {
      state = {
        gate: "none",
        theoryAnswers: new Map(),
        theoryQuestionCount: 0,
      };
    } else {
      throw new Error(
        `Interrupt_Row ${rows[0].id} exists but the Research_Record of run ${runId} holds no draft.`,
      );
    }

    const reload = async (): Promise<ResearchRecord> => {
      record = await deps.research.load(runId);
      return record;
    };

    /** Catalog_Writer for verified entries only; idempotent (Requirement 9.2). */
    const writeCatalog = async (
      draft: DraftReport,
    ): Promise<Map<string, string>> => {
      const ids = new Map<string, string>();
      for (const entry of draft.existing_scales) {
        const status = doiStatusOf(entry, record);
        if (status.status !== "verified" || status.doi === null) continue;
        const work = record.works.get(entry.work_key);
        const call =
          status.crossrefWork === null
            ? undefined
            : record.toolCalls.get(status.crossrefWork.toolCallId);
        if (work === undefined || call === undefined) {
          throw new Error(
            `Verified entry ${entry.id} has no Work or Crossref call in the Research_Record.`,
          );
        }
        ids.set(
          entry.id,
          await deps.catalog.upsertExternalScale({
            runId,
            name: entry.name,
            constructName: entry.construct_measured,
            citation: formatCitationText(work),
            normalizedDoi: status.doi,
            verifiedAt: call.startedAt,
          }),
        );
      }
      return ids;
    };

    const matchesOf = (
      draft: DraftReport,
      catalogIds: ReadonlyMap<string, string>,
    ): {
      gateMatches: GateMatch[];
      basis: ExistingScaleBasis;
    } => {
      const gateMatches: GateMatch[] = [];
      const basis: ExistingScaleBasis["matching_scales"][number][] = [];
      for (const entry of draft.existing_scales) {
        if (record.scaleMatches.get(entry.id) !== "true") continue;
        const status = doiStatusOf(entry, record);
        gateMatches.push({
          entry,
          doi: status.doi,
          doiStatus: status.status,
        });
        basis.push({
          work_key: entry.work_key,
          doi: status.doi,
          catalog_scale_id:
            status.status === "verified"
              ? (catalogIds.get(entry.id) ?? null)
              : null,
        });
      }
      return { gateMatches, basis: { matching_scales: basis } };
    };

    // 4. Gate shortcut: no model call, no lookup.
    if (state.gate === "use_existing" && record.draft !== null) {
      const catalogIds = await writeCatalog(record.draft);
      return {
        kind: "end_early",
        basis: matchesOf(record.draft, catalogIds).basis,
      };
    }

    // 5. Research_Loop, only without a stored draft.
    if (record.draft === null) {
      const result = await runResearchLoop({
        deps: {
          buildModel: deps.buildModel,
          loadPrompt: deps.loadPrompt,
          sink: deps.sink,
          clock: deps.clock,
          ...(config === undefined ? {} : { config }),
        },
        brief,
        record: live,
        tools: getTools(),
        latch,
        bound,
        citationMinimum,
        context,
        built,
      });
      if (result.kind === "bound_failure") throw new LiteratureBoundFailure();
      await deps.research.saveDraft(
        runId,
        input.stageResultId,
        result.draft,
        seq.next(),
      );
      await reload();
    }
    if (record.draft === null) {
      throw new Error(`Research_Record of run ${runId} holds no draft.`);
    }
    // One Work_Key per publication (Requirement 18): a stored draft that still
    // names two keys for one DOI is merged before citations are used.
    const canonical = canonicalWorkKeys(record.works.values());
    const draft = remapCitations(record.draft, canonical);

    // 6. DOI verification and catalog.
    const planned = plannedDoiLookups(draft, record);
    for (const doi of planned) {
      await getTools().lookupDoi(doi);
    }
    if (planned.length > 0) await reload();
    const catalogIds = await writeCatalog(draft);

    // 7. Scale_Match_Decisions, concurrent, cached.
    const pending = draft.existing_scales.filter(
      (e) => !record.scaleMatches.has(e.id),
    );
    if (pending.length > 0) {
      const scalePrompt = renderPlainPrompt(
        LITERATURE_PROMPT_STAGES.scaleMatch,
        promptDeps,
      );
      const briefBlock = renderDataBlock("interview_brief", brief);
      const settled = await Promise.allSettled(
        pending.map((entry: ExistingScaleEntry) => {
          const status = doiStatusOf(entry, record);
          const scaleBlock = renderDataBlock("scale_entry", {
            id: entry.id,
            name: entry.name,
            construct_measured: entry.construct_measured,
            note: entry.note ?? null,
            work: workView(record.works.get(entry.work_key)),
            doi: status.doi,
            doi_status: status.status,
          });
          return decide({
            built,
            prompt: scalePrompt,
            input: `${scaleBlock}\n\n${briefBlock}`,
            criterion: {
              key: entry.id,
              question: measuresQuestion,
              choices: "boolean",
              allowUncertain: true,
            },
            context,
            sink: deps.sink,
            clock: deps.clock,
            ...(config === undefined ? {} : { config }),
          });
        }),
      );
      let firstError: { reason: unknown } | null = null;
      for (const [i, outcome] of settled.entries()) {
        if (outcome.status === "rejected") {
          firstError ??= { reason: outcome.reason };
          continue;
        }
        const entry: ScaleMatchEntry = {
          kind: "scale_match",
          seq: seq.next(),
          entryId: pending[i].id,
          answer: toAnswer(outcome.value.answer, pending[i].id),
        };
        await deps.research.saveScaleMatch(
          runId,
          input.stageResultId,
          entry,
          entry.seq,
        );
      }
      if (firstError !== null) throw firstError.reason;
      await reload();
    }

    // 8. Gate.
    const { gateMatches } = matchesOf(draft, catalogIds);
    let gateRow: LiteratureInterruptRow | undefined;
    for (const row of rows) {
      if (
        parseLiteraturePurpose(row.purpose, row.id).kind ===
        "existing_scale_gate"
      ) {
        gateRow = row;
      }
    }
    if (gateMatches.length > 0 && state.gate === "none") {
      const gate = buildExistingScaleGate(gateMatches, record.works, gateCopy);
      return {
        kind: "ask",
        question: gate.text,
        options: [...gate.options],
        purpose: gate.purpose,
      };
    }
    if (state.gate === "use_existing") {
      return { kind: "end_early", basis: matchesOf(draft, catalogIds).basis };
    }
    const gateReport: LiteratureReport["existingScaleGate"] =
      state.gate === "build_new" && gateRow !== undefined
        ? { asked: true, choice: "build_new", interruptId: gateRow.id }
        : { asked: false, choice: null, interruptId: null };

    // 9. Theory.
    const choiceIds = draft.theory_choices.map((c) => c.id);
    const choiceById = new Map(draft.theory_choices.map((c) => [c.id, c]));
    const departing = departingChoiceIds(draft.theory_choices, canonical);
    const rowIdByChoice = new Map<string, string>();
    for (const row of rows) {
      const purpose = parseLiteraturePurpose(row.purpose, row.id);
      if (purpose.kind === "theory_choice") {
        rowIdByChoice.set(purpose.choiceId, row.id);
      }
    }
    const committeeIds = new Map<
      string,
      { id: string; index: number; briefRationale?: string }
    >();
    for (const found of await deps.decisions.findCommitteeDecisions(runId)) {
      if (
        choiceById.has(found.theoryChoiceId) &&
        !committeeIds.has(found.theoryChoiceId)
      ) {
        committeeIds.set(found.theoryChoiceId, {
          id: found.id,
          index: found.alternativeIndex,
          ...(found.briefRationale === undefined
            ? {}
            : { briefRationale: found.briefRationale }),
        });
      }
    }
    const keyChecks = new Map<string, KeyCheckAnswer>(record.keyChecks);
    const choiceBlock = (id: string): string => {
      const choice = choiceById.get(id);
      if (choice === undefined) throw new Error(`Unknown Theory_Choice ${id}.`);
      return renderDataBlock("theory_choice", {
        id: choice.id,
        point: choice.point,
        // The part of the brief this choice touches, and whether the works
        // favour another alternative than the one the brief follows.
        brief_field: choice.brief_field ?? null,
        evidence_points_away: departing.has(id),
        alternatives: choice.alternatives.map((alt, index) => ({
          index,
          text: alt.text,
          model_knowledge: alt.model_knowledge,
          follows_brief: alt.follows_brief === true,
          works: alt.citations.map((key) => workView(record.works.get(key))),
        })),
      });
    };
    /**
     * The Theory_Question input: the same view as `choiceBlock`, with each
     * alternative named by the label the model must key its option text by.
     */
    const questionBlock = (id: string): string => {
      const choice = choiceById.get(id);
      if (choice === undefined) throw new Error(`Unknown Theory_Choice ${id}.`);
      return renderDataBlock("theory_choice", {
        id: choice.id,
        point: choice.point,
        brief_field: choice.brief_field ?? null,
        evidence_points_away: departing.has(id),
        alternatives: choice.alternatives.map((alt, index) => ({
          label: optionLabel(index),
          text: alt.text,
          model_knowledge: alt.model_knowledge,
          follows_brief: alt.follows_brief === true,
          works: alt.citations.map((key) => workView(record.works.get(key))),
        })),
      });
    };
    /** The committee sees options by label, never by index (Requirement 20). */
    const committeeBlock = (id: string): string => {
      const choice = choiceById.get(id);
      if (choice === undefined) throw new Error(`Unknown Theory_Choice ${id}.`);
      return renderDataBlock("theory_choice", {
        id: choice.id,
        point: choice.point,
        options: choice.alternatives.map((alt, index) => ({
          label: optionLabel(index),
          text: alt.text,
          model_knowledge: alt.model_knowledge,
          works: alt.citations.map((key) => workView(record.works.get(key))),
        })),
      });
    };
    /** The Creator's theory answers of this run so far. */
    const creatorAnswersBlock = (): string =>
      renderDataBlock(
        "creator_answers",
        choiceIds.flatMap((id) => {
          const index = state.theoryAnswers.get(id);
          const choice = choiceById.get(id);
          if (index === undefined || choice === undefined) return [];
          return [
            {
              choice_id: id,
              point: choice.point,
              brief_field: choice.brief_field ?? null,
              chosen_label: optionLabel(index),
              chosen_text: choice.alternatives[index]?.text ?? null,
            },
          ];
        }),
      );
    const briefBlock = renderDataBlock("interview_brief", brief);

    for (;;) {
      const step = planTheory({
        role: input.creatorRole,
        choiceIds,
        answered: new Set(state.theoryAnswers.keys()),
        committee: new Set(committeeIds.keys()),
        keyChecks,
        asked: state.theoryQuestionCount,
        bound: theoryBound,
        priority: departing,
      });
      if (step.kind === "done") break;

      if (step.kind === "check") {
        const prompt = renderPlainPrompt(
          LITERATURE_PROMPT_STAGES.keyDecision,
          promptDeps,
        );
        const settled = await Promise.allSettled(
          step.ids.map((id) =>
            decide({
              built,
              prompt,
              input: `${choiceBlock(id)}\n\n${briefBlock}`,
              criterion: {
                key: id,
                question: keyDecisionQuestion,
                choices: "boolean",
                allowUncertain: true,
              },
              context,
              sink: deps.sink,
              clock: deps.clock,
              ...(config === undefined ? {} : { config }),
            }),
          ),
        );
        let firstError: { reason: unknown } | null = null;
        for (const [i, outcome] of settled.entries()) {
          if (outcome.status === "rejected") {
            firstError ??= { reason: outcome.reason };
            continue;
          }
          const answer = toAnswer(outcome.value.answer, step.ids[i]);
          const entry: KeyCheckEntry = {
            kind: "key_decision_check",
            seq: seq.next(),
            theoryChoiceId: step.ids[i],
            answer,
          };
          await deps.research.saveKeyDecisionCheck(
            runId,
            input.stageResultId,
            entry,
            entry.seq,
          );
          keyChecks.set(step.ids[i], answer);
        }
        if (firstError !== null) throw firstError.reason;
        continue;
      }

      if (step.kind === "ask") {
        const choice = choiceById.get(step.id);
        if (choice === undefined) {
          throw new Error(`Unknown Theory_Choice ${step.id}.`);
        }
        const prompt = renderTheoryQuestionPrompt(
          input.creatorRole,
          promptDeps,
        );
        const result = await runTracedStructuredCall({
          built,
          prompt,
          input: `${questionBlock(step.id)}\n\n${briefBlock}`,
          schema: theoryQuestionSchema(choice.alternatives.length),
          callKind: "theory_question",
          context,
          sink: deps.sink,
          ...(config === undefined ? {} : { config }),
        });
        return {
          kind: "ask",
          question: result.value.question,
          // Stored in alternative order, so the answer's position in the
          // stored options is the alternative index (deriveQuestionState).
          options: orderedTheoryOptions(
            result.value.options,
            choice.alternatives.length,
          ),
          purpose: formatLiteraturePurpose({
            kind: "theory_choice",
            choiceId: step.id,
          }),
        };
      }

      // resolve: one Committee_Decision per unresolved id.
      const prompt = renderPlainPrompt(
        LITERATURE_PROMPT_STAGES.committeeDecision,
        promptDeps,
      );
      for (const id of step.ids) {
        const choice = choiceById.get(id);
        if (choice === undefined)
          throw new Error(`Unknown Theory_Choice ${id}.`);
        // A brief-settled choice that was not asked follows the brief. Code
        // decides it; the model never sees it (Requirement 19).
        if (briefMarkOf(choice) !== null) {
          const decided = briefFollowingDecision(choice, canonical);
          const decisionId = await deps.decisions.write({
            runId,
            theoryChoiceId: id,
            alternativeIndex: decided.alternativeIndex,
            decision: choice.alternatives[decided.alternativeIndex].text,
            rationale: decided.rationale,
            details: {
              theory_choice_id: id,
              alternative_index: decided.alternativeIndex,
              decided_by: "code",
              rule: "follows_brief",
              brief_field: decided.field,
              stage_result_id: input.stageResultId,
            },
          });
          committeeIds.set(id, {
            id: decisionId,
            index: decided.alternativeIndex,
            briefRationale: decided.rationale,
          });
          continue;
        }
        const result = await runTracedStructuredCall({
          built,
          prompt,
          input: `${committeeBlock(id)}\n\n${briefBlock}\n\n${creatorAnswersBlock()}`,
          schema: committeeDecisionSchema(choice.alternatives.length),
          callKind: "committee_decision",
          context,
          sink: deps.sink,
          ...(config === undefined ? {} : { config }),
        });
        const index = optionIndexOfLabel(
          result.value.option,
          choice.alternatives.length,
        );
        if (index < 0) {
          throw new Error(
            `Committee decision for ${id} named option ${result.value.option}, which is not one of its options.`,
          );
        }
        const decisionId = await deps.decisions.write({
          runId,
          theoryChoiceId: id,
          alternativeIndex: index,
          decision: choice.alternatives[index].text,
          rationale: result.value.rationale,
          details: {
            theory_choice_id: id,
            alternative_index: index,
            model_id: built.modelId,
            vendor: built.vendor,
            temperature: built.settings.temperature,
            generation_settings: {
              maxTokens: built.settings.maxTokens,
              timeoutSeconds: built.settings.timeoutSeconds,
            },
            prompt_stage: prompt.stage,
            prompt_version: prompt.version,
            stage_result_id: input.stageResultId,
          },
        });
        committeeIds.set(id, { id: decisionId, index });
      }
    }

    // 10. Report.
    const resolutions = new Map<string, TheoryResolution>();
    for (const id of choiceIds) {
      const answered = state.theoryAnswers.get(id);
      const rowId = rowIdByChoice.get(id);
      const committee = committeeIds.get(id);
      if (answered !== undefined && rowId !== undefined) {
        resolutions.set(id, {
          by: "creator",
          alternativeIndex: answered,
          interruptId: rowId,
        });
      } else if (committee !== undefined) {
        resolutions.set(id, {
          by: "committee",
          alternativeIndex: committee.index,
          decisionId: committee.id,
          ...(committee.briefRationale === undefined
            ? {}
            : { followedBrief: true as const, rationale: committee.briefRationale }),
        });
      }
    }
    // 9b. Framework_Revision (Requirement 22): only when a resolution left the
    // brief or settled a choice with no brief field. A stored revision is
    // reused, so a retry makes no second call. A failed revision ends the
    // attempt; the unrevised framework is never written in its place.
    let reportDraft: DraftReport = draft;
    let revised = false;
    if (needsFrameworkRevision(draft.theory_choices, resolutions)) {
      if (record.frameworkRevision === null) {
        const revision = await runFrameworkRevision({
          built,
          prompt: renderPlainPrompt(
            LITERATURE_PROMPT_STAGES.frameworkRevision,
            promptDeps,
          ),
          brief,
          draft,
          choices: draft.theory_choices,
          resolutions,
          record,
          canonical,
          citationMinimum,
          context,
          sink: deps.sink,
          ...(config === undefined ? {} : { config }),
        });
        await deps.research.saveFrameworkRevision(
          runId,
          input.stageResultId,
          revision,
          seq.next(),
        );
        await reload();
      }
      const stored = record.frameworkRevision;
      if (stored === null) {
        throw new Error(
          `Research_Record of run ${runId} holds no framework revision after it was saved.`,
        );
      }
      reportDraft = {
        ...draft,
        framework: stored.framework,
        orbiting_constructs: stored.orbiting_constructs,
      };
      revised = true;
    }

    const report = buildReport({
      brief,
      record,
      draft: reportDraft,
      revisedFramework: revised,
      gate: gateReport,
      catalogScaleIds: catalogIds,
      resolutions,
    });
    return { kind: "completed", report: literatureReportSchema.parse(report) };
  }

  return { runAttempt };
}
