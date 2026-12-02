/**
 * Interviewer core (interviewer-agent design, "Interviewer core", "Turn rules",
 * "Calls of one turn"). One `runTurn` is one Interview_Turn: it reads config,
 * validates the Conversation_Record, runs the decisions concurrently, plans the
 * step and makes at most one traced structured call.
 *
 * All turn state lives in local variables; this module holds no module state.
 * The stage adapter (task 12.2) maps `TurnResult` to a Stage_Outcome. Real
 * dependencies (task 11.4) implement `InterviewerDeps` and `ConversationSource`.
 */
import { Uncertain } from "@strands-agents/sdk";
import { z } from "zod";

import {
  contractError,
  type LoadOptions,
  type PromptStage,
} from "@/lib/config";
import { get, getByPath } from "@/lib/config/get";

import { decide, type CallContext, type Clock } from "../decision/decide";
import type { BuiltModel } from "../models/targets";
import type { PromptTemplate } from "../prompt-registry/registry";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import type { TraceSink } from "../trace/sink";
import {
  BRIEF_CHECKLIST_IDS,
  briefModelOutputSchema,
  interviewBriefSchema,
  type InterviewBrief,
} from "./brief-schema";
import {
  buildConversation,
  renderConversation,
  type ConversationRecord,
  type InterruptRow,
} from "./conversation";
import { buildGateQuestion, readGateWording } from "./gate";
import {
  gateState,
  iterationCount,
  planRevise,
  planTurn,
  type Step,
} from "./plan";
import {
  CLINICAL_QUESTION_STAGE,
  FRAGMENT_PARENTS,
  INTERVIEWER_PROMPT_STAGES,
  ROLE_GUIDANCE_STAGES,
  checkFragmentVersions,
  renderClinicalQuestion,
  renderInterviewQuestionPrompt,
  renderPlainPrompt,
} from "./prompts";
import { formatPurpose, type ChecklistId } from "./purpose";

// Re-exported so callers import the whole interviewer surface from one module.
export type { InterruptRow } from "./conversation";

/** Schema of the Interview_Question structured call (no option cap, OD-10). */
export const interviewQuestionSchema = z.strictObject({
  question: z.string().min(1),
  options: z
    .array(z.string().min(1))
    .min(1)
    .refine((o) => new Set(o).size === o.length, {
      error: "options must be distinct",
    })
    .nullable(),
});

/** Schema of the Nearby_Construct structured call. */
export const nearbyConstructSchema = z.strictObject({
  name: z.string().min(1),
  description: z.string().min(1),
});

export interface ConversationSource {
  /** Rows of `runId` whose stage is `interviewer`, ordered by created_at then id. */
  listInterviewerRows(runId: string): Promise<readonly InterruptRow[]>;
}

export interface InterviewerDeps {
  /** Real: `buildStageModel("interviewer", config)`. Called once per turn. */
  buildModel(config?: LoadOptions): BuiltModel;
  /** Real: `loadPrompt`. Used to load and version-check every template before any model call. */
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly sink: TraceSink;
  readonly conversation: ConversationSource;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

export interface TurnInput {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  readonly requestText: string;
  /** `StageContext.answer` of the resume. */
  readonly answer?: unknown;
  readonly stageResultId: string | null;
}

export type TurnResult =
  | {
      kind: "ask";
      question: string;
      options: readonly string[] | null;
      purpose: string;
    }
  | { kind: "completed"; brief: InterviewBrief }
  | { kind: "bound_failure"; notKnown: readonly ChecklistId[] };

type Classification = "clinical" | "non_clinical" | Uncertain;

/** Every Prompt_Stage the interviewer may load in a turn. */
const ALL_PROMPT_STAGES: readonly PromptStage[] = [
  ...Object.values(INTERVIEWER_PROMPT_STAGES),
  ...Object.values(ROLE_GUIDANCE_STAGES),
  CLINICAL_QUESTION_STAGE,
  ...(Object.keys(FRAGMENT_PARENTS) as PromptStage[]),
];

export function createInterviewer(deps: InterviewerDeps): {
  runTurn(input: TurnInput): Promise<TurnResult>;
} {
  const configOpt = deps.config;
  const promptOpts = configOpt === undefined ? {} : { config: configOpt };
  const gateCfg = configOpt === undefined ? {} : { config: configOpt };

  async function runTurn(input: TurnInput): Promise<TurnResult> {
    // 1. Config and templates, before any model call.
    const bound = get("procedure", "interview.max_iterations", configOpt);
    const checklist = get("procedure", "interview.checklist_items", configOpt);
    const checklistMessage = `must equal ${BRIEF_CHECKLIST_IDS.join(", ")} in this order`;
    if (checklist.length !== BRIEF_CHECKLIST_IDS.length) {
      throw contractError("interview.checklist_items", checklistMessage);
    }
    if (checklist.some((id, i) => id !== BRIEF_CHECKLIST_IDS[i])) {
      throw contractError("interview.checklist_items", checklistMessage);
    }
    const checklistIds: readonly ChecklistId[] = BRIEF_CHECKLIST_IDS;
    const criteria = new Map<ChecklistId, string>();
    for (const id of checklistIds) {
      const value = getByPath(
        "procedure",
        `interview.completeness_criteria.${id}`,
        configOpt,
      );
      if (typeof value !== "string") {
        throw contractError(
          `interview.completeness_criteria.${id}`,
          "must be a non-empty string",
        );
      }
      if (value === "") {
        throw contractError(
          `interview.completeness_criteria.${id}`,
          "must be a non-empty string",
        );
      }
      criteria.set(id, value);
    }
    for (const stage of ALL_PROMPT_STAGES) {
      deps.loadPrompt(stage, configOpt);
    }
    checkFragmentVersions(promptOpts);

    // 2. Conversation.
    const rows = await deps.conversation.listInterviewerRows(input.runId);
    const record: ConversationRecord = buildConversation({
      rows,
      ctxAnswer: input.answer,
      requestText: input.requestText,
      creatorRole: input.creatorRole,
    });
    const rendered = renderConversation(record);
    const gate = gateState(record);
    const count = iterationCount(record.turns);

    const context: CallContext = {
      runId: input.runId,
      stageResultId: input.stageResultId,
      itemId: null,
      indicator: null,
    };

    // 3. Revise_Turn: no model call.
    if (
      gate.kind === "answered" &&
      gate.isLatest &&
      (gate.choice === "cancel" || gate.choice === "revise")
    ) {
      const step = planRevise({ iterationCount: count, bound });
      if (step.kind === "bound_failure") {
        return { kind: "bound_failure", notKnown: step.notKnown };
      }
      return {
        kind: "ask",
        question: get("copy", "interview.revise_request_question", configOpt),
        options: null,
        purpose: formatPurpose({
          kind: "interview_question",
          item: "construct_definition",
        }),
      };
    }

    // 4. Decisions, concurrent; the model is built once per turn.
    const built = deps.buildModel(configOpt);
    const needClassification = gate.kind === "none";
    const classificationPromise = needClassification
      ? decide({
          built,
          prompt: renderPlainPrompt(
            INTERVIEWER_PROMPT_STAGES.clinical,
            promptOpts,
          ),
          input: rendered,
          criterion: {
            key: "clinical_classification",
            question: renderClinicalQuestion(promptOpts).text,
            choices: ["clinical", "non_clinical"],
            allowUncertain: true,
          },
          context,
          sink: deps.sink,
          clock: deps.clock,
          ...(configOpt === undefined ? {} : { config: configOpt }),
        })
      : null;
    const knownPrompt = renderPlainPrompt(
      INTERVIEWER_PROMPT_STAGES.known,
      promptOpts,
    );
    const knownPromises = checklistIds.map((id) =>
      decide({
        built,
        prompt: knownPrompt,
        input: rendered,
        criterion: {
          key: id,
          question: criteria.get(id) as string,
          choices: "boolean",
          allowUncertain: true,
        },
        context,
        sink: deps.sink,
        clock: deps.clock,
        ...(configOpt === undefined ? {} : { config: configOpt }),
      }),
    );
    const settled = await Promise.allSettled([
      ...(classificationPromise === null ? [] : [classificationPromise]),
      ...knownPromises,
    ]);
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        throw outcome.reason;
      }
    }
    const answers = settled.map((o) =>
      o.status === "fulfilled" ? o.value.answer : null,
    );
    let classification: Classification | null = null;
    let offset = 0;
    if (classificationPromise !== null) {
      const raw = answers[0];
      if (
        raw instanceof Uncertain ||
        raw === "clinical" ||
        raw === "non_clinical"
      ) {
        classification = raw;
      } else {
        throw new Error(
          `Clinical_Classification returned an unexpected answer: ${String(raw)}.`,
        );
      }
      offset = 1;
    }
    const known = new Map<ChecklistId, boolean | Uncertain>();
    checklistIds.forEach((id, i) => {
      const raw = answers[offset + i];
      known.set(id, raw instanceof Uncertain ? raw : raw === true);
    });

    // 5. Plan.
    const step: Step = planTurn({
      checklist: checklistIds,
      known,
      classification,
      gate,
      iterationCount: count,
      bound,
    });

    // 6. Act.
    switch (step.kind) {
      case "bound_failure":
        return { kind: "bound_failure", notKnown: step.notKnown };

      case "ask_gate": {
        // Wording is read before any structured call, so a null key stops here.
        const wording = readGateWording(input.creatorRole, configOpt);
        let alternative: string | undefined;
        if (input.creatorRole === "business") {
          const nearby = await runTracedStructuredCall({
            built,
            prompt: renderPlainPrompt(
              INTERVIEWER_PROMPT_STAGES.nearby,
              promptOpts,
            ),
            input: rendered,
            schema: nearbyConstructSchema,
            callKind: "nearby_construct",
            context,
            sink: deps.sink,
            clock: deps.clock,
            ...(configOpt === undefined ? {} : { config: configOpt }),
          });
          alternative = `${nearby.value.name}: ${nearby.value.description}`;
        }
        const question = buildGateQuestion({
          role: input.creatorRole,
          constructName: input.requestText,
          wording,
          ...(alternative === undefined
            ? {}
            : { alternativeConstruct: alternative }),
          ...gateCfg,
        });
        return {
          kind: "ask",
          question: question.text,
          options: question.options,
          purpose: question.purpose,
        };
      }

      case "ask_question": {
        const result = await runTracedStructuredCall({
          built,
          prompt: renderInterviewQuestionPrompt(
            {
              role: input.creatorRole,
              checklistItem: step.item,
              completenessCriterion: criteria.get(step.item) as string,
            },
            promptOpts,
          ),
          input: rendered,
          schema: interviewQuestionSchema,
          callKind: "interview_question",
          context,
          sink: deps.sink,
          clock: deps.clock,
          ...(configOpt === undefined ? {} : { config: configOpt }),
        });
        return {
          kind: "ask",
          question: result.value.question,
          options: result.value.options,
          purpose: formatPurpose({
            kind: "interview_question",
            item: step.item,
          }),
        };
      }

      case "build_brief": {
        const result = await runTracedStructuredCall({
          built,
          prompt: renderPlainPrompt(
            INTERVIEWER_PROMPT_STAGES.brief,
            promptOpts,
          ),
          input: rendered,
          schema: briefModelOutputSchema,
          callKind: "interview_brief",
          context,
          sink: deps.sink,
          clock: deps.clock,
          ...(configOpt === undefined ? {} : { config: configOpt }),
        });
        const brief = interviewBriefSchema.parse({
          requestText: input.requestText,
          creatorRole: input.creatorRole,
          constructName: result.value.constructName,
          checklist: result.value.checklist,
          clinical: {
            classification: gate.kind === "none" ? "non_clinical" : "clinical",
            gateChoice: gate.kind === "answered" ? gate.choice : null,
            constructSource: record.constructInUse,
          },
          interviewTurns: rows.length + 1,
        });
        return { kind: "completed", brief };
      }

      case "ask_revise":
        // planTurn never returns ask_revise; planRevise handles it above.
        throw new Error("Unexpected ask_revise step outside a Revise_Turn.");
    }
  }

  return { runTurn };
}
