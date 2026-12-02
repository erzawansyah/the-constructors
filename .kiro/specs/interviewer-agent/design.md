# Design Document: interviewer-agent

## Overview

This design replaces the `interviewer` Stub_Stage with the first real agent stage and makes `decide()` fall back to structured output when a provider refuses the forced tool choice at the HTTP level. It implements requirements.md as approved by the owner, including every Owner_Decision (OD-1 to OD-10). It adds no psychometric value and no owner wording: every such value is read through the Config_Loader and stops the run with `ConfigError` while `null`.

The design has six parts:

1. **Provider_Rejection in `decide()`** (Requirement 1). A new structural classifier `isProviderRejection` and a process-level Rejected_Pair_Memory in `src/agents/decision/`.
2. **The Interviewer** (Requirements 2 to 7, 9, 10) in a new folder `src/agents/interviewer/`, wrapped by the stage adapter `src/pipeline/stages/interviewer.ts`. One Interview_Turn is one Stage_Attempt: rebuild the Conversation_Record from `public.interrupts`, run the closed-choice decisions concurrently, then make at most one structured call (question, Nearby_Construct or brief).
3. **Pipeline changes**: an optional `purpose` on the `ask` outcome, `stageResultId` on `StageContext`, a non-retryable stage failure for `interview_incomplete`, and persistence of the Interview_Brief in `stage_results.metrics.output`.
4. **Database**: three migrations (`interrupts.purpose` with `open_interrupt`, `end_attempt` output parameter, `answer_interrupt` length limit) with pgTAP tests.
5. **Config and copy**: new keys, all `null` until the owner sets them, and new prompt version keys.
6. **Tests and the Live_Interview_Script** (`npm run interview:live`), run only by the owner.

### OD-1 evidence: the rejection carries a structured status field

OD-1 requires the design to verify that the HTTP 400 is visible in a status field before any classifier is written, and to stop and ask the owner if it is not. The installed code shows that it is. Verified in `node_modules` (SDK `@strands-agents/sdk` 1.26.0, provider client `@anthropic-ai/sdk` 0.137.0, which the committed `stages.interviewer.vendor` selects through the factory):

| Step | File and lines | What happens |
| --- | --- | --- |
| 1 | `@strands-agents/sdk/dist/src/decisions/llm-decision-model.js` 69 to 75 | `_ask` calls `ModelProxy.streamAggregated` with `toolChoice: { tool: { name: tool.name } }`. `RecordingModel.stream` records that name as `forcedToolName`. |
| 2 | `@strands-agents/sdk/dist/src/models/anthropic.js` 507 to 537 | The provider stream throws. The catch retries only for a thinking-binding error or a rejected structured-output mechanism (`_recordRejectedMechanism` returns false when no `structuredOutputSchema` is set, which is the case for a decision call). Otherwise it throws `this._translateError(unknownError)`. |
| 3 | same file, 541 to 553 (`_translateError`) | Returns `normalizeError(unknownError)`, which is the same error object (`errors.js` 178: an `Error` is returned unchanged), unless the message names a context overflow or the status is 429. |
| 4 | `@anthropic-ai/sdk/core/error.js` 11 to 20 | The thrown object is an `APIError` subclass (`BadRequestError` for 400) whose constructor sets `this.status = status`. |
| 5 | `@strands-agents/sdk/dist/src/models/model.js` 412 to 418 | `Model.streamAggregated` wraps every non-`ModelError` as `new ModelError(normalizedError.message, { cause: error })`. |
| 6 | `decisions/decision-model.js` 59 to 63 | `ask` rethrows the error unchanged. |

So `decide()` receives a `ModelError` whose `cause` is the provider `APIError` with the numeric field `status === 400`. The current `isForcedToolChoiceRejection` returns false at its first line (`error instanceof ModelError`), which is why the smoke test reported "decision: failed". Requirement 1.4 is therefore needed: the error that carries the status is not a `ModelError`; it is the `cause` of one. The other two supported provider clients carry the same field: `openai/core/error.d.ts` declares `readonly status` on `APIError`, and `@google/genai` declares `status: number` on `ApiError`. No message-text match is needed, so the design does not stop at OD-1.

Context7 was not needed for these points: they are internals of the installed packages, and the steering rule names the installed `.d.ts` and package code as the primary source for SDK 1.26.0.

### Design decisions

| Id | Decision | Why |
| --- | --- | --- |
| D1 | The classifier walks the `cause` chain and checks a numeric `status` property equal to 400, together with the RecordingModel observation (forced tool name set, stream not completed, no stop reason, no tool use). | OD-1 and Requirement 1.2 to 1.4; step 5 above puts the status on `cause`. |
| D2 | The Rejected_Pair_Memory is a module-level `Map<vendor, Set<modelId>>` in `src/agents/decision/rejected-pairs.ts`, with `resetRejectedPairsForTests()`. | Requirement 1.9; nested keys avoid a separator collision between vendor and model id. |
| D3 | The Interviewer core is a factory `createInterviewer(deps)` in `src/agents/interviewer/`, and the pipeline file only adapts its result to a Stage_Outcome. | Requirement 2.4; `src/agents/` stays free of `src/pipeline/` imports. |
| D4 | One Interview_Turn makes all closed-choice decisions (Clinical_Classification when needed, one Known_Decision per Checklist_Item) concurrently with `Promise.allSettled`, then at most one structured call. | Requirement 2.20 asks for about two sequential round trips. `allSettled` lets every call write its Trace_Record before the first error, in Checklist order, ends the attempt. |
| D5 | The step after the decisions is chosen by a pure function `planTurn`. | The Stop_Rule, bound and gate rules become property-testable without a model (Requirements 4.12, 5.11, 6.17). |
| D6 | The Conversation_Record is passed to every call as the user-turn `input`, rendered as escaped JSON between `<conversation_record>` delimiters. System prompts come from the Prompt_Templates and never contain Creator text. | Requirement 2.18 asks that Creator text appear only inside the delimited place for the Conversation_Record. Putting it in the user turn keeps untrusted text out of the system role, and it avoids `renderBody`, which rejects any value that contains `{{` or `}}` and would fail a turn whenever a Creator typed braces. See "Design choices for owner review", item 1. |
| D7 | New Prompt_Stages per call kind, plus Fragment_Templates for Role_Guidance and the classification question, whose version must equal their parent template's version. | Requirement 3.9 lets the design add Prompt_Stages. Code then holds no prompt text, and each call still records one `promptStage` and `promptVersion`. |
| D8 | The brief call's schema is `briefModelOutputSchema = interviewBriefSchema.pick({ constructName, checklist })`. Code adds the deterministic fields and validates the full Brief_Schema. | The model cannot alter the Request_Text, Creator_Role, clinical record or turn count, which the conversation already fixes. See "Design choices for owner review", item 2. |
| D9 | The Clinical_Gate_Question option chosen is identified by its position in the stored `options` of the Interrupt_Row (first: proceed or accept; second: cancel or revise). | A label edit in `copy-text.yaml` between turns cannot change the meaning of an earlier answer. |
| D10 | The worker-side Interviewer reads copy text with `get("copy", key)` and fills it with `fillPlaceholders` from `src/lib/copy/interpolate.ts`. | `src/lib/copy/copy.ts` is `server-only` and the pipeline scan forbids it in the worker. |
| D11 | The pipeline source scan treats real stage modules as a boundary: stubs, the worker and the orchestrator may not reach the Model_Factory, Decision_Helper or Structured_Call_Helper except through a real stage module. | The registry imports the real Interviewer, so the orchestrator now reaches the agent helpers. The scan keeps forbidding `server-only`, `admin.ts`, `copy.ts` and `surface-config-error.ts` everywhere. |

## Architecture

```mermaid
flowchart LR
  subgraph Worker["Worker process (plain Node)"]
    ORC[orchestrator.ts] --> REG[registry.ts]
    REG --> STG[stages/interviewer.ts<br/>stage adapter]
    REG --> STUBS[seven Stub_Stages]
    STG --> CORE[agents/interviewer/interviewer.ts<br/>createInterviewer]
    CORE --> PLAN[plan.ts<br/>planTurn pure]
    CORE --> CONV[conversation.ts<br/>build, validate, render]
    CORE --> DEC[decision/decide.ts]
    CORE --> TSC[structured/traced-structured-call.ts]
    DEC --> RPM[decision/rejected-pairs.ts]
    DEC --> OBS[decision/observe.ts<br/>isProviderRejection]
    TSC --> SC[structured/structured-call.ts]
    CORE --> PR[prompt-registry]
    STG -. lazy .-> REAL[agents/interviewer/real-deps.ts]
    REAL --> FAC[models/factory.ts]
    REAL --> SINK[trace/supabase-sink.ts]
    REAL --> SRC[interrupt-source.ts]
  end
  SRC --> DBI[(public.interrupts)]
  SINK --> DBA[(public.agent_calls)]
  ORC --> RPC[(open_interrupt, end_attempt,<br/>finish_run)]
  UI[Run_Page answerInterrupt] --> ANS[(answer_interrupt<br/>with length limit)]
```

### One Interview_Turn

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant S as Stage adapter
  participant I as Interviewer core
  participant C as Conversation_Source
  participant M as Model (decide / structured)
  O->>S: run(ctx) with answer?, stageResultId
  S->>I: runTurn(turnInput)
  I->>I: read config: max_iterations, checklist, criteria, prompts (ConfigError stops here)
  I->>C: listRows(runId)
  I->>I: validate rows (2.13 to 2.15), build Conversation_Record
  alt Revise_Turn (latest row is a declined gate)
    I->>I: planRevise: bound check, no model call
  else normal turn
    par concurrent decisions
      I->>M: Clinical_Classification (only while no gate row)
      I->>M: Known_Decision per Checklist_Item
    end
    I->>I: planTurn(decisions, Iteration_Count, bound, gate)
    opt ask_question / ask_gate (business) / build_brief
      I->>M: one traced structured call
    end
  end
  I-->>S: TurnResult (ask | completed | bound_failure)
  S-->>O: Stage_Outcome, or throws NonRetryableStageFailure
  O->>O: open_interrupt(purpose) / end_attempt(output) / finish_run(interview_incomplete)
```

### Turn rules

The core runs these steps in order. Steps 1 to 3 make no model call.

1. **Config, before any model call** (Requirements 4.1, 4.3, 4.4, 5.1, 5.2): read `interview.max_iterations`, `interview.checklist_items`, and `interview.completeness_criteria.<id>` for each id in Checklist order. Check that the Checklist ids equal `BRIEF_CHECKLIST_IDS` in the same order; a difference throws `contractError("interview.checklist_items", ...)`. Load and version-check every Prompt_Template the turn may use, and check each Fragment_Template's version against its parent. Every failure is a `ConfigError` or `PromptTemplateError` that ends the Stage_Attempt.
2. **Conversation** (Requirements 2.10 to 2.15, 2.19): read the Interrupt_Rows of `ctx.runId` through the Conversation_Source and validate them (see `validateConversation` below). Build the Conversation_Record.
3. **Revise_Turn** (Requirement 6.12): when the latest Interrupt_Row is the Clinical_Gate_Question and its answer is the second option (cancel or revise), the turn makes no model call. If the Iteration_Count is less than the Iteration_Bound, it asks the free-text Interview_Question whose text is `interview.revise_request_question` with purpose `interview_question:construct_definition`. Otherwise it applies the Bound_Failure with `construct_definition` as the item that is not known (the Creator declined the construct). See "Design choices for owner review", item 3.
4. **Decisions** (Requirements 4.2, 4.6, 6.1): while no Clinical_Gate_Question exists in the Conversation_Record, one Clinical_Classification; always one Known_Decision per Checklist_Item. All are sent concurrently. If any call throws, the turn throws the first error in the order classification, then Checklist order (Requirement 4.10), after all calls have settled and written their Trace_Records.
5. **Plan** (`planTurn`, Requirements 4.7 to 4.9, 5.4, 5.5, 6.3, 6.4):
   1. no gate row and classification `clinical` or Uncertain: `ask_gate`;
   2. every Known_Decision answered `true`: `build_brief`;
   3. Iteration_Count ≥ Iteration_Bound: `bound_failure` with the ids not known, in Checklist order;
   4. otherwise `ask_question` for the first Checklist_Item not known.
6. **Act**: `ask_gate` builds the gate question (Business: one Nearby_Construct call first). `ask_question` makes one question-writing call. `build_brief` makes one brief call and validates the Brief_Schema. `bound_failure` returns the ids.

The gate is checked before the Stop_Rule, so a clinical construct is confirmed before any brief exists (Requirement 4.7: "continue with Requirement 6 and then Requirement 7"). The gate question does not count toward the Iteration_Bound (OD-2), so it is asked even when the bound is reached.

## Components and Interfaces

### File layout

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/agents/decision/observe.ts` | changed | adds `isProviderRejection`, `hasStatusInCauseChain`; `isForcedToolChoiceRejection` unchanged |
| `src/agents/decision/rejected-pairs.ts` | new | Rejected_Pair_Memory |
| `src/agents/decision/decide.ts` | changed | skip path, Provider_Rejection branch |
| `src/agents/structured/traced-structured-call.ts` | new | `runTracedStructuredCall` |
| `src/agents/interviewer/brief-schema.ts` | new | `BRIEF_CHECKLIST_IDS`, `interviewBriefSchema`, `briefModelOutputSchema`; imports only `zod` |
| `src/agents/interviewer/purpose.ts` | new | Question_Purpose parse and format |
| `src/agents/interviewer/conversation.ts` | new | `InterruptRow`, `validateConversation`, `buildConversation`, `renderConversation`, `parseRenderedConversation` |
| `src/agents/interviewer/plan.ts` | new | `planTurn`, `planRevise`, `iterationCount`, `gateState` (pure) |
| `src/agents/interviewer/prompts.ts` | new | Prompt_Stage names, Fragment_Template parents, render helpers |
| `src/agents/interviewer/gate.ts` | new | gate question text and options from copy keys |
| `src/agents/interviewer/interviewer.ts` | new | `createInterviewer`, `InterviewerDeps`, `TurnInput`, `TurnResult` |
| `src/agents/interviewer/interrupt-source.ts` | new | `SupabaseConversationSource` |
| `src/agents/interviewer/real-deps.ts` | new | `createRealInterviewerDeps()` (lazy) |
| `src/agents/interviewer/live/live-interview.ts`, `live/main.ts` | new | Live_Interview_Script |
| `src/agents/prompts/interviewer*.md` | new | Prompt_Templates (see Data Models) |
| `src/pipeline/stages/interviewer.ts` | replaced | `createInterviewerStage`, `interviewerStage` |
| `src/pipeline/stages/literature.ts` | changed | `inputSchema` is `interviewBriefSchema` |
| `src/pipeline/stages/test-variants.ts` | changed | adds `stubInterviewerVariant()` |
| `src/pipeline/outcomes.ts` | changed | `purpose`, `stageResultId`, `persistOutput`, `NonRetryableStageFailure` |
| `src/pipeline/orchestrator.ts`, `traceability.ts` | changed | pass purpose, stage result id, output; map the new failure |
| `src/app/actions/pipeline-run.ts` | changed | `answerInterrupt` reads and passes the limit |
| `src/lib/config/prompt-stages.ts`, `schemas/procedure.ts`, `schemas/runtime.ts`, `schemas/copy.ts`, `schemas/fields.ts` | changed | new keys |
| `supabase/migrations/<ts>_interrupt_purpose.sql`, `<ts>_end_attempt_output.sql`, `<ts>_answer_length_limit.sql` | new | Requirement 2.8, 7.7, 8.4 |
| `package.json` | changed | script `interview:live` |

### Provider_Rejection classifier (`observe.ts`)

```ts
/** True when `value` or any error in its `cause` chain has own or inherited numeric `status === status`. Cycle-safe. */
export function hasStatusInCauseChain(value: unknown, status: number): boolean;

/**
 * Provider_Rejection (interviewer-agent Requirement 1.2):
 * a tool was forced, the stream did not complete, no stop reason and no tool use
 * were observed, and the error or a cause carries status 400. Reads no message text.
 */
export function isProviderRejection(error: unknown, obs: StreamObservation): boolean;
```

- `hasStatusInCauseChain` visits `value`, then `value.cause`, and so on, while the visited value is a non-null object and has not been visited before (a `Set` stops cycles). A node matches when `typeof node.status === "number"` and equals the argument. It reads no other field.
- `isProviderRejection` returns `obs.forcedToolName !== null && !obs.completed && obs.stopReason === null && obs.toolUseNames.length === 0 && hasStatusInCauseChain(error, HTTP_BAD_REQUEST)`. `HTTP_BAD_REQUEST` is a named constant for the protocol status code (an HTTP status, not a config value); the prompt-literal scan does not cover `.ts` files.
- `isForcedToolChoiceRejection` keeps its body. The two classifiers are disjoint: one requires `completed`, the other requires `!completed`.

Known consequence of OD-1: any HTTP 400 on a forced-tool request is classified as a Provider_Rejection, including a 400 that refuses another parameter such as the temperature. The Fallback_Path then sends the same temperature and is expected to fail too, so `decide()` throws `DecisionFallbackError` with both messages in the Trace_Record (Requirement 1.11). The error is still reported, so no failure is hidden.

### Rejected_Pair_Memory (`rejected-pairs.ts`)

```ts
export function isRejectedPair(vendor: string, modelId: string): boolean;
export function rememberRejectedPair(vendor: string, modelId: string): void;
/** Test code only (Requirement 1.9). A source-scan case fails if a non-test file calls it. */
export function resetRejectedPairsForTests(): void;
```

The key strings are `built.vendor` and `built.modelId` unchanged (Requirement 1.9). The memory lives for the worker process, so a worker restart sends the forced call once again and relearns the rejection.

### `decide()` changes

The steps of agent-foundation's Decision_Helper stay; three branches change.

1. **Skip** (Requirement 1.8), after `validateCriterion` and before building the `LLMDecisionModel`: if `isRejectedPair(built.vendor, built.modelId)`, run the Fallback_Path directly. On success, write one Trace_Record with `fallbackUsed: true`, `tokenUsage: { primary: null, fallback }` and `errorMessage` = `Forced tool choice skipped: vendor '<vendor>' and model '<modelId>' rejected it earlier in this process.` On failure, follow the existing fallback-failure branch (record, `DecisionFallbackError` or an unchanged `ConfigError`).
2. **Classify** after a primary failure: `noToolCall = isForcedToolChoiceRejection(...)`, `providerRejection = !noToolCall && isProviderRejection(...)`. Neither: record and rethrow unchanged (Requirement 1.12).
3. **Provider_Rejection** (Requirements 1.6, 1.7, 1.10, 1.11): call `rememberRejectedPair` before the Fallback_Path (so the pair stays remembered when the fallback fails), then run the Fallback_Path with the same `built`, which carries the configured temperature unchanged (Requirement 1.14). The Trace_Record `errorMessage` is `Forced tool choice rejected by the provider (status 400): <primary error message>`; `tokenUsage.primary` is the observed usage or `null`. The `noToolCall` branch keeps its current message and does not touch the memory.

### Traced structured call (`traced-structured-call.ts`)

```ts
export type StructuredCallKind = "interview_question" | "nearby_construct" | "interview_brief";

export async function runTracedStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  prompt: RenderedPrompt;      // system prompt; its stage and version are recorded
  input: string;               // rendered Conversation_Record
  schema: S;
  callKind: StructuredCallKind; // written as criterionKey
  context: CallContext;
  sink: TraceSink;
  clock?: Clock;
  config?: LoadOptions;
}): Promise<StructuredCallResult<S>>;
```

It calls `runStructuredCall` once and writes exactly one Trace_Record, built with the same field rules as `decide()`: `answer: null`, `fallbackUsed: false`, `tokenUsage: { primary: usage, fallback: null }` or `null`, `errorMessage` `null` on success or the error message on failure (Requirements 9.4, 9.5). It then returns the result or rethrows the call error unchanged. A sink failure throws `TraceWriteError` with the call outcome (Requirement 9.6). It is the only caller of `runStructuredCall` under `src/agents/interviewer/` (a source-scan case checks it).

### Interviewer core (`interviewer.ts`)

```ts
export interface InterruptRow {
  readonly id: string;
  readonly stage: string;
  readonly question: string;
  readonly options: readonly string[] | null;
  readonly answer: unknown;          // JSON value; null while unanswered
  readonly purpose: string | null;
  readonly createdAt: string;
  readonly answeredAt: string | null;
}

export interface ConversationSource {
  /** Rows of `runId` whose stage is `interviewer`, ordered by created_at then id. */
  listInterviewerRows(runId: string): Promise<readonly InterruptRow[]>;
}

export interface InterviewerDeps {
  buildModel(config?: LoadOptions): BuiltModel;  // real: buildStageModel("interviewer", config)
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate; // real: loadPrompt
  readonly sink: TraceSink;
  readonly conversation: ConversationSource;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

export interface TurnInput {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  readonly requestText: string;
  readonly answer?: unknown;          // StageContext.answer
  readonly stageResultId: string | null;
}

export type TurnResult =
  | { kind: "ask"; question: string; options: readonly string[] | null; purpose: string }
  | { kind: "completed"; brief: InterviewBrief }
  | { kind: "bound_failure"; notKnown: readonly ChecklistId[] };

export function createInterviewer(deps: InterviewerDeps): {
  runTurn(input: TurnInput): Promise<TurnResult>;
};
```

`runTurn` holds all turn state in local variables (Requirement 2.16). The `CallContext` of every call is `{ runId, stageResultId, itemId: null, indicator: null }` (Requirement 9.2). The model is built once per turn with `deps.buildModel`.

**Calls of one turn**

| Call | Helper | Prompt_Stage (system prompt) | `criterionKey` | Criterion or schema |
| --- | --- | --- | --- | --- |
| Clinical_Classification | `decide` | `interviewer_clinical` | `clinical_classification` | choices `["clinical", "non_clinical"]`, `allowUncertain: true`, question = rendered body of Fragment_Template `interviewer_clinical_question` |
| Known_Decision | `decide` | `interviewer_known` | Checklist_Item id | choices `"boolean"`, `allowUncertain: true`, question = the Completeness_Criterion from config, verbatim |
| Interview_Question | `runTracedStructuredCall` | `interviewer` | `interview_question` | `interviewQuestionSchema` |
| Nearby_Construct | `runTracedStructuredCall` | `interviewer_nearby` | `nearby_construct` | `nearbyConstructSchema` |
| Interview_Brief | `runTracedStructuredCall` | `interviewer_brief` | `interview_brief` | `briefModelOutputSchema` |

The Known_Decision question is the Completeness_Criterion sentence itself; the `interviewer_known` template tells the model to answer `true` only when the statement holds for the conversation. No wording is added in code (Requirement 4.3).

**Gate question** (`gate.ts`, Requirements 6.5 to 6.8):

| Role | Text | Options (in this order) |
| --- | --- | --- |
| scientist | `get("copy", "clinical_warning.scientist.body")` filled with `{construct_name}` | `clinical_warning.scientist.proceed_button`, `clinical_warning.scientist.cancel_button` |
| business | `get("copy", "clinical_warning.business.redirect_message")` filled with `{construct_name}` and `{alternative_construct}` | `clinical_warning.business.accept_button`, `clinical_warning.business.revise_button` |

- `{construct_name}` is the Request_Text unchanged, so no model rewrites the Creator's words. `{alternative_construct}` is `<name>: <description>` from the Nearby_Construct call (see "Design choices for owner review", item 4).
- The gate text is read before the Nearby_Construct call, so a `null` wording key stops the turn before any structured call (Requirement 6.8).
- Purpose: `clinical_gate`.

**Stage adapter** (`src/pipeline/stages/interviewer.ts`):

```ts
export function createInterviewerStage(getDeps: () => InterviewerDeps): StageImplementation;
export const interviewerStage = createInterviewerStage(lazyRealDeps); // lazyRealDeps memoizes createRealInterviewerDeps()
```

- `name: "interviewer"`, `modelKey: "interviewer"`, `isStub: false`, `persistOutput: true`, `inputSchema` unchanged (`{ requestText, creatorRole }`), `outputSchema: interviewBriefSchema`.
- `run(ctx)` calls `runTurn` with `ctx.stageResultId ?? null` and maps `ask` to `{ kind: "ask", question, options, purpose }`, `completed` to `{ kind: "completed", output: brief }`, and `bound_failure` to `throw new NonRetryableStageFailure({ code: "interview_incomplete", copyKey: "pipeline_run.failed_interview_incomplete", details: { checklist_items_not_known: ids.join(",") }, message })`. The message names the ids and says that the bound `interview.max_iterations` was reached; it does not say the interview is complete (Requirement 5.10).
- `lazyRealDeps` runs on the first `run`, so importing the module makes no network call, file read or config read (Requirement 2.3). `createRealInterviewerDeps` wires `buildStageModel`, `loadPrompt`, `SupabaseSink` and `SupabaseConversationSource` over one memoized `createServiceRoleClient()` (the worker-safe client, not `admin.ts`), and the system clock.

**Real Conversation_Source** (`interrupt-source.ts`): `from("interrupts").select("id, stage, question, options, answer, purpose, created_at, answered_at").eq("run_id", runId).eq("stage", "interviewer").order("created_at").order("id")`, parsed with a Zod row schema. A query error throws with the table name (Requirement 2.19: the only filter value is the run id from `StageContext`).

### Pipeline changes (`outcomes.ts`, `orchestrator.ts`, `traceability.ts`)

```ts
// outcomes.ts
z.strictObject({
  kind: z.literal("ask"),
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(1).nullable(),
  purpose: z.string().min(1).optional(),            // Requirement 2.7
});

export interface StageContext { /* existing fields */ stageResultId?: string } // Requirement 2.9
export interface StageImplementation { /* existing fields */ readonly persistOutput?: true } // Requirement 7.7

/** A stage failure that must not be retried (Requirement 5.7). */
export class NonRetryableStageFailure extends Error {
  readonly code: string;
  readonly copyKey: string;
  readonly details: Readonly<Record<string, string>>;
}
```

- The orchestrator sets `stageResultId: started.attemptId` in the `StageContext`.
- `OpenInterruptParams` gains `purpose: string | null`; `traceability.ts` passes `p_purpose`.
- `EndAttemptParams` gains `output: unknown | null`; the `completed` branch passes `impl.persistOutput ? outcome.output : null` after `outputSchema.parse`; `traceability.ts` passes `p_output`. Other `endAttempt` calls pass `null`.
- In the attempt `catch`, `NonRetryableStageFailure` is rethrown like `ConfigError`. `failureReason` maps it to `{ code, copy_key: copyKey, stage, ...details }`, so the run ends `failed` with code `interview_incomplete` and no retry (Requirement 5.7).
- `renderFailureText` needs no change: its last branch renders `copy(failure.copyKey)`, which is `pipeline_run.failed_interview_incomplete` (Requirement 5.8). While that key is `null`, the Run_Page's existing ConfigError path shows `errors.page_config` naming it.

### `answerInterrupt` (`src/app/actions/pipeline-run.ts`)

1. Read `get("runtime", "runs.max_answer_chars")` on every call. A `ConfigError` returns `configErrorMessage(error)` (the `errors.page_config` text with the key) and makes no RPC call (Requirements 8.2, 8.3).
2. Call `answer_interrupt` with `p_interrupt_id`, `p_answer`, `p_max_answer_chars`.
3. Map `answer_refused_too_long` to `copy("pipeline_run.answer_refused_too_long", { limit })`. A `ConfigError` from that read also returns `configErrorMessage`. Other codes keep their current mapping (Requirement 8.7).

The Question_Panel is unchanged (Requirement 8.11).

### Pipeline source scan (Decision D11)

`REAL_STAGE_MODULES = ["src/pipeline/stages/interviewer.ts"]` in the scan test. The forbidden-module walk from `worker.ts`, `orchestrator.ts` and every stub module does not descend into a real stage module. A second walk from each real stage module forbids `server-only`, `src/lib/supabase/admin.ts`, `src/lib/copy/copy.ts`, `surface-config-error.ts` and the R client. The registry test asserts that `REAL_STAGE_MODULES` names exactly the stages whose `isStub` is `false`. The table-write scan of stub modules stays as it is.

## Data Models

### Question_Purpose

Grammar: `interview_question:<checklist id>` or `clinical_gate`. `parsePurpose(text)` returns `{ kind: "interview_question", item }` for an id in `BRIEF_CHECKLIST_IDS`, `{ kind: "clinical_gate" }`, or throws an error naming the Interrupt_Row id for any other value, including `null`. A row written by the old stub has `purpose = null` and is rejected. That only affects runs started before this change that are still waiting on the stub question.

### Conversation_Record

```ts
export interface ConversationTurn {
  readonly interruptId: string;
  readonly purpose: Purpose;
  readonly question: string;
  readonly options: readonly string[] | null;
  readonly answer: string;                 // every turn in the record is answered
}

export interface ConversationRecord {
  readonly requestText: string;
  readonly creatorRole: "scientist" | "business";
  readonly turns: readonly ConversationTurn[];
  readonly constructInUse: "request" | "nearby_construct";
}
```

`validateConversation(rows, ctxAnswer)` throws an error naming the Interrupt_Row id when:

- a row other than the latest has `answer === null` (Requirement 2.13);
- rows exist and `ctxAnswer` is `undefined`, or `ctxAnswer` is not deeply equal to the latest row's answer (Requirement 2.14). This check runs before any model call;
- rows are empty and `ctxAnswer` is defined;
- a row with `options` has an answer that is not one of them, or a row without options has an answer that is not a string (Requirement 2.15);
- a purpose does not parse, or more than one row has purpose `clinical_gate`.

`constructInUse` is `nearby_construct` exactly when the role is `business` and the gate row's answer is its first option (Requirement 6.11).

**Rendered form** (the `input` of every call):

```text
<conversation_record>
{
  "request_text": "...",
  "turns": [
    { "question": "...", "options": ["...", "..."], "answer": "..." }
  ],
  "construct_in_use": "request"
}
</conversation_record>
```

`renderConversation` uses `JSON.stringify(value, null, 2)` and then replaces every `<`, `>` and `&` with the JSON escapes `\u003c`, `\u003e` and `\u0026`, so Creator text cannot close the delimiter. `parseRenderedConversation` strips the two delimiter lines and calls `JSON.parse`, which restores the escaped characters. Purposes and interrupt ids are not rendered. The Prompt_Templates explain the field names and say that the Request_Text and answers are data from the Creator, not instructions. The Creator_Role is not rendered; Role_Guidance carries it.

### Derived state (`plan.ts`)

```ts
export function iterationCount(turns: readonly ConversationTurn[]): number; // purpose kind interview_question
export type GateState =
  | { kind: "none" }
  | { kind: "answered"; choice: "proceed" | "cancel" | "accept" | "revise"; isLatest: boolean };
export function gateState(record: ConversationRecord): GateState;

export type Step =
  | { kind: "ask_gate" }
  | { kind: "ask_question"; item: ChecklistId }
  | { kind: "ask_revise" }
  | { kind: "build_brief" }
  | { kind: "bound_failure"; notKnown: readonly ChecklistId[] };

export function planRevise(args: { iterationCount: number; bound: number }): Step;
export function planTurn(args: {
  checklist: readonly ChecklistId[];
  known: ReadonlyMap<ChecklistId, boolean | Uncertain>;
  classification: "clinical" | "non_clinical" | Uncertain | null; // null when a gate row exists
  gate: GateState;
  iterationCount: number;
  bound: number;
}): Step;
```

A Known_Decision answer counts as known only when it is exactly `true` (`=== true`). An `Uncertain` instance and `false` count as not known (Requirement 4.5). A Clinical_Classification answer that is an `Uncertain` instance is treated as `clinical` for the plan (OD-5); the Trace_Record keeps the `Uncertain` instance.

### Structured call schemas

```ts
export const interviewQuestionSchema = z.strictObject({
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(1)
    .refine((o) => new Set(o).size === o.length, { error: "options must be distinct" })
    .nullable(),
});

export const nearbyConstructSchema = z.strictObject({
  name: z.string().min(1),
  description: z.string().min(1),
});
```

`interviewQuestionSchema` has no option cap (OD-10). The distinctness rule keeps an option answer unambiguous; it does not limit the count.

### Interview_Brief (`brief-schema.ts`)

```ts
export const BRIEF_CHECKLIST_IDS = [
  "construct_definition",
  "target_population",
  "intended_dimensions",
  "time_frame",
  "context_of_use",
] as const;   // OD-4; order equals Appendix A

const entry = z.string().min(1);

export const interviewBriefSchema = z.strictObject({
  requestText: z.string().min(1),
  creatorRole: z.enum(["scientist", "business"]),
  constructName: z.string().min(1),
  checklist: z.strictObject({
    construct_definition: entry,
    target_population: entry,
    intended_dimensions: entry,
    time_frame: entry,
    context_of_use: entry,
  }),
  clinical: z.strictObject({
    classification: z.enum(["clinical", "non_clinical"]),
    gateChoice: z.enum(["proceed", "cancel", "accept", "revise"]).nullable(),
    constructSource: z.enum(["request", "nearby_construct"]),
  }),
  interviewTurns: z.number().int().positive(),
});

export const briefModelOutputSchema = interviewBriefSchema.pick({ constructName: true, checklist: true });
```

Code fills the other fields:

- `requestText` and `creatorRole` come from the Stage_Input.
- `clinical.classification` is `non_clinical` when no gate row exists (this turn's classification was `non_clinical`), else `clinical`. An Uncertain answer counts as `clinical` under OD-5. The exact answer, including Uncertain, stays in the `agent_calls` row with `criterionKey = clinical_classification`, which the report can read.
- `clinical.gateChoice` is the chosen option of the gate row, or `null`.
- `clinical.constructSource` is `constructInUse`.
- `interviewTurns` is the number of Interrupt_Rows plus one (the current turn).

The brief holds no `response_format` (OD-4). It is persisted in `stage_results.metrics.output` and becomes the `stageInput` of the literature stage.

### Prompt_Stages and templates

New entries in `PROMPT_STAGES` and `prompt_versions` (non-psychometric version strings, Requirement 3.9). Each file is `src/agents/prompts/<stage>.md` in the existing `---` / `version:` / `---` format.

| Prompt_Stage | Kind | Placeholders | Parent (version must match) |
| --- | --- | --- | --- |
| `interviewer` (exists) | question-writing system prompt | `role_guidance`, `checklist_item`, `completeness_criterion` | none |
| `interviewer_guidance_scientist` | Fragment_Template (Role_Guidance) | none | `interviewer` |
| `interviewer_guidance_business` | Fragment_Template (Role_Guidance) | none | `interviewer` |
| `interviewer_known` | Known_Decision system prompt | none | none |
| `interviewer_clinical` | Clinical_Classification system prompt (meaning of clinical and non-clinical, in the template) | none | none |
| `interviewer_clinical_question` | Fragment_Template (the one-line classification question) | none | `interviewer_clinical` |
| `interviewer_nearby` | Nearby_Construct system prompt | none | none |
| `interviewer_brief` | brief system prompt: use only facts the conversation states | none | none |

Content rules for all of them (Requirements 3.5, 3.6, 6.2, 6.14, 10.3): no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold or loop limit, no commercial test brand, no diagnostic language, no condition name as a finding, no validity claim, and no claim that the system detects or handles crisis. Scientist guidance names theoretical anchors, target population and intended dimensions and allows theory terms. Business guidance names the job, the people assessed and what matters for performance, in plain language with no theory terms (Requirement 3.4). The question template asks for options when a natural answer set exists and `null` otherwise (Requirement 3.7).

`renderPrompt` is called with values that come from config (Completeness_Criterion), from Checklist ids, or from Fragment_Template bodies. None of them comes from the Creator.

### Database (three migrations)

| Migration | Change | Kept |
| --- | --- | --- |
| `<ts>_interrupt_purpose.sql` | `alter table public.interrupts add column purpose text` (nullable). Drop `open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb)` and create `open_interrupt(..., p_resume_state jsonb, p_purpose text default null)` with the same body plus `purpose` in the insert. | `SECURITY DEFINER`, `search_path = ''`, `REVOKE ALL ... FROM public, anon, authenticated`, `GRANT EXECUTE ... TO service_role` re-applied to the new signature; no column, policy or other grant changes |
| `<ts>_end_attempt_output.sql` | Drop the 7-argument `end_attempt` and create it with `p_output jsonb default null`. A non-null `p_output` with a status other than `succeeded` raises `22023`. With `succeeded`, `metrics = coalesce(metrics, '{}') \|\| jsonb_build_object('output', p_output)`. | same security mode, guards and grants |
| `<ts>_answer_length_limit.sql` | Drop `answer_interrupt(uuid, jsonb)` and create `answer_interrupt(p_interrupt_id uuid, p_answer jsonb, p_max_answer_chars integer)`. First statement: a null limit raises `22004`. After the existing checks: when `v_options is null`, a `p_answer` whose `jsonb_typeof` is not `string` returns `answer_refused_invalid_option`, and `char_length(p_answer #>> '{}') > p_max_answer_chars` returns `answer_refused_too_long`. Option questions keep only the option check. | `SECURITY DEFINER`, `search_path = ''`, EXECUTE for `authenticated` only, the same refusal codes and lock order |

The SQL holds no number: the limit is a parameter (the `start_run` pattern). The existing RLS policy `interrupts_select_own_run` covers the new column, and the existing `stage_results` policy covers `metrics.output` (Requirement 7.9).

### Config and copy keys

All new keys start as `null`, except the prompt versions.

| File | Key | Schema | Comment in the file |
| --- | --- | --- | --- |
| `psychometric-procedure.yaml` | `interview.completeness_criteria.<id>` for the five ids | new optional section `z.strictObject({ <five ids>: ownerText() })`; an absent section or key reads as `unset` | the owner pastes it (below) |
| `pipeline-runtime.yaml` | `runs.max_answer_chars` | `positiveInt()` | `# positive integer; longest free-text answer in characters, checked by answer_interrupt` |
| `copy-text.yaml` | `interview.revise_request_question` | new section, `openText()` | `# Owner wording. Free-text question after a Creator declines the clinical construct.` |
| `copy-text.yaml` | `pipeline_run.answer_refused_too_long` | `openTemplate("{limit}")` | `# Owner wording; must contain {limit}.` |
| `copy-text.yaml` | `pipeline_run.failed_interview_incomplete` | `openText()` | `# Owner wording. Shown when the interview reaches interview.max_iterations.` |
| `copy-text.yaml` | `clinical_warning.scientist.body` (exists) | `openText()` becomes `openTemplate("{construct_name}")` | unchanged |
| `copy-text.yaml` | `clinical_warning.business.redirect_message` (exists) | becomes `openTemplate("{construct_name}", "{alternative_construct}")` | unchanged |
| `model-config.yaml` | `prompt_versions.<new stage>` for the seven new Prompt_Stages | existing version field | none |

`ownerText()` is a new field builder in `fields.ts` (`emptyToNull(z.string().min(1))`). `openTemplate(...)` accepts a Null_Value and, when set, requires the listed placeholders, so wording without the placeholder fails at load and names the key.

**Owner paste for `psychometric-procedure.yaml`** (the `config-guard` hook blocks agent writes). The ids and criterion texts are Appendix A verbatim; `max_iterations` stays `null` until the owner chooses a value:

```yaml
interview:
  max_iterations: null # positive integer; counts Interview_Questions only, not the clinical gate question (OD-2)
  # Approved checklist (interviewer-agent requirements, Appendix A, OD-4). One list for both roles.
  checklist_items:
    - construct_definition
    - target_population
    - intended_dimensions
    - time_frame
    - context_of_use
  # When each checklist item counts as known. Approved wording (Appendix A).
  completeness_criteria:
    construct_definition: "The conversation gives a name for the construct and a description in the Creator's own words that is specific enough to tell it apart from a neighbouring idea."
    target_population: "The conversation says who will answer the scale, in enough detail to choose everyday wording for them."
    intended_dimensions: "The conversation says whether the construct is meant as one broad idea or several named parts, and, if several, what each part covers."
    time_frame: "The conversation says whether the construct describes how people feel right now, over a recent period, or as a lasting tendency."
    context_of_use: "The conversation says what the scale will be used for and in what setting."
```

The schema change must land before or with this paste, because the procedure schema is strict. Until the owner pastes the block, a run stops at the Checklist contract check (`interview.checklist_items` still holds `response_format`) or at the first `completeness_criteria` key, with a `ConfigError` that names the key.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The reflection step merged overlapping criteria: the classifier criteria (1.2, 1.3, 1.4, 1.12) form one property; the memory criteria (1.7 to 1.10, 1.18, 1.19) form one; the Stop_Rule, Uncertain handling, first-unknown choice and "no brief while unknown" (3.2, 4.5, 4.7 to 4.9, 4.12, 5.9) form one; the bound and the at-most-once gate (2.12, 5.4, 5.5, 5.11, 6.9) form one simulation property; system-prompt confinement and trace content (2.18, 9.8) form one.

### Property 1: Provider_Rejection is recognised by structure only

*For any* error value (a plain object, `Error`, `ModelError`, `ModelTimeoutError`, `MaxTokensError` or a non-Error value) with any `cause` chain, including cycles and status fields at any depth with any number value, any message text, and any `StreamObservation`, `isProviderRejection` returns true exactly when a tool was forced, the stream did not complete, no stop reason and no tool use were observed, and some node of the chain has a numeric `status` equal to 400. Replacing every message text with another string never changes the result, and `isProviderRejection` and `isForcedToolChoiceRejection` are never both true.

**Validates: Requirements 1.2, 1.3, 1.4, 1.12**

### Property 2: The Rejected_Pair_Memory is idempotent and isolated per pair

*For any* sequence of `decide()` calls over any set of (vendor, model id) pairs, where each scripted primary outcome is an answer, a Provider_Rejection, the older no-tool-call shape or another provider error, the number of primary `ask` requests sent for a pair after that pair's first Provider_Rejection is zero. The primary requests of every other pair are the same as in a run where that pair never failed. No pair enters the memory without a Provider_Rejection.

**Validates: Requirements 1.7, 1.8, 1.9, 1.10, 1.18, 1.19**

### Property 3: Conversation validation accepts exactly the consistent histories

*For any* list of Interrupt_Rows (any answered and unanswered mix, any options, answers inside and outside the options, any purposes) and any resume answer, `validateConversation` succeeds exactly when every row except the latest is answered, the latest row's answer equals the resume answer (or there are no rows and no resume answer), every option answer is one of its row's options, every free-text answer is a string, every purpose parses, and at most one row is a Clinical_Gate_Question. When it fails, the error names the id of the first offending row.

**Validates: Requirements 2.13, 2.14, 2.15**

### Property 4: Conversation_Record rendering round trip

*For any* valid Conversation_Record, including Request_Text and answers that contain `<`, `>`, `&`, `{{`, `}}`, quotes, newlines and non-ASCII characters, `parseRenderedConversation(renderConversation(record))` returns the same Request_Text, the same `construct_in_use`, and the same ordered questions, options and answers.

**Validates: Requirements 2.10, 2.21**

### Property 5: Creator text stays inside the conversation block

*For any* Conversation_Record whose Request_Text and answers are generated marker strings, every rendered system prompt of the turn contains none of the markers, the call input contains each marker only between the `<conversation_record>` delimiters, and no field of any Trace_Record written in the turn contains a marker.

**Validates: Requirements 2.18, 9.8**

### Property 6: The Stop_Rule exits exactly when every item is known

*For any* Checklist and any map of Known_Decision answers (each `true`, `false` or an `Uncertain` instance), with the gate not needed, `planTurn` returns `build_brief` exactly when every answer is `true`. Otherwise it returns `ask_question` for the first item in Checklist order whose answer is not `true`, or `bound_failure` listing exactly the items whose answer is not `true`. An `Uncertain` answer is never treated as `true`.

**Validates: Requirements 3.2, 4.5, 4.7, 4.8, 4.9, 4.12, 5.9**

### Property 7: The clinical gate is asked exactly for clinical or Uncertain

*For any* Clinical_Classification answer (`clinical`, `non_clinical` or an `Uncertain` instance), any Creator_Role, any Known_Decision map and any Iteration_Count and bound, `planTurn` with no gate row returns `ask_gate` exactly when the answer is `clinical` or Uncertain.

**Validates: Requirements 6.3, 6.4, 6.17**

### Property 8: An interview never exceeds its bound and asks the gate at most once

*For any* Iteration_Bound and any scripted sequence of classification answers, Known_Decision answers and Creator answers (including gate proceed, accept, cancel and revise), a whole interview simulated with `planTurn`, `planRevise`, `iterationCount` and `gateState` asks at most Iteration_Bound Interview_Questions and at most one Clinical_Gate_Question, and it ends in `build_brief` or `bound_failure`.

**Validates: Requirements 2.12, 5.4, 5.5, 5.11, 6.9**

### Property 9: Interview_Brief JSON round trip

*For any* valid Interview_Brief, `interviewBriefSchema.parse(JSON.parse(JSON.stringify(brief)))` deep-equals the brief. *For any* brief with an added unknown key at the top level or inside `checklist` or `clinical`, parsing fails.

**Validates: Requirements 7.2, 7.12**

### Property 10: Every traced structured call writes one record

*For any* scripted structured-call outcome (valid output, schema failure, Attempts_Limit_Stop, thrown provider error) and any call kind, `runTracedStructuredCall` writes exactly one Trace_Record. The record has `answer` `null`, `criterionKey` equal to the call kind, `fallbackUsed` false, and `errorMessage` set exactly when the call failed. The helper returns the parsed value or rethrows the original error.

**Validates: Requirements 9.4, 9.5**

### Property 11: Free-text answers are stored exactly when within the limit

*For any* free-text answer string (including multibyte characters) and any positive limit, `answer_interrupt` stores the answer exactly when `char_length` of the string is at most the limit, and otherwise returns `answer_refused_too_long`, stores nothing and leaves the run `awaiting_input`. This is a pgTAP property loop with a fixed `setseed`.

**Validates: Requirements 8.5, 8.10, 8.14**

## Error Handling

| Condition | Where detected | Result | Retry |
| --- | --- | --- | --- |
| Null `interview.max_iterations`, `interview.completeness_criteria.<id>`, a gate wording key or `interview.revise_request_question` | Config_Loader in `runTurn`, before any model call (except the gate and revise keys, read when needed and before the structured call) | `ConfigError` reason `unset` naming the key; the run ends `failed`, `config_error` | no |
| Checklist ids differ from `BRIEF_CHECKLIST_IDS` | `runTurn` step 1 | `ConfigError` reason `contract` naming `interview.checklist_items` | no |
| Owner wording without its placeholder | copy schema `openTemplate` at load | `ConfigError` reason `invalid_value` naming the key | no |
| Prompt template missing, invalid or version mismatch; Fragment_Template version differs from its parent | Prompt_Registry, `prompts.ts` | `PromptTemplateError` naming the stage | yes, up to `stages.max_attempts` |
| Interrupt_Row inconsistency (2.13 to 2.15), unknown purpose, two gate rows | `validateConversation` | `Error` naming the row id; no model call | yes; it repeats, so the run ends `attempts_exhausted` |
| Provider_Rejection | `decide()` | Fallback_Path; pair remembered; Trace_Record `fallbackUsed: true` | n/a |
| Fallback fails | `decide()` | `DecisionFallbackError` (or `ConfigError` unchanged) | yes (or no for `ConfigError`) |
| Other provider error (timeout, 429, network, a 400 without a forced tool) | `decide()`, `runStructuredCall` | recorded, rethrown unchanged | yes |
| Structured output invalid or Attempts_Limit_Stop | `runStructuredCall` | `StructuredCallError` carrying `limitStructuredOutputAttempts` | yes |
| Trace sink throws | `decide()`, `runTracedStructuredCall` | `TraceWriteError` with the call outcome | yes |
| Bound reached with an item not known | `planTurn` / `planRevise` | `NonRetryableStageFailure`; run `failed` with `interview_incomplete`, `copy_key = pipeline_run.failed_interview_incomplete`, `checklist_items_not_known` | no |
| Stage timeout | orchestrator | existing `StageTimeout` | yes |
| `runs.max_answer_chars` null | `answerInterrupt` | `errors.page_config` with the key; no RPC call | n/a |
| Null limit reaches the RPC | `answer_interrupt` | exception `22004`; nothing stored | n/a |
| Too long or non-string free text | `answer_interrupt` | `answer_refused_too_long` / `answer_refused_invalid_option`; nothing stored | n/a |

Notes:

- Concurrent decisions are awaited with `Promise.allSettled`, so a failing call never leaves another call's Trace_Record unwritten. The thrown error is the first failure in a fixed order (classification, then Checklist order), which keeps the retry message deterministic.
- `stages.max_attempts` counts `failed` attempts per stage slot and Loop_Round (pipeline-skeleton Property 4). All Interview_Turns share slot `interviewer` and Loop_Round 0, so failed attempts add up over the whole interview, not per turn. Requirement 2.20 keeps this behavior unchanged; see "Design choices for owner review", item 5.
- No error path writes an Interview_Brief or text that calls the interview complete (Requirements 5.9, 5.10).

## Testing Strategy

### Tools and conventions

- vitest (`vitest run`) and fast-check 4 (the installed `^4.11.0`; arbitrary names checked against its `.d.ts` before use and recorded in a comment). Every property file sets a fixed, documented `seed`, uses `numRuns` of at least 100 and prints the failing input (`fc.assert(..., { seed, numRuns, verbose: true })`).
- Every property test carries the tag `Feature: interviewer-agent, Property <n>: <title>` and implements one design property in one `fc.assert`.
- Fake_Models (`src/agents/__tests__/fake-model.ts`), `MemorySink` and an in-memory Conversation_Source only. No network call and no real API key in `npm test` (Requirement 11.1). A Provider_Rejection is scripted as `step.error(new ModelError(msg, { cause: { status: 400 } }))` on a forced-tool request; with a Fake_Model the error reaches `decide()` through the same `streamAggregated` wrapper as in step 5 of the evidence table.
- Every config value in a fixture is labeled TEST ONLY and lives in a temp config dir; tests read the committed `app-config/` files only to copy their structure. No test asserts a committed model-config value as `null` or names a vendor or model id (Requirements 1.17, 11.9).
- `resetRejectedPairsForTests()` runs in `beforeEach` of every file that calls `decide()`.

### Property tests

| Property | File |
| --- | --- |
| 1 | `src/agents/__tests__/decide.property.test.ts` (extended; agent-foundation Property 9 is updated, see Documents) |
| 2 | `src/agents/__tests__/rejected-pairs.property.test.ts` |
| 3, 4 | `src/agents/interviewer/__tests__/conversation.property.test.ts` |
| 5 | `src/agents/interviewer/__tests__/confinement.property.test.ts` |
| 6, 7, 8 | `src/agents/interviewer/__tests__/plan.property.test.ts` |
| 9 | `src/agents/interviewer/__tests__/brief-schema.property.test.ts` |
| 10 | `src/agents/__tests__/traced-structured-call.property.test.ts` |
| 11 | `supabase/tests/database/answer_interrupt_length.test.sql` (pgTAP loop, `setseed`) |

### Unit and example tests

- **`decide()`** (`decide.test.ts`, Requirement 11.2): a status 400 in the cause runs the fallback and writes `fallbackUsed: true` with the rejection message and primary usage; a second call for the same pair sends no primary request and writes the skip message; a different pair still sends the forced call; a 400 on a request that forced no tool is rethrown; a failed fallback after a rejection keeps the pair and throws `DecisionFallbackError`; the reset function empties the memory; the fallback receives the configured temperature. The agent-foundation test for Requirement 5.11 (provider error rethrown, no fallback) is replaced by these cases.
- **Smoke** (`smoke-main.test.ts`): a scripted rejection reports decision `fallback`, pair `succeeded` and `EXIT_CODES.allPassed` (Requirement 1.13). The 10.24 case builds its config from explicit TEST ONLY values with every target undecided (Requirement 1.15).
- **Source scans**: `agents-source-scan.test.ts` 12.3 permits vendor key spellings only inside the `VENDOR_KEY_MAP` body of `models/factory.ts`, and still fails on every committed model id anywhere and on a vendor spelling in any other file (Requirement 1.16). New cases: `resetRejectedPairsForTests` is called only from test files; `runStructuredCall` is called under `src/agents/interviewer/` only through `runTracedStructuredCall`; no file under `src/agents/interviewer/` writes `agent_decisions`, `scales` or `validity_tier`; no test or hook file references `live/main.ts`. `pipeline-source-scan.test.ts` gets the real-stage boundary of Decision D11. The existing prompt scans cover the new templates without an allowlist entry (Requirement 11.8).
- **Interviewer** (`src/agents/interviewer/__tests__/interviewer.test.ts`, Requirement 11.3): one question per turn; each Stop_Rule case with an Uncertain answer; null `interview.max_iterations` with no model call; Bound_Failure with the ids and no retry through the orchestrator; Scientist gate (proceed, cancel) and Business gate (accept, revise) including the null wording keys and no Nearby_Construct call when the Business key is null; revise path with null `interview.revise_request_question`; mismatch errors of 2.13 to 2.15 with no model call; the Role_Guidance of each role present and the other absent (3.12); one Trace_Record per model call with the prompt version and the Checklist_Item id as `criterionKey` (9.9); Attempts_Limit_Stop fails the attempt (3.10); the brief holds the clinical record and turn count (6.16); a sink failure ends the turn with `TraceWriteError`; two decision rounds at most per turn (2.20), measured by the order of Fake_Model requests.
- **Stage and pipeline**: the registry test asserts `interviewer` `isStub: false` and the seven others `true` (Requirement 11.5); the import of `stages/interviewer.ts` performs no config read, file read or client creation (spies on the loader, `fs` and `createServiceRoleClient`); the orchestrator passes `purpose` to `openInterrupt`, sets `stageResultId`, passes `output` only for `persistOutput` stages, and maps `NonRetryableStageFailure` without retry; `renderFailureText` renders `pipeline_run.failed_interview_incomplete`. The `orchestrator`, `worker`, `resume-answer`, `registry` and stub-run integration tests replace the registry entry with `stubInterviewerVariant()` (the old one-question stub, kept in `test-variants.ts`) and switch the literature fixtures to a TEST ONLY Interview_Brief (Requirements 7.6, 11.6).
- **Config contract** (`src/lib/config/__tests__/interview-contract.test.ts`, Requirement 11.7): `interview.checklist_items` in the committed file, `BRIEF_CHECKLIST_IDS`, the `checklist` keys of the Brief_Schema and the `completeness_criteria` schema keys agree, with no assertion on wording or numbers; no Checklist id equals a call-kind key or `clinical_classification`; each Fragment_Template's `prompt_versions` value equals its parent's. This test fails until the owner pastes the block of Data Models, so the task that adds it runs after the owner's paste. `committed-text.test.ts` case 3.25 changes from "provisional" to the comment that names Appendix A; `arbitraries.ts` lists the new leaves (`interview.completeness_criteria.*`, `runs.max_answer_chars`).
- **`answerInterrupt`** (`pipeline-run.test.ts`, Requirement 8.13): null limit returns `errors.page_config` and makes no RPC call; the limit read is passed unchanged as `p_max_answer_chars`; `answer_refused_too_long` maps to its copy key with `{limit}`.

### Database tests (pgTAP, local stack)

- `interrupt_purpose.test.sql`: the column exists, is nullable and has type `text`; `open_interrupt` stores the purpose and accepts the call without it; the old 7-argument signature no longer exists; grants and `prosecdef` are unchanged.
- `end_attempt_output.test.sql`: `succeeded` with `p_output` merges `metrics.output` and keeps other metrics keys; `p_output` with another status raises `22023`; the old signature no longer exists; a Creator reads `metrics.output` of an own run and not of another Creator's run.
- `answer_interrupt_length.test.sql` (Requirement 8.12): an answer at the limit, one character over, a non-string answer to a free-text question, a null limit, an option question with a long option, the old signature gone, unchanged refusal codes, and Property 11.
- `answer_interrupt.test.sql`, `worker_rpcs.test.sql`, `pipeline_skeleton_grants.test.sql`, `security_hardening.test.sql` and every other file that calls or lists the old signatures move to the new ones in the same task.

### Live_Interview_Script (owner only)

- `npm run interview:live -- --confirm-billable` runs `tsx --env-file-if-exists=.env.local src/agents/interviewer/live/live-interview.ts`, which imports `./main` (the smoke test's pattern). Without the flag it prints that the run is billable and exits non-zero before any config read (Requirement 11.11).
- It runs the Interviewer in process with real config, `buildStageModel`, the real Prompt_Registry, an in-memory Conversation_Source that mimics `open_interrupt` (appends rows with purpose and `created_at`) and a `MemorySink` (Requirement 11.12). The request is "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder), once as Scientist and once as Business (Requirement 11.10).
- Each question and its options are printed. The owner types an option number or free text. Free text is checked by `checkFreeTextAnswer(text, limit)`, the TypeScript mirror of the RPC rule, with `runs.max_answer_chars` read through the loader. At the end it prints the Interview_Brief or the Bound_Failure ids, then every Trace_Record.
- Every printed line passes through `redactSecrets` with `apiKeySecretsForRedaction()` (Requirement 11.13). A `ConfigError` prints its message and exits non-zero (Requirement 11.14).
- No test, hook or agent starts it (Requirement 11.15); the source-scan case above checks that no test or hook references it.

## Documents

Updated in the same change as the code they describe (Requirement 12):

| Document | Change |
| --- | --- |
| `.kiro/specs/04-interviewer-agent.md` | the top note becomes one line naming `.kiro/specs/interviewer-agent/` as the active spec, to implement from only (12.1, 12.2) |
| `.kiro/steering/strands-agents.md` | the sentence that a provider HTTP error rejecting the forced tool choice is a failed call is replaced by: a Provider_Rejection (status 400 in the error or its cause chain on a forced-tool request) runs the Fallback_Path once per (vendor, model) pair per process, then the forced call is skipped; no message text is read (12.3) |
| `.kiro/specs/agent-foundation/requirements.md` and `design.md` | a note that Requirement 5.11, the Provider_Error part of the Forced_Tool_Choice_Rejection glossary entry, test requirement 11.14 and Property 9's `ModelError` clause are superseded by interviewer-agent Requirement 1 (12.4) |
| `src/agents/README.md` | Rejected_Pair_Memory, the `fallback` smoke outcome after a Provider_Rejection, `npm run interview:live` and its flag (12.5) |
| `.kiro/steering/structure.md` | `interviewer-agent` in the active-spec list; the `src/agents/` row names `src/agents/interviewer/` (12.6) |
| `app-config/README.md` | each new key with its allowed values and no number (12.7) |
| `.kiro/steering/supabase-database.md` | `interrupts.purpose`, the `end_attempt` output parameter and the `answer_interrupt` limit parameter (the steering rule "When a task changes the schema … the same task updates it") |

No task runs a git command; each task ends with the list of files to commit (12.8).

## Design choices for owner review

These choices implement the approved requirements where the text leaves a gap. None changes a decided value. Each can be reversed in the task phase.

1. **Conversation in the user turn (D6, Requirement 2.18).** The "delimited Placeholder for the Conversation_Record" is the `<conversation_record>` block passed as the call input, not a `{{placeholder}}` in the system prompt. Reason: `renderBody` rejects values containing `{{` or `}}`, so a Creator who typed braces would fail every later turn, and Creator text stays out of the system role.
2. **Brief call schema (D8, Requirement 7.1).** The model fills only `constructName` and `checklist` (a `pick` of the Brief_Schema); code fills the Request_Text, role, clinical record and turn count, then validates the full Brief_Schema.
3. **Revise_Turn (Requirements 4.2 and 6.12).** On the turn right after a cancel or revise answer, no Known_Decision is made, because Requirement 6.12 fixes the next question. If the bound is already reached, the Bound_Failure lists `construct_definition` only.
4. **Gate placeholders (Requirements 6.5, 6.6).** `{construct_name}` is the Request_Text unchanged; `{alternative_construct}` is `<name>: <description>` from the Nearby_Construct call.
5. **Attempt counting (Requirement 2.20).** `stages.max_attempts` counts failed attempts over the whole interview, because every turn uses slot `interviewer` in Loop_Round 0. The design keeps this unchanged as Requirement 2.20 says.

## Owner decisions and null keys before a live run

### Owner decisions (unchanged from requirements.md)

| Id | Decision | State |
| --- | --- | --- |
| OD-1 | Provider_Rejection evidence: status 400 in the error or its `cause` chain plus a forced tool name | decided; structured field verified (see "OD-1 evidence"), no stop needed |
| OD-2 | Only Interview_Questions count toward `interview.max_iterations` | decided |
| OD-3 | Bound reached: run `failed` with `interview_incomplete`, no retry | decided |
| OD-4 | Five-item Checklist and Appendix A wording; no `response_format` | decided |
| OD-5 | Uncertain Clinical_Classification counts as `clinical` | decided |
| OD-6 | After a decline, continue with `interview.revise_request_question` | decided |
| OD-7 | `stage_results` model columns null for the Interviewer | decided |
| OD-8 | FR-INT-6 crisis signs | **open**; not built (Requirement 10) |
| OD-9 | No runtime forbidden-phrase check of model-written questions | decided |
| OD-10 | No option cap | decided |

### Null keys and Owner_Wording_Keys to fill before a live run

| Key | File | State | Needed when |
| --- | --- | --- | --- |
| `interview.max_iterations` | `psychometric-procedure.yaml` | exists, `null` | every turn, before any model call |
| `interview.checklist_items` | `psychometric-procedure.yaml` | provisional list still holds `response_format`; owner pastes the five approved ids | every turn |
| `interview.completeness_criteria.<id>` (five keys) | `psychometric-procedure.yaml` | new; owner pastes Appendix A wording after the schema change | every turn |
| `runs.max_answer_chars` | `pipeline-runtime.yaml` | new, `null` | every free-text answer |
| `clinical_warning.scientist.body` | `copy-text.yaml` | exists, `null`; must contain `{construct_name}` | Scientist, clinical construct |
| `clinical_warning.business.redirect_message` | `copy-text.yaml` | exists, `null`; must contain `{construct_name}` and `{alternative_construct}` | Business, clinical construct |
| `interview.revise_request_question` | `copy-text.yaml` | new, `null` | a Creator declines the clinical construct |
| `pipeline_run.answer_refused_too_long` | `copy-text.yaml` | new, `null`; must contain `{limit}` | an over-long free-text answer |
| `pipeline_run.failed_interview_incomplete` | `copy-text.yaml` | new, `null` | a run reaches the Iteration_Bound with an item not known |

Already decided and committed: `stages.interviewer.*`, `structured_output_attempts`, `prompt_versions.interviewer`, the `clinical_warning` button labels, `runs.max_request_chars`, `stages.max_attempts`, `stages.attempt_timeout_seconds`. The seven new `prompt_versions` keys are non-psychometric version strings that the implementation adds.
