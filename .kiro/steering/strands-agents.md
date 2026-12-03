---
inclusion: fileMatch
fileMatchPattern: ["src/agents/**", "src/pipeline/**"]
---

# Strands Agents TypeScript SDK

Patterns for agent stages (`src/agents/`). Pipeline orchestration in `src/pipeline/` is a plain worker loop, not a Strands Graph (see "Pipeline orchestration" below). The SDK is `@strands-agents/sdk` (TypeScript, not the Python SDK); the version is pinned in `package.json`.

**API checked against the SDK 1.26.0 type definitions (the published `.d.ts` files). Recheck every signature with Context7 or the published `.d.ts` files after an upgrade, and before using any member not shown here.** Python examples in the Strands docs (`GraphBuilder`, `add_edge`, `event.interrupt("name", reason=...)`) do not apply.

## Models: always explicit, built from config

**Rule:** every `Agent` and every `LLMDecisionModel` gets an explicit `Model` instance built from the stage's entry in `app-config/model-config.yaml` (vendor, model, temperature, max tokens, timeout). Build models in one factory; never construct a provider model inline in an agent.

**Why:** `LLMDecisionModel` defaults to a Bedrock model when no model is passed, so an omitted model silently picks a provider the owner has not chosen. One factory also gives one place to record the model id and parameters for traceability.

Provider classes live in subpath exports (`@strands-agents/sdk/models/openai`, `/anthropic`, `/google`, `/vercel`, `/bedrock`). The model factory supports exactly the vendors listed in `app-config/model-config.yaml`, one provider subpath per vendor. The model factory module (one file) may import provider classes from their SDK subpaths and map a vendor key to its class; model ids are never in code, including in the factory. The second SDK import site is `src/lib/embeddings/providers.ts` (one file), which may import the vendor SDKs for embeddings under the same rule: vendor keys map to classes there, and no vendor or model name or model id appears in code.

- `GoogleModel` ignores the common `temperature` and `maxTokens` options; the factory passes them through `params` (`temperature`, `maxOutputTokens`).
- The model factory passes the configured temperature unchanged for every vendor and model. When a provider rejects that temperature for a model, the call fails, and `npm run smoke:models` reports the failure; the owner then chooses another temperature or model.

## Imports

Verified in the 1.26.0 `.d.ts` files:

```ts
import {
  Agent,
  Graph,
  LLMDecisionModel,
  SessionManager,
  StructuredOutputError,
  Uncertain,
} from "@strands-agents/sdk";
import {
  BeforeNodeCallEvent,
  MultiAgentNode,
  Status,
} from "@strands-agents/sdk/multiagent";
```

`BeforeNodeCallEvent`, `Status` and `MultiAgentNode` are exported only from `@strands-agents/sdk/multiagent`, not from the package root.

## Decision models (closed-choice judgements)

Use for interview checklist items, language flags, panel ratings and persona answers.

```ts
import { LLMDecisionModel, Uncertain } from "@strands-agents/sdk";

// Normally ask through the Decision_Helper (src/agents/decision/decide.ts);
// this shows the underlying SDK call.
const built = buildModel("language_reviewer");
const dm = new LLMDecisionModel({
  model: built.model,
  systemPrompt,
});

const result = await dm.ask(itemContext, {
  doubleBarreled: {
    question: "Does this item ask about more than one idea?",
    choices: ["yes", "no"],
  },
});

const answer = result.answers.doubleBarreled; // "yes" | "no" | Uncertain
if (answer instanceof Uncertain) {
  /* record as Uncertain; never coerce */
}

log({
  vendor: built.vendor,
  modelId: built.modelId,
  latencyMs: result.metadata.latencyMs,
  usage: result.usage,
  answer,
});
```

- **One criterion per question.** Prefer one `ask` call per criterion; a question map with several keys still shares one model call.
- `choices` is `'boolean'` or a tuple of strings. `Uncertain` is added automatically unless `uncertainty: false`.
- **`Uncertain` is a class.** Check it with `instanceof Uncertain`; it can carry a `reason`.
- `LLMDecisionModel` returns no confidence or probabilities (`metadata.confidence` / `probabilities` stay empty). Do not invent a confidence.
- In SDK 1.26.0 `LLMDecisionModel` sets neither `metadata.modelId` nor `metadata.providerName`; take vendor and model id from the Built_Model.
- The `AnthropicModel`, `OpenAIModel` and `GoogleModel` classes have no strict tool mode in SDK 1.26.0, so there is nothing to enable. The Fallback_Path applies only to a Forced_Tool_Choice_Rejection, recognised by error class and response shape (the provider completed its reply without calling the forced tool). A Provider_Rejection also runs the Fallback_Path: status 400 in a status field of the thrown error or of an error in its `cause` chain, on a request that forced a tool, runs the Fallback_Path once per vendor and model pair per process, and later calls for that pair skip the forced call. No error message text is read. Any other provider HTTP error is a failed call: the Trace_Record records it and `npm run smoke:models` reports it.

## Structured output (Zod)

```ts
const agent = new Agent({
  model: buildModel("literature"),
  structuredOutputSchema: ConstructFrameworkSchema,
});
const result = await agent.invoke(task);
const framework = ConstructFrameworkSchema.parse(result.structuredOutput);
```

- Validate before passing output to the next stage. In SDK 1.26.0 `StructuredOutputError` is thrown only when the forced retry returns text that does not parse against the schema and no attempts limit is set. With `limits.structuredOutputAttempts` set, the call returns an `AgentResult` with `stopReason` `'limitStructuredOutputAttempts'` and no `structuredOutput`; treat that as a failed call.
- Without `limits.structuredOutputAttempts`, an `Agent` structured-output call in SDK 1.26.0 retries without bound when the model keeps calling the structured-output tool with invalid input. This project passes `structured_output_attempts` from `app-config/model-config.yaml` as that limit, through the Structured_Call_Helper (`src/agents/structured/structured-call.ts`); a `null` value stops the call with `ConfigError`.
- A provider response can rarely end with stop reason `toolUse` and no tool block, which makes the SDK throw "Model indicated toolUse but no tool use blocks found in message". The Structured_Call_Helper detects it by stream shape only (stream completed, stop reason `toolUse`, zero `toolUseStart` events seen by `RecordingModel`), never by message text. It counts as one failed attempt toward `structured_output_attempts`, is retried within that bound, and ends with the existing attempts-limit `StructuredCallError` when the bound is reached. Any other error is not retried. Each retry is recorded in the Trace_Record with an `errorMessage` naming the missing tool block. Details: `src/agents/README.md`.
- Pass only the parsed data forward. An open issue reports graph nodes with structured output forwarding raw tool-use blocks to the next node; until the graph spec has verified the behavior, never rely on a node's raw content as the next node's input.

## Tool-using structured output (Tool_Loop_Helper)

`runToolLoopStructuredCall` in `src/agents/structured/tool-loop-call.ts` runs one `Agent` loop with tools and a Zod output schema. The Literature research loop uses it; an agent stage never builds this loop by hand.

- **Bound:** the caller passes `limits.turns` (from `literature.max_iterations`). One turn is one model request. The helper also passes `structured_output_attempts`, read first; a `null` throws `ConfigError` before any `Agent` or request exists. When the turn limit ends the loop with no structured output, the helper returns `kind: "turn_limit"`; the stage treats it as incomplete research, never as success.
- **Tools:** each tool is a `FunctionTool`. Validate the arguments inside the callback with Zod, so an invalid call still produces one Tool_Call_Record. Tools run one at a time (`toolExecutor: "sequential"`), because they share the Rate_Limiter and the Research_Store sequence numbers.
- **Fatal latch:** a thrown tool callback becomes an error tool result for the model, not an exception, so a store or trace-sink failure would be hidden. A callback catches such a failure, trips the `FatalLatch` and returns a short error result. The latch cancels the agent, and the helper rethrows the latched error.
- **Per-request hook:** `TracingLoopModel` wraps the model and awaits `onModelRequest` after every request, so each request is traced before the next one starts.
- **`Agent` construction:** only `structured/structured-call.ts` and `structured/tool-loop-call.ts` may construct an `Agent`. A stage calls a helper.

## Call kinds, per-flag decisions and the limiter (item-pool)

- **Call kinds:** `runTracedStructuredCall` takes a `callKind` (`StructuredCallKind` in `src/agents/structured/traced-structured-call.ts`). The item stages add `item_generation` and `item_revision` (Item_Writer) and `language_trigger` (the quote of a raised flag). The kind is written to the Trace_Record as `criterionKey`. Every call also sets the call context (run, stage, item, indicator).
- **One `decide()` per flag:** the Language_Reviewer asks one closed-choice decision per decision key through `decide()`, with `Criterion.key` equal to the key. The flag registry (`src/agents/language-reviewer/flags.ts`) is the only file in `src/` that names flags. Each key has its own `language_flag_<key>` template; the active set comes from `language_review.active_flags` in config. A raised flag then gets one `language_trigger` structured call that quotes the item text. `Uncertain` is stored as uncertain and handled by `language_review.uncertain_defect_rule`.
- **Limiter:** per-item tasks and the dimension and scale flags run through `runLimited` (`src/agents/language-reviewer/limit.ts`), capped by `decisions.max_concurrent` in `pipeline-runtime.yaml`. The cap is read before the first call; a `null` stops the stage with `ConfigError`.
- **Untrusted text:** item, brief and report text reaches a prompt only through `renderPoolBlock` (`src/agents/pool/data-block.ts`), as data.

## Content panel calls (content-panel)

- **Judge calls go through `decide()`.** The content panel (`src/agents/content-panel/`) asks one closed-choice decision per Judge, item and criterion: one relevance call per item, and with `distinctiveness_mode: record` one call per comparison target. Models come from the model factory (`buildModel` with the Judge id); the Judges are configured in `model-config.yaml`, from at least two vendors. `Uncertain` is stored as `uncertain`, never coerced into an option.
- **No hand-built `Agent` in the panel.** The panel calls no structured-output helper of its own and constructs no `Agent`.
- **`content_panel` is a real stage.** The adapter in `src/pipeline/stages/content_panel.ts` replaces the stub. Tests that need a stub use `stubContentPanelVariant()` in `test-variants.ts`. The attempt timeout is `stages.content_panel_attempt_timeout_seconds`.
- **Loop bound:** the panel returns no `loop_back` of any reason while `ctx.boundReached` is set; it drops failing items instead.
- **Item text** reaches a prompt only through `renderPanelBlock` (`src/agents/content-panel/data-block.ts`), as data.
- **Live script:** `npm run panel:live -- --confirm-billable`; only the owner runs it.

## Pipeline orchestration and mid-pipeline questions

**Decision:** the pipeline is a plain orchestrator in `src/pipeline/`: a worker loop over the stage registry that reads each stage's typed `Stage_Outcome`. It does not use the Strands `Graph`. Evidence: "Smoke test evidence" in `.kiro/specs/pipeline-skeleton/design.md`.

- **Questions to the creator:** a stage returns a `Stage_Outcome` of kind `ask`. The worker writes an `interrupts` row; the creator's answer arrives through the `answer_interrupt` RPC and the run resumes from `pipeline_runs.resume_state`.
- **No SDK interrupt for the pipeline.** Do not call `event.interrupt(...)` or `context.interrupt(...)` to ask the creator a question, and do not return a hand-built `Interrupt` object from a node. `Interrupt` is exported as a type only in SDK 1.26.0, so there is no public constructor.
- **No `SessionManager` for pipeline resume.** Resume data is a project-owned, validated JSON shape with declared, non-secret fields, not an SDK snapshot.
- The question text comes from `src/agents/prompts/` or `app-config/copy-text.yaml`, adapted to the creator's role.
- Log every question and answer (`interrupts` table) for traceability.
- The Strands SDK stays in use inside agent stages: model calls, decision models, structured output and an in-stage interview loop.

### Background: the AND-join anti-pattern

The TypeScript `Graph` uses **AND semantics**: a node runs only when **all** of its incoming edges are satisfied (the Python SDK uses OR). A node with both a forward edge and a loop-back edge never becomes ready on the first pass, because the loop-back source has not completed yet.

```ts
// Anti-pattern: item_writer waits for content_panel, which waits for item_writer
edges: [
  ["literature", "item_writer"],
  ["item_writer", "language_review"],
  ["language_review", "content_panel"],
  { source: "content_panel", target: "item_writer", handler: needsRevision }, // blocks item_writer forever
];
```

Smoke-test result (SDK 1.26.0): with a loop-back edge the graph ran only the first node, and the loop-back target never ran. A bounded loop worked only inside a single node, which hides the loop counter and config reads in node internals. The plain orchestrator keeps the bounded revision loop in the worker, which reads the bound from config and records the loop round on every attempt.

Parallel branches that converge also wait for all branches, so a merge node must expect every input. This matters only if a Graph is used somewhere else.

## Agent loops

Only the Interviewer and Literature research loop. Both loops are bounded by config. When the bound is reached without completion, stop with an actionable error for human review; never declare the task complete.

## Traceability

For every agent call and decision, log model id and version, provider, temperature and sampling parameters, prompt version (from `model-config.yaml`), decision, rationale when the agent decided without asking, timestamp, and context (run, stage, item, indicator). See `core-rules.md`.

## Anti-patterns

- `LLMDecisionModel.ask({ model, prompt, options })`: there is no static `ask`. Construct an instance and call `dm.ask(input, questions)`.
- `options: [..., "Uncertain"]` or `answer === "Uncertain"`: use the `Uncertain` class.
- `decision.choice` / `decision.rationale`: answers are in `result.answers.<key>`; there is no rationale field.
- `import { interrupt } from "@strands-agents/sdk"`: raise interrupts from hooks or tools.
- `import { BeforeNodeCallEvent, Status, MultiAgentNode } from "@strands-agents/sdk"`: these three are not exported from the package root; import them from `"@strands-agents/sdk/multiagent"`.
- `new GraphBuilder()`, `add_edge(...)`: Python-only patterns.
- One prompt that rates every language flag or criterion at once.
- A hardcoded model id or vendor name anywhere in code, prompts or comments.
- A threshold or loop limit written as a literal in an agent or a prompt.
