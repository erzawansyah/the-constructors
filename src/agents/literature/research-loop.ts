/**
 * Research_Loop (literature-agent design "Research_Loop", "Attempt rules"
 * step 5; Requirements 3.1, 3.5, 3.6, 3.9 to 3.12, 4.5, 12.1, 12.2, 13.1;
 * decisions LD8, LD9, LD15).
 *
 * One bounded tool loop through `runToolLoopStructuredCall`. The caller (the
 * Literature core) reads `literature.max_iterations` and
 * `literature.min_citations_per_decision` through the Config_Loader and passes
 * them in; this file holds no bound, threshold or default. The system prompt
 * comes from the `literature` template; the Interview_Brief goes in the user
 * turn as a data block. A turn limit without output returns `bound_failure`;
 * the caller raises the Literature_Bound_Failure.
 */
import type { FunctionTool } from "@strands-agents/sdk";

import type { LoadOptions } from "@/lib/config";

import type { CallContext, Clock } from "../decision/decide";
import type { InterviewBrief } from "../interviewer/brief-schema";
import type { BuiltModel } from "../models/targets";
import type { PromptTemplate } from "../prompt-registry/registry";
import {
  FatalLatch,
  runToolLoopStructuredCall,
  type LoopRequestRecord,
} from "../structured/tool-loop-call";
import type { TraceRecord, Usage3 } from "../trace/record";
import type { TraceSink } from "../trace/sink";
import { renderDataBlock } from "./data-block";
import { canonicalWorkKeys, remapCitations } from "./works-merge";
import { checkGrounding, reportIssues } from "./grounding";
import {
  LITERATURE_PROMPT_STAGES,
  renderPlainPrompt,
  renderToolDescriptions,
  type LiteraturePromptDeps,
} from "./prompts";
import {
  draftModelOutputSchema,
  type DraftModelOutput,
  type DraftReport,
  type ResearchRecord,
  type ToolCallRecord,
  type Work,
} from "./schemas";
import type {
  LiteratureToolSet,
  RecordedCall,
  ToolDescriptions,
  ToolRecorder,
} from "./tools/tool-set";

/** `criterionKey` of every Research_Loop request Trace_Record. */
export const RESEARCH_TURN_CRITERION_KEY = "literature_research_turn";

/** The Research_Record as the grounding refinement reads it: grows while the loop runs. */
export interface MutableResearchRecord {
  readonly works: Map<string, Work>;
  readonly toolCalls: Map<string, ToolCallRecord>;
}

/** A live record that starts with the works and calls of the loaded record. */
export function createMutableRecord(
  initial: ResearchRecord,
): MutableResearchRecord {
  return {
    works: new Map(initial.works),
    toolCalls: new Map(initial.toolCalls),
  };
}

/**
 * Wraps a recorder so each recorded call also enters the live record, after
 * the store write succeeded. The model sees a Work_Key or id only in the
 * result of the call, which is returned after this, so the refinement never
 * lags behind what the model can cite.
 */
export function withLiveRecord(
  recorder: ToolRecorder,
  live: MutableResearchRecord,
): ToolRecorder {
  const recordWithWorks = async (
    call: Parameters<ToolRecorder["recordWithWorks"]>[0],
  ): Promise<RecordedCall> => {
    const recorded = await recorder.recordWithWorks(call);
    live.toolCalls.set(recorded.record.id, recorded.record);
    // A reused Work_Key (Crossref lookup of a known DOI) keeps its first Work.
    for (const work of recorded.works) {
      if (!live.works.has(work.workKey)) live.works.set(work.workKey, work);
    }
    return recorded;
  };
  return {
    async record(call) {
      return (await recordWithWorks(call)).record;
    },
    recordWithWorks,
  };
}

/** The part of the Literature deps the loop uses. `LiteratureDeps` satisfies it. */
export interface ResearchLoopDeps {
  buildModel(config?: LoadOptions): BuiltModel;
  loadPrompt(
    stage: LiteraturePromptStageName,
    config?: LoadOptions,
  ): PromptTemplate;
  readonly sink: TraceSink;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

type LiteraturePromptStageName = Parameters<
  LiteraturePromptDeps["loadPrompt"]
>[0];

/** DraftModelOutput plus code-assigned 1-based ids (LD15). */
export function assignDraftIds(output: DraftModelOutput): DraftReport {
  return {
    framework: {
      definition: output.framework.definition,
      dimensions: output.framework.dimensions.map((dimension, i) => {
        const id = `d${i + 1}`;
        return {
          id,
          name: dimension.name,
          definition: dimension.definition,
          indicators: dimension.indicators.map((indicator, j) => ({
            id: `${id}.i${j + 1}`,
            description: indicator.description,
          })),
        };
      }),
    },
    existing_scales: output.existing_scales.map((scale, i) => ({
      id: `es${i + 1}`,
      name: scale.name,
      construct_measured: scale.construct_measured,
      work_key: scale.work_key,
      ...(scale.note === undefined ? {} : { note: scale.note }),
    })),
    orbiting_constructs: output.orbiting_constructs.map((construct) => ({
      name: construct.name,
      definition: construct.definition,
    })),
    theory_choices: output.theory_choices.map((choice, i) => ({
      id: `tc${i + 1}`,
      point: choice.point,
      brief_field: choice.brief_field,
      alternatives: choice.alternatives,
    })),
  };
}

export type ResearchLoopResult =
  | { kind: "draft"; draft: DraftReport }
  | { kind: "bound_failure" };

export async function runResearchLoop(args: {
  deps: ResearchLoopDeps;
  brief: InterviewBrief;
  /** Live record; `withLiveRecord` keeps it current as tools run. */
  record: MutableResearchRecord;
  /** Tools built over the live recorder (`buildLiteratureTools`). */
  tools: LiteratureToolSet | readonly FunctionTool[];
  latch: FatalLatch;
  /** literature.max_iterations, read by the caller. */
  bound: number;
  /** literature.min_citations_per_decision, read by the caller. */
  citationMinimum: number;
  context: CallContext;
  /** Optional model built once per attempt by the caller; built here when absent. */
  built?: BuiltModel;
}): Promise<ResearchLoopResult> {
  const { deps, brief, record, latch, bound, citationMinimum, context } = args;
  const promptDeps: LiteraturePromptDeps = {
    loadPrompt: (stage, options) => deps.loadPrompt(stage, options?.config),
    ...(deps.config === undefined ? {} : { options: { config: deps.config } }),
  };
  const prompt = renderPlainPrompt(
    LITERATURE_PROMPT_STAGES.researchLoop,
    promptDeps,
  );
  const built = args.built ?? deps.buildModel(deps.config);
  const tools = Array.isArray(args.tools)
    ? (args.tools as readonly FunctionTool[])
    : (args.tools as LiteratureToolSet).tools;

  // LD8: the Grounding_Check is part of the schema, closed over the live record.
  const schema = draftModelOutputSchema.superRefine((draft, ctx) => {
    reportIssues(checkGrounding(draft, record, citationMinimum), ctx);
  });

  // LD9: one Trace_Record per model request, written as the request ends.
  const onModelRequest = async (request: LoopRequestRecord): Promise<void> => {
    const usage = request.observation.usage;
    const usage3: Usage3 | null =
      usage === null || usage === undefined
        ? null
        : {
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            totalTokens: usage.totalTokens,
          };
    const trace: TraceRecord = {
      stage: "literature",
      judgeId: null,
      promptStage: prompt.stage,
      promptVersion: prompt.version,
      runId: context.runId,
      stageResultId: context.stageResultId,
      itemId: context.itemId,
      criterionKey: RESEARCH_TURN_CRITERION_KEY,
      indicator: context.indicator,
      vendor: built.vendor,
      modelId: built.modelId,
      modelVersion: null,
      temperature: built.settings.temperature,
      generationSettings: {
        maxTokens: built.settings.maxTokens,
        timeoutSeconds: built.settings.timeoutSeconds,
      },
      answer: null,
      fallbackUsed: false,
      latencyMs: Math.max(0, Math.round(request.latencyMs)),
      tokenUsage: usage3 === null ? null : { primary: usage3, fallback: null },
      errorMessage:
        request.error === null
          ? null
          : request.error instanceof Error
            ? request.error.message
            : String(request.error),
      finishedAt: deps.clock.isoNow(),
    };
    await deps.sink.write(trace);
  };

  const result = await runToolLoopStructuredCall({
    built,
    systemPrompt: prompt.text,
    input: renderDataBlock("interview_brief", brief),
    schema,
    tools,
    turnLimit: bound,
    latch,
    onModelRequest,
    ...(deps.config === undefined ? {} : { config: deps.config }),
  });

  if (result.kind === "turn_limit") return { kind: "bound_failure" };
  // One Work_Key per publication: every citation names the canonical key.
  const merged = remapCitations(
    result.value,
    canonicalWorkKeys(record.works.values()),
  );
  return { kind: "draft", draft: assignDraftIds(merged) };
}

/** Tool descriptions for `buildLiteratureTools`, from the Fragment_Templates. */
export function researchToolDescriptions(
  deps: Pick<ResearchLoopDeps, "loadPrompt" | "config">,
): ToolDescriptions {
  return renderToolDescriptions({
    loadPrompt: (stage, options) => deps.loadPrompt(stage, options?.config),
    ...(deps.config === undefined ? {} : { options: { config: deps.config } }),
  });
}
