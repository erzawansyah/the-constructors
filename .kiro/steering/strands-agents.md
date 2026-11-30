---
inclusion: fileMatch
fileMatchPattern: ["src/agents/**", "src/pipeline/**"]
---

# Strands Agents TypeScript SDK

Patterns for agent stages (`src/agents/`) and the pipeline graph and worker (`src/pipeline/`). The SDK is `@strands-agents/sdk` (TypeScript, not the Python SDK); the version is pinned in `package.json`.

**API checked against the SDK 1.26.0 type definitions (the published `.d.ts` files). Recheck every signature with Context7 or the published `.d.ts` files after an upgrade, and before using any member not shown here.** Python examples in the Strands docs (`GraphBuilder`, `add_edge`, `event.interrupt("name", reason=...)`) do not apply.

## Models: always explicit, built from config

**Rule:** every `Agent` and every `LLMDecisionModel` gets an explicit `Model` instance built from the stage's entry in `app-config/model-config.yaml` (vendor, model, temperature, max tokens, timeout). Build models in one factory; never construct a provider model inline in an agent.

**Why:** `LLMDecisionModel` defaults to a Bedrock model when no model is passed, so an omitted model silently picks a provider the owner has not chosen. One factory also gives one place to record the model id and parameters for traceability.

Provider classes live in subpath exports (`@strands-agents/sdk/models/openai`, `/anthropic`, `/google`, `/vercel`, `/bedrock`). The model factory supports exactly the vendors listed in `app-config/model-config.yaml`, one provider subpath per vendor. The model factory module (one file) may import provider classes from their SDK subpaths and map a vendor key to its class; model ids are never in code, including in the factory.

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
- The `AnthropicModel`, `OpenAIModel` and `GoogleModel` classes have no strict tool mode in SDK 1.26.0, so there is nothing to enable. The Fallback_Path applies only to a Forced_Tool_Choice_Rejection, recognised by error class and response shape (the provider completed its reply without calling the forced tool). A provider HTTP error that rejects the forced tool choice is a failed call: the Trace_Record records it and `npm run smoke:models` reports it. The owner chooses models that honor the forced tool choice.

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
- Pass only the parsed data forward. An open issue reports graph nodes with structured output forwarding raw tool-use blocks to the next node; until the graph spec has verified the behavior, never rely on a node's raw content as the next node's input.

## Interrupts (mid-pipeline questions)

There is no exported `interrupt()` function. Interrupts are raised from an interruptible hook event or a tool:

- In a graph: a `BeforeNodeCallEvent` hook calls `event.interrupt({ name, reason })` before a node runs.
- In an agent: a tool calls `context.interrupt({ name, reason })` (`ToolContext`), or a `BeforeToolCallEvent` / `BeforeToolsEvent` hook does.

```ts
graph.addHook(BeforeNodeCallEvent, (event) => {
  if (event.nodeId !== "item_writer") return;
  const choice = event.interrupt<string>({
    name: "theory-choice",
    reason: questionForRole,
  });
  // runs again on resume; `choice` is the creator's answer
});

let result = await graph.invoke(task);
while (result.status === Status.INTERRUPTED) {
  const responses = [];
  for (const i of result.interrupts ?? []) {
    responses.push({
      interruptResponse: { interruptId: i.id, response: await askCreator(i) },
    });
  }
  result = await graph.invoke(responses);
}
```

- The question text comes from `src/agents/prompts/` or `app-config/copy-text.yaml`, adapted to the creator's role.
- The pipeline runs in a background worker; persist interrupt state with a `SessionManager` so the creator can answer later.
- Log every interrupt and its response (`interrupts` table) for traceability.

## Graph

```ts
const graph = new Graph({
  nodes: [interviewer, literature, itemWriter /* ... */],
  edges: [
    ["interviewer", "literature"],
    { source: "panel", target: "report", handler: panelAccepted },
  ],
  maxSteps: graphLimits.maxSteps, // read from config; the graph spec chooses the keys
  timeout: graphLimits.timeoutMs,
});
```

- Edges are `[source, target]` tuples or `{ source, target, handler }`; `handler(state)` returns whether the edge is satisfied.
- `maxSteps`, `timeout` and `nodeTimeout` default to unlimited. Always set them from config.
- A failed node yields a `FAILED` node result and parallel paths continue; exceeding `maxSteps` or `timeout` throws.
- Agent nodes are stateless by default (snapshot and restore on each run).

### Anti-pattern for the graph spec: loop-back edges under AND-join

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

Options for the graph spec to choose from, each to be verified with a small smoke-test graph before adopting it:

- run the bounded revision loop inside a single node (a custom node or agent that loops up to the configured limit);
- wrap the revision cycle in a nested `Graph` used as a `MultiAgentNode`;
- add a separate revision node so the first-pass writer has only forward incoming edges.

Parallel branches that converge also wait for all branches, so a merge node must expect every input.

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
