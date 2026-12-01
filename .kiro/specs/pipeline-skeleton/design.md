# Design Document

## Overview

The pipeline skeleton is the runnable backbone of the committee pipeline. It carries a pipeline run through the eight stage slots of PRD §6.1 using stub stages that call no model, so each later agent spec replaces exactly one stub and the run-screen spec can poll a real run. This design covers the server-side start and cancel paths, the stage registry and orchestrator, a separate worker process, mid-pipeline questions answered through an RPC, early end, bounded loops back to `item_writer`, stage retries, config-error handling, traceability writes and a read model for the run screen.

Two decisions shape everything below and are settled by the smoke test in this document:

1. **Orchestration is a plain orchestrator, not the Strands Graph.** The Strands TypeScript `Graph` cannot express the pipeline's bounded loop back to `item_writer` with an edge, because its AND-join semantics deadlock any node that has both a forward and a loop-back incoming edge (smoke test scenario (b), FAILED). Its interrupt-resume works but persists only through an SDK snapshot blob the project does not control, which conflicts with the requirement that `Resume_State` hold only declared, non-secret fields readable by the Creator. See "Smoke test evidence" and "Orchestration decision" below. This triggers Requirement 15.6/15.7: the design replaces the PRD §11 Graph decision, and the tasks update the two steering files while the owner updates the PRD.
2. **No value in this spec is a literal.** Every interval, timeout, limit, loop bound, attempt count and request-length cap is a `null` key in a new config file `app-config/pipeline-runtime.yaml`, read through the config loader, which throws `ConfigError` when the key is unset. No number appears in code.

This spec writes no product file yet; it is the plan the tasks implement. The only files created during design are probes under `probe-pipeline-skeleton/`, which the product must not depend on and which the owner deletes after review.

### Scope

In scope: the start/cancel/answer server paths, one new migration, a worker process, the stage registry and stub stages, the orchestrator and the run-state-machine pure function, the runtime config file and schema, new copy keys, the run read model, traceability writes, and the test plan.

Out of scope (unchanged from requirements): any model call, any real agent, any UI page or component, the R service, creating or publishing a scale, writing a report, and setting any config value.

## Architecture

### Component map

```mermaid
flowchart TB
  subgraph Next["Next.js server (authenticated / anon)"]
    MB["Measure_Box / Generate (run-screen spec owns wiring)"]
    SP["Start_Path (server action, admin.ts client)"]
    CP["Cancel_Path (server action, admin.ts client)"]
    RRM["Run_Read_Model (server fn, Session_Client)"]
    AR["answer_interrupt RPC call (Session_Client)"]
  end
  subgraph DB["Supabase (Postgres + RLS + SECURITY DEFINER RPCs)"]
    PR[(pipeline_runs + new cols)]
    SR[(stage_results + new cols)]
    INT[(interrupts)]
    WS[(worker_state side table)]
    AI["answer_interrupt() definer RPC"]
    START["start_run() definer RPC (service_role only)"]
    CLAIM["claim_next_run() definer RPC"]
    SWEEP["sweep_stale_runs() definer RPC"]
    WRPC["worker RPCs: start_attempt, end_attempt, open_interrupt, abandon_run, finish_run, append_config_snapshot (all take p_worker_id)"]
  end
  subgraph Worker["Pipeline worker (plain Node, service_role)"]
    LOOP["poll loop"]
    ORCH["orchestrator (runStages)"]
    REG["Stage_Registry (order + stubs)"]
    RSM["Run_State_Machine (pure fn)"]
    HB["heartbeat ticker"]
  end
  MB --> SP --> START --> PR
  START --> WS
  MB --> CP
  CP --> PR
  CP --> WS
  MB --> RRM --> PR
  AR --> AI --> PR
  LOOP --> SWEEP --> PR
  LOOP --> CLAIM --> PR
  ORCH --> REG
  ORCH --> WRPC
  WRPC --> SR
  WRPC --> INT
  WRPC --> PR
  ORCH --> RSM
  HB --> WS
```

### Processes and trust boundaries

- **Next.js server** runs the Start_Path, Cancel_Path and Run_Read_Model. Start and Cancel use the Service_Role_Client through `src/lib/supabase/admin.ts` (the `server-only` wrapper); the Run_Read_Model uses the Session_Client (`src/lib/supabase/server.ts`) so RLS limits reads to the caller's own runs. No client component imports the Service_Role_Client or `src/lib/supabase/service-role.ts`; a source-scan test enforces this (Requirement 15.4).
- **Worker** is a separate plain-Node process (`npm run worker`), connecting as `service_role` through `createServiceRoleClient` (no `server-only`, so it is usable outside Next.js). It polls, claims, runs stages, writes heartbeats, sweeps stale runs and shuts down on SIGTERM or SIGINT (handled identically).
- **Database** holds the transition-critical logic that must be atomic across rows and processes. supabase-js issues one HTTP request per call and offers no client transaction, so every write that Requirements 2, 5, 6, 7, 9 and 10 call atomic across more than one row is one `SECURITY DEFINER` RPC (`set search_path = ''`, schema-qualified names). The RPCs are: `start_run`, `claim_next_run`, `sweep_stale_runs`, `answer_interrupt`, `start_attempt`, `end_attempt`, `open_interrupt`, `abandon_run`, `finish_run` and `append_config_snapshot`. Every RPC except `answer_interrupt` has EXECUTE granted to `service_role` only and revoked from `public`, `anon` and `authenticated`; `answer_interrupt` is granted to `authenticated` only. See "Write inventory" in Data Models.

### Start_Path and Cancel_Path: server action vs definer RPC

| Path | Choice | Why |
| --- | --- | --- |
| Start_Path | **Server action** using the Service_Role_Client (`admin.ts`) that calls the **`start_run` RPC** | The action verifies the session, reads both limits through the TypeScript config loader and maps refusal codes to copy text; that logic lives in Node. The count-and-insert that must be atomic lives in the RPC (below), which holds no number. |
| Cancel_Path | **Server action** using the Service_Role_Client (`admin.ts`) | Same reason: it chooses between an atomic terminal write (queued/awaiting_input) and recording a Cancel_Request (running) and returns copy-text. |
| Answer path | **`SECURITY DEFINER` RPC `answer_interrupt`** (required by Requirement 6) | The answer is the one write a Creator (`authenticated`) performs directly; it must move the run to `queued` in the same transaction and enforce ownership and option validity. An RPC is the only way to give `authenticated` that one capability after the direct UPDATE grant is revoked. |

The Start_Path takes `creator_id` from the verified session (`supabase.auth.getUser()` on the server), never from request input (Requirement 1.2). The server action reads the session, then calls `start_run` through the Service_Role_Client, so the `creator_id` passed in is the server-verified id. Because `start_run` is executable by `service_role` only, no browser or `authenticated` caller can reach it with another user's id.

**Atomic active-run limit (Requirement 1.7).** A single `INSERT ... SELECT ... WHERE count < limit` is not atomic under READ COMMITTED: two concurrent starts both read the old count before either insert is visible, and both pass. The design therefore uses the `start_run` RPC, which first takes `pg_advisory_xact_lock` keyed on the creator id (so concurrent starts by the same Creator serialize, and the lock is released at transaction end), then counts the Creator's Active_Runs, then inserts. The second start waits for the lock, then sees the first start's committed row.

`start_run(p_creator_id uuid, p_request_text text, p_creator_role text, p_max_active integer, p_max_chars integer) returns jsonb`:

1. Raises an exception if `p_max_active` or `p_max_chars` is null (the action never passes a null, because the config loader throws first; this is a guard against a caller bug, not a default).
2. Trims `p_request_text`; refuses with code `empty` when the trimmed text is empty.
3. Refuses with code `invalid_role` when the role is not `scientist` or `business`.
4. Refuses with code `too_long` when the trimmed length exceeds `p_max_chars`.
5. Takes `pg_advisory_xact_lock` on a key derived from `p_creator_id`.
6. Refuses with code `active_limit` when the count of the Creator's rows in `queued`, `running` or `awaiting_input` is already `p_max_active` or more.
7. Inserts the `pipeline_runs` row (`status = 'queued'`, `request_text` set to the trimmed text) and its `worker_state` row (no worker identity), and returns `{ "run_id": "<uuid>" }`.

A refusal returns `{ "refusal": "<code>" }` and writes nothing. The order puts the cheap input refusals before the lock so a refused start never waits on it. The SQL holds no number: both limits arrive as parameters.

Refusal code to copy key mapping, done in the server action:

| Refusal code | Copy_Key returned |
| --- | --- |
| `empty` | `measure.validation_empty` |
| `invalid_role` | `measure.validation_empty` |
| `too_long` | `pipeline_run.start_refused_too_long` with `{limit}` set to the passed `p_max_chars` |
| `active_limit` | `pipeline_run.start_refused_active_limit` with `{limit}` set to the passed `p_max_active` |
| RPC transport or database error | `pipeline_run.start_error` (the error is logged server-side, never shown) |
| no valid session | refused before the RPC; no row |
| `ConfigError` on either limit | `errors.page_config` with the key filled in; the RPC is not called |

### Orchestration decision (Requirements 15.1, 15.2, 15.6)

The pipeline needs three behaviors: a forward pass through the stage order, a bounded loop back to `item_writer` from a later stage, and a question raised mid-run that is answered later and resumed in any worker. The smoke test exercised both candidates against the pinned SDK on all three.

**Chosen: a plain orchestrator** — a loop over the Stage_Registry list that dispatches each stage, reads its typed `Stage_Outcome`, and drives the next step, with `Resume_State` persisted by the worker as JSON in `pipeline_runs.resume_state`.

Reasons, each backed by the evidence section:

1. **The loop back cannot be an edge in the Graph.** The TS `Graph` uses AND-join semantics: a node runs only when all incoming edges are satisfied. A loop back to `item_writer` gives `item_writer` an incoming edge from a later stage that has not completed on the first pass, so the node never becomes ready (scenario (b): the graph ran only node `a` and stopped). This is the exact anti-pattern recorded in the strands-agents steering file. The Graph can loop only by putting the whole revision cycle inside one node (scenario (b3) passed) or in a nested graph. Both bury the loop counter, the `Loop_Round`, the config reads, the retry policy and the abandon handling inside node internals, which fights Requirement 3 (one Stage_Registry as the single ordered list; each stub swapped 1:1) and Requirement 8 (the worker reads the bound and records `Loop_Round` on every attempt).
2. **Resume_State must be a schema the project owns.** Graph resume works (scenario (c) passed across two processes), but only through a `SessionManager` snapshot written to a storage backend; the snapshot is an SDK-shaped blob carrying each node's full content. The project must store resume data in `pipeline_runs.resume_state`, which the Creator can read through the existing SELECT grant, so it must admit only declared, non-secret fields (design rule RS-1 below). A plain orchestrator lets us define and validate that shape with Zod.
3. **A stage asking a question is a node-raised interrupt, and the `Interrupt` class is type-only in 1.26.0.** Raising an interrupt from inside a node (not a hook) requires returning an `Interrupt` on the node result; the class is exported as a type only (`dist/src/index.d.ts` line 23 `export type { Interrupt }`), so there is no public constructor. Scenario (c') only passed by hand-rolling a plain object with the internal shape, which is fragile across SDK upgrades. The plain orchestrator represents a question as a plain `Stage_Outcome` of kind `ask` and an `interrupts` row — no SDK internal shape.
4. **No model nodes exist in this spec.** The Graph's value is scheduling agent nodes; here every stage is a stub, and the stages are sequential. The plain loop maps one-to-one onto `Stage_Outcome` and costs no SDK coupling for a backbone that must stay simple while eight agent specs grow into it.

Consequence (Requirement 15.6/15.7): the PRD §11 "Orchestration: Strands Graph" decision is replaced for this pipeline by a plain orchestrator. The tasks update `.kiro/steering/tech.md` and `.kiro/steering/strands-agents.md` to record that the pipeline orchestration is a plain worker loop (the Strands SDK is still used by the agent stages for model calls, decision models and any in-stage interview loop), and tell the owner to update the PRD. The tasks edit no file under `notes/`.

### Smoke test evidence (Requirement 15.2)

- **SDK version:** `@strands-agents/sdk` 1.26.0 (confirmed in `node_modules/@strands-agents/sdk/package.json`).
- **Runtime:** Node v26.5.0 (≥ 22); `tsx` 4.23.15 from devDependencies. The repo's `package.json` has no `"type": "module"`, so `tsx` compiles probes to CommonJS; probes wrap top-level `await` in an async IIFE.
- **No model calls:** every probe uses custom `Node` subclasses or plain functions returning fixed `PROBE ONLY` text; no network, no API key.

Commands and results:

| # | Scenario | Command | Result |
| --- | --- | --- | --- |
| a | Graph forward path a→b→c→d | `npx tsx probe-pipeline-skeleton/graph-forward-loop.ts` | **PASS** — `status=COMPLETED order=a>b>c>d` |
| b | Graph loop-back **edge** c→b bounded by a counter | same file | **FAIL** — `status=COMPLETED order=a`; node `b` never ran. AND-join blocks `b` because its incoming edge from `c` is unsatisfied on the first pass. Confirms the steering anti-pattern. |
| b2 | Graph forward with only a counter-gated c→d edge (no loop edge) | same file | Ran `a>b>c` then stopped; gating an edge cannot create a backward loop. |
| b3 | Graph bounded loop **inside one node** | same file | **PASS** — `order=a>b>c>b>c>d`. The only Graph-native way to loop, at the cost of hiding loop control in a node. |
| maxSteps | Graph two-node cycle reachable from a source | same file | `order=a` only; the AND-join prevents the cycle from ever running, so `maxSteps` is not even reached. |
| c | Graph hook interrupt, resume in a **new process** | `... graph-interrupt.ts ask` then `... graph-interrupt.ts resume` | **PASS** — ask: `status=INTERRUPTED ran=a`, interrupt id `multiagent-hook:beforeNodeCall:b:probe-question`, snapshot written by `SessionManager`+`FileStorage`; resume (new pid): `status=COMPLETED ran=b>c>d`. |
| c' | Graph **node-raised** interrupt, resume in a new process | `... graph-node-interrupt.ts ask` then `resume` | **PASS only with a hand-rolled interrupt object** — `Interrupt` is type-only in 1.26.0, so the node returned a plain object shaped like `Interrupt`; ask: `INTERRUPTED ran=a>b`; resume (new pid): `COMPLETED ran=b>c`. Fragile; depends on an internal shape. |
| P1 | Plain orchestrator forward + two bounded loops | `npx tsx probe-pipeline-skeleton/plain-orchestrator.ts forward` | **PASS** — `order=a>b>c>b>c>b>c>d` (loop bound 2). |
| P2 | Plain orchestrator ask, write resume_state JSON, exit | `... plain-orchestrator.ts ask` | **PASS** — `status=awaiting_input order=a>b`, resume state written to a JSON file. |
| P3 | Plain orchestrator resume in a **new process** from the JSON | `... plain-orchestrator.ts resume` | **PASS** — new pid, `status=succeeded order=b>c>d`, earlier stages not rerun. |

SDK members confirmed against the installed 1.26.0 `.d.ts` files (paths relative to `node_modules/@strands-agents/sdk/dist/src/`):

- `Graph`, `GraphOptions`, `GraphConfig` (`maxSteps`, `timeout`, `nodeTimeout`, `maxConcurrency`, `sessionManager`, `sources`) — `multiagent/graph.d.ts`; re-exported from `multiagent/index.d.ts` and the root `index.d.ts` line 92. **There is no `GraphBuilder`** and no `addNode`/`addEdge`; construction is a declarative options object (confirmed, matches steering).
- Edges as `[source, target]` tuples or `{ source, target, handler }` with `EdgeHandler = (state) => boolean | Promise<boolean>` — `multiagent/edge.d.ts`.
- `Node` (abstract, with `handle`), `AgentNode`, `MultiAgentNode`, `NodeResultUpdate` — `multiagent/nodes.d.ts`; `NodeResultUpdate` carries optional `interrupts`.
- `BeforeNodeCallEvent.interrupt({ name, reason })` — `multiagent/events.d.ts` lines 55–85; raised from a hook, returns the response on resume.
- `Status` (`PENDING`/`EXECUTING`/`COMPLETED`/`FAILED`/`CANCELLED`/`INTERRUPTED`), `MultiAgentState`, `MultiAgentResult.interrupts` — `multiagent/state.d.ts`.
- `SessionManager` with `SessionManagerConfig.storage`, `sessionId`, `multiAgentSaveLatestOn`; `restoreSnapshot`/`saveSnapshot` overloads for `Graph` — `session/session-manager.d.ts`; root `index.d.ts` line 78.
- `FileStorage(baseDir)` implementing `SnapshotStorage` — `session/file-storage.d.ts` (marked `@deprecated` in favor of a unified `Storage` such as `LocalFileStorage` from `@strands-agents/sdk/storage`); root `index.d.ts` line 82.
- `InterruptResponseContent` / `{ interruptResponse: { interruptId, response } }` resume input — `types/interrupt.d.ts`; root `index.d.ts` lines 24–25.
- `Interrupt` — `interrupt.d.ts`; **exported as a type only** at root `index.d.ts` line 23, so a node cannot construct one through a public export in 1.26.0.
- `TextBlock(data: string)` — `types/messages.d.ts` line 195; root `index.d.ts` line 28.

The product design depends on none of these except what the agent stages later use for model calls; the orchestration itself uses no SDK member.

### Module layout (proposed, per structure.md)

All paths under `src/pipeline/` are proposed by this design; the structure steering marks `src/pipeline/` as "planned; path assumed until that spec confirms it", and this is that spec.

| Path (proposed) | Holds |
| --- | --- |
| `src/pipeline/worker.ts` | Worker entry: env check, poll loop, heartbeat ticker, SIGTERM/SIGINT handler. The `npm run worker` target. |
| `src/pipeline/orchestrator.ts` | `runStages`: the loop over the Stage_Order that dispatches stages, applies `Stage_Outcome`, retries, loops and persists `Resume_State`. Pure of I/O where possible; takes injected writers. |
| `src/pipeline/state-machine.ts` | `nextStatus(from, event)` — the Run_State_Machine pure function, and the `RunTransition` type. |
| `src/pipeline/registry.ts` | The Stage_Order array and the map from Stage_Name to Stage_Implementation, Stage_Input_Schema and Stage_Output_Schema. |
| `src/pipeline/stages/*.ts` | One stub module per slot (`interviewer.ts`, …, `reporter.ts`), each exporting a Stage_Implementation and its schemas. |
| `src/pipeline/stages/test-variants.ts` | Test-only stub variants that return `end_early`/`loop_back` (Requirement 4.9); imported only by tests. |
| `src/pipeline/resume-state.ts` | The `ResumeState` Zod schema (design rule RS-1) and its parse/serialize helpers. |
| `src/pipeline/outcomes.ts` | The `Stage_Outcome` discriminated union and its Zod schema. |
| `src/pipeline/claim.ts` | TypeScript wrappers over the `claim_next_run`, `sweep_stale_runs` RPCs and the heartbeat write. |
| `src/pipeline/traceability.ts` | The `StageRunners` implementation: typed wrappers over the worker RPCs (`start_attempt`, `end_attempt`, `open_interrupt`, `abandon_run`, `finish_run`, `append_config_snapshot`) through the Service_Role_Client, each mapping the RPC's boolean to `WriteResult`. |
| `src/pipeline/config-snapshot.ts` | The pure function that decides which value entries to append (Config_Snapshot rule CS-1). |
| `src/app/actions/pipeline-run.ts` | `startRun` (session check, limits, `start_run` RPC, refusal mapping), `cancelRun` server actions and the `answerInterrupt` wrapper over the RPC. |
| `src/pipeline/read-model.ts` | `getRunView` — the Run_Read_Model, using the Session_Client. |
| `app-config/pipeline-runtime.yaml` | The runtime config file, all keys `null`. |
| `src/lib/config/schemas/runtime.ts` | The strict Zod schema for the runtime file. |

The Stub_Stage modules and the worker import neither the Model_Factory, Decision_Helper, Structured_Call_Helper, R service client nor any provider SDK subpath (Requirement 4.4, 15.*); a source-scan test enforces it (Requirement 16.12).

## Components and Interfaces

### Run_State_Machine (pure function)

```ts
// src/pipeline/state-machine.ts — proposed
export type RunStatus =
  | "queued" | "running" | "awaiting_input"
  | "succeeded" | "failed" | "cancelled";

export type RunTransition =
  | "claim"            // queued -> running
  | "ask"              // running -> awaiting_input
  | "answer"           // awaiting_input -> queued   (Answer_RPC only)
  | "complete"         // running -> succeeded
  | "fail"             // running -> failed
  | "cancel"           // queued|awaiting_input|running -> cancelled
  | "abandon"          // running -> queued           (clean SIGTERM/SIGINT only)
  | "early_end";       // running -> succeeded

export interface TransitionContext { by: "worker" | "answer_rpc" | "creator"; }

/** Returns the target status, or throws RunTransitionError for a disallowed move. */
export function nextStatus(
  from: RunStatus,
  transition: RunTransition,
  ctx: TransitionContext,
): RunStatus;
```

- Exactly the transitions of Requirement 2.1 are accepted; every terminal status is final; `running → queued` is accepted only for `abandon`; `awaiting_input → queued` is accepted only when `ctx.by === "answer_rpc"`. Every component that writes a status calls this function (Requirement 2.6); the database triggers below are defense in depth, not the primary definition.

### Stage_Outcome and Stage_Implementation

```ts
// src/pipeline/outcomes.ts — proposed
export type StageOutcome =
  | { kind: "completed"; output: unknown }                       // parsed by Stage_Output_Schema
  | { kind: "ask"; question: string; options: string[] | null }  // copy-key-derived text
  | { kind: "end_early"; outcome: EarlyEndOutcome }
  | { kind: "loop_back"; reason: "panel_revision" | "too_few_items" };

export interface StageContext {
  runId: string;
  creatorRole: "scientist" | "business";
  input: unknown;                 // parsed by this stage's Stage_Input_Schema
  answer?: unknown;               // present only on resume after an ask
  resumeState: ResumeState;       // read-only view for the stage
}

export interface StageImplementation {
  readonly name: StageName;
  readonly inputSchema: z.ZodType;
  readonly outputSchema: z.ZodType;
  readonly modelKey: StageModelKey | null;   // persona_simulator for simulation, null for structural_screening and content_panel, else the Stage_Name
  readonly isStub: boolean;                  // required; true for every Stub_Stage, passed to start_attempt as p_is_stub
  run(ctx: StageContext): Promise<StageOutcome>;
}
```

A Stub_Stage returns `{ kind: "completed", output }` where every fixture value carries a `TEST ONLY` label and passes both its own Stage_Output_Schema and the next slot's Stage_Input_Schema. The `interviewer` stub additionally returns `{ kind: "ask", ... }` on its first attempt (Requirement 4.8), using copy keys `pipeline_run.stub_question` and `pipeline_run.stub_question_option_continue`, then `completed` once answered.

### Stage_Registry

```ts
// src/pipeline/registry.ts — proposed
export const STAGE_ORDER = [
  "interviewer", "literature", "item_writer", "language_reviewer",
  "content_panel", "structural_screening", "simulation", "reporter",
] as const;
export type StageName = (typeof STAGE_ORDER)[number];

export const STAGE_REGISTRY: Readonly<Record<StageName, StageImplementation>>;
```

This is the only place in code that lists the order (Requirement 3.2). Replacing a stub changes only that slot's entry and that stage's own module and schemas (Requirement 3.8). The names match the section names of `app-config/psychometric-procedure.yaml` and the `stage_names.*` keys of `app-config/copy-text.yaml`.

### Orchestrator

```ts
// src/pipeline/orchestrator.ts — proposed
/** Result of every worker-side write that changes a running run.
 *  "applied": the write happened. "lost_run": worker_state.worker_id no longer
 *  matched this worker, the RPC changed nothing, and the worker must stop. */
export type WriteResult = "applied" | "lost_run";

export interface StageRunners {
  startAttempt(...): Promise<{ result: "applied"; attemptId: string } | { result: "lost_run" }>;
  endAttempt(...): Promise<WriteResult>;        // ends one attempt; may also write resume_state / current_stage
  openInterrupt(...): Promise<WriteResult>;     // open_interrupt RPC
  abandonRun(...): Promise<WriteResult>;        // abandon_run RPC
  finishRun(...): Promise<WriteResult>;         // finish_run RPC
  appendConfigSnapshot(...): Promise<WriteResult>; // append_config_snapshot RPC
  heartbeat(): Promise<WriteResult>;            // conditional single-row UPDATE
  readCancelRequested(): Promise<boolean>;      // read of worker_state.cancel_requested at a Stage_Boundary
}

/** Advances one claimed run by running stages until it yields the worker (ask),
 *  abandons (SIGTERM/SIGINT), reaches a terminal status, loses the run, or must wait.
 *  Pure control flow; all I/O goes through the injected StageRunners so the loop
 *  is unit-testable. Any "lost_run" result makes it return at once without a
 *  further write. */
export async function runClaimedRun(
  run: ClaimedRun, deps: StageRunners, signal: AbortSignal,
): Promise<void>;
```

The loop reads the next slot from `resume_state.nextStage`, runs it, and applies the outcome:

- `completed` → `endAttempt` as `succeeded` with the updated `Resume_State` (next slot, `current_stage`) in the same RPC; if the slot is `reporter`, `finishRun` with `succeeded` (the RPC ends the attempt and writes the terminal status together); else continue with the next slot.
- `ask` → `openInterrupt`: one RPC ends the attempt as `asked`, inserts the interrupt row, writes `Resume_State` and moves the run to `awaiting_input` (Requirement 6.2, 6.3), then the worker returns (frees itself).
- `end_early` → `finishRun` with attempt status `ended_early`, run status `succeeded` and the Early_End_Outcome in one RPC (Requirement 7).
- `loop_back` → validate the reason and the originating slot (Requirements 8.8, 8.9); check the reason's Loop_Count against its Loop_Bound from config; if under bound, `endAttempt` as `looped_back` with a `Resume_State` that has that Loop_Count and the Loop_Round incremented and `nextStage = item_writer`, passing the Loop_Reason as `p_loop_reason` (one RPC, so the attempt row and the counters never disagree). Resume_State keeps the counters for the orchestrator's bound checks only; the Run_Read_Model does not use them (Requirements 8.11, 14.1, 14.6). If the bound is reached, pass the `loop_back` back to the stage as "bound reached" (Requirement 8.5).
- Any `lost_run` result from any call ends the loop. The worker writes nothing more for that run, stops its heartbeat for it and returns to polling.

Retries, config errors and timeouts are handled around each stage call (see Error Handling).

### Worker

```ts
// src/pipeline/worker.ts — proposed
// npm run worker  ->  "worker": "tsx --env-file-if-exists=.env.local src/pipeline/worker.ts"
//   (development and production for now; the deploy spec may change it)
```

The `--env-file-if-exists` flag needs Node ≥ 22.9.0 (verified with Node v26.5.0 and tsx 4.23.15); variables already set in the environment win over `.env.local`.

The worker identity is `hostname + pid + random suffix`, generated once at process start and passed as `p_worker_id` to every RPC that changes a running run.

- On start: check required env (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`); exit non-zero naming a missing one (Requirement 5.3). Read `worker.heartbeat_interval_seconds` and `worker.heartbeat_timeout_seconds`; if the interval is not strictly less than the timeout, exit with a `ConfigError` naming both keys (Requirement 5.9).
- Poll loop every `worker.poll_interval_seconds`: first call `sweep_stale_runs` (marks stale runs `failed`, or `cancelled` when they carry a Cancel_Request), then `claim_next_run`. If a run is claimed, run it; a heartbeat ticker writes to `worker_state` every `worker.heartbeat_interval_seconds` including mid-stage. The heartbeat is a conditional single-row UPDATE (`where run_id = :run and worker_id = :me`); zero rows updated means the run was lost.
- SIGTERM or SIGINT, handled identically (Windows Ctrl+C sends SIGINT; tests emit the signals in-process): stop claiming; let the current stage finish within `worker.shutdown_grace_seconds` or call `abandon_run` (one RPC that records the attempt `abandoned`, stores `Resume_State`, sets the run back to `queued` with `current_stage` at the abandoned slot and clears the worker identity, Requirement 5.11), then exit.
- Lost run: when any worker RPC or the heartbeat reports `lost_run`, the worker aborts the in-flight stage through its `AbortSignal`, writes nothing for that run, and goes back to polling. This is the case where the sweep marked the run stale while the worker was alive but slow.

### Answer path

The `answerInterrupt` server wrapper calls the `answer_interrupt(p_interrupt_id, p_answer)` RPC through the Session_Client (so the RPC runs with the Creator's identity and `authenticated` EXECUTE). The RPC validates ownership, `awaiting_input`, unanswered, and option membership; stores `answer`/`answered_at`; and moves the run to `queued` in one transaction (Requirement 6.4). All refusal branches return a copy key; the wrapper maps the RPC's result to the Drafted_Chrome_Keys; an RPC or transport error returns `pipeline_run.answer_error`.

### Run_Read_Model

```ts
// src/pipeline/read-model.ts — proposed
export interface RunView {
  status: RunStatus;
  currentStage: StageName | null;
  loopRound: number;
  loopCounts: { panel_revision: number; too_few_items: number };
  isStubRun: boolean;
  stages: Array<{ name: StageName; nameKey: `stage_names.${StageName}`; status: StageAttemptStatus | "not_started"; attempt: number; isStub: boolean }>;
  openQuestion?: { id: string; stage: StageName; question: string; options: string[] | null };
  terminal?: { earlyEnd?: EarlyEndOutcome; failure?: { code: string; copyKey: string; stage: StageName | null; stageNameKey: `stage_names.${StageName}` | null; configFile?: string; configKey?: string } };
}
export async function getRunView(runId: string): Promise<RunView | null>;
```

Each entry of `stages` carries its `nameKey` (`stage_names.<stage>`) next to its Stage_Name, so the run screen shows the same names as the failure text; for `attempts_exhausted` the failure carries `stageNameKey` so the page can fill `{stage}`. It derives `loopRound` (the highest `loop_round` of the run's `stage_results`) and each `loopCounts` entry (the count of `looped_back` rows per `metrics.loop_reason`) from `stage_results` and never reads `resume_state` (Requirements 8.11, 14.1, 14.6). Uses the Session_Client; RLS limits reads to the caller's own runs. Unknown id and another Creator's id return the same empty result (`null`) (Requirement 14.5). It returns no `resume_state`, no `worker_state` data and no `stage_results.error_message` (Requirement 14.6). `anon` cannot call it.

## Data Models

### New migration (one file, `supabase/migrations/<ts>_pipeline_skeleton.sql`)

The migration changes no existing column (adds only). It follows the project conventions: explicit `revoke`/`grant`, RLS enabled on the new table, `SECURITY DEFINER` RPCs with `set search_path = ''` and schema-qualified names, check triggers `SECURITY INVOKER`, roles classified by `current_user`.

**New columns on `public.pipeline_runs`** (Creator-visible through the existing SELECT grant):

- `request_text text` — the Creator's request (Requirement 1.9).
- `early_end_outcome jsonb` — `{ code, stage, basis }`, null unless the run ended early.
- `failure_reason jsonb` — `{ code, copy_key, stage, config_file?, config_key? }`, null unless `failed`. Holds no stack trace and no raw Retryable_Error message (Requirement 9.6).

**New columns on `public.stage_results`:**

- `is_stub boolean not null default false` (Requirement 4.5).
- `loop_round integer not null default 0` with `check (loop_round >= 0)` (Requirement 8.7).
- `check (status in ('running','succeeded','failed','asked','ended_early','looped_back','abandoned','cancelled'))` — the Stage_Attempt_Status set (Requirement 4, Glossary). Named `stage_results_status_check`.

**New side table `public.worker_state`** (one row per run; never granted to `authenticated`/`anon`):

```sql
create table public.worker_state (
  run_id uuid primary key references public.pipeline_runs (id) on delete cascade,
  worker_id text,                       -- claiming worker identity; null when unclaimed
  heartbeat_at timestamptz,
  cancel_requested boolean not null default false,
  claimed_at timestamptz
);
alter table public.worker_state enable row level security;
-- No policy for authenticated/anon; service_role bypasses RLS. No grant to authenticated/anon.
```

RLS enabled with no policy for `authenticated`/`anon` means those roles can neither read nor write it even though `service_role` (which bypasses RLS) can (Requirement 3 OQ-3, 16.7).

**RPCs (all `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names).** Each RPC below has EXECUTE revoked from `public`, `anon` and `authenticated` and granted to `service_role` only, except `answer_interrupt` (granted to `authenticated` only, revoked from `anon` and `public`). Why RPCs: supabase-js calls are separate HTTP requests with no client transaction, so any write that must change several rows together can only be atomic inside one database function.

**Worker guard and the no-op report.** Every worker-side RPC that changes a run in `running` takes `p_worker_id text`. Its first step locks the run's `worker_state` row (`for update`) and checks `worker_id = p_worker_id` and the run's status is `running`. If the check fails, the function changes nothing and returns `false` (a function that also returns data, such as `start_attempt`, returns a null attempt id). The TypeScript wrapper maps `true` to `"applied"` and `false` to `"lost_run"`. The worker treats `"lost_run"` as final for that run: it aborts the stage, writes nothing more and returns to polling. This protects a worker whose run `sweep_stale_runs` already marked `failed` or `cancelled`, or that another worker has since re-claimed, from overwriting the newer state. The sweep clears `worker_state.worker_id`, so the guard fails for the old worker; a re-claim sets a different id.

- `start_run(p_creator_id uuid, p_request_text text, p_creator_role text, p_max_active integer, p_max_chars integer) returns jsonb` — described under Start_Path and Cancel_Path above: input refusals (`empty`, `invalid_role`, `too_long`), then `pg_advisory_xact_lock` on the creator id, then the active count, then the insert of the `pipeline_runs` row and its `worker_state` row. Returns `{ "run_id": ... }` or `{ "refusal": "empty" | "invalid_role" | "too_long" | "active_limit" }`. Takes no worker id (no worker exists yet).
- `claim_next_run(p_worker_id text) returns uuid` — selects one `queued` run `for update skip locked` ordered by `created_at`, sets it `running`, sets `started_at` if null, upserts `worker_state` with the worker id, `heartbeat_at = now()`, `claimed_at = now()`, and returns the run id (or null). `FOR UPDATE SKIP LOCKED` guarantees exactly one worker claims a given run under concurrency (Requirement 5.5, 5.6). If the claimed run carries a Cancel_Request, the worker sets it `cancelled` before any stage (Requirement 10.8); this check is also in the orchestrator's first step.
- `sweep_stale_runs(p_timeout_seconds integer) returns setof uuid` — sets every `running` run whose `worker_state.heartbeat_at` is older than the passed timeout to `failed` with `failure_reason.code = 'stale_heartbeat'`, or `cancelled` when `cancel_requested` is true, and `finished_at = now()`, clearing the worker id. The timeout seconds are passed from config; the SQL holds no number (Requirement 5.8, 12.5). Takes no worker id: it is run by whichever worker polls, and it acts on other workers' stale runs. It writes the Failure_Reason or the cancel and clears the worker identity in one function, and ends any attempt still `running` for that run as `failed` (or `cancelled`) so no `running` attempt row is left behind a Terminal_Status.
- `start_attempt(p_run_id uuid, p_worker_id text, p_stage text, p_attempt integer, p_loop_round integer, p_is_stub boolean) returns uuid` — guarded; inserts the `running` `stage_results` row (Requirement 11.4) and returns its id, or null when the guard fails.
- `end_attempt(p_run_id uuid, p_worker_id text, p_attempt_id uuid, p_status text, p_error_message text, p_resume_state jsonb, p_loop_reason text) returns boolean` — guarded; sets the final Stage_Attempt_Status, `finished_at` and `error_message` on the attempt, and, when `p_resume_state` is not null, writes `resume_state` and `current_stage` on the run in the same transaction. Used for `succeeded` (advance to the next slot), `looped_back` (counters and `nextStage = item_writer`) and `failed` (retry). Never changes `status`. For `p_status = 'looped_back'`, `p_loop_reason` must be `panel_revision` or `too_few_items` and the RPC writes `stage_results.metrics` = `{"loop_reason": "<reason>"}`; for any other status `p_loop_reason` must be null; a violation raises and changes nothing (Requirement 8.11).
- `open_interrupt(p_run_id uuid, p_worker_id text, p_attempt_id uuid, p_stage text, p_question text, p_options jsonb, p_resume_state jsonb) returns boolean` — guarded; in one transaction ends the attempt as `asked`, inserts the `interrupts` row (`target_role` from the run's `creator_role`), writes `resume_state` with `pendingInterruptId`, and moves the run to `awaiting_input` with `current_stage` set, clearing the worker identity. This is the single write Requirement 6.3 needs, so no `awaiting_input` run exists without its open question.
- `abandon_run(p_run_id uuid, p_worker_id text, p_attempt_id uuid, p_resume_state jsonb) returns boolean` — guarded; in one transaction ends the attempt as `abandoned`, writes `resume_state` and `current_stage` (the abandoned slot), moves the run `running → queued`, and clears the worker identity (Requirement 5.11). Sets `pipeline.transition_cause` to `abandon` (transaction-local) before the status update.
- `finish_run(p_run_id uuid, p_worker_id text, p_attempt_id uuid, p_attempt_status text, p_error_message text, p_status text, p_failure_reason jsonb, p_early_end_outcome jsonb) returns boolean` — guarded; in one transaction ends the last attempt (when `p_attempt_id` is not null), writes the terminal `status` (`succeeded`, `failed` or `cancelled`), `finished_at`, and `failure_reason` or `early_end_outcome` (Requirement 11.9), and clears the worker identity. Covers: normal completion after `reporter`, Early_End, ConfigError, attempts exhausted, `unexpected_error`, and a worker-observed cancel at a Stage_Boundary.
- `append_config_snapshot(p_run_id uuid, p_worker_id text, p_hash_entry jsonb, p_value_entries jsonb) returns boolean` — guarded; appends one hash entry (when not null) to `config_snapshot.entries` and appends the given value entries to `config_snapshot.values` by server-side JSON concatenation, so earlier entries are never rewritten (Requirement 11.3). Which value entries to send is decided by the pure function of rule CS-1 below.
- `answer_interrupt(p_interrupt_id uuid, p_answer jsonb) returns jsonb` — EXECUTE granted to `authenticated` only, revoked from `anon`/`public`. Takes the caller's id from `auth.uid()`. Refuses and changes nothing when: the interrupt is unknown or belongs to another Creator's run (same empty result as unknown, Requirement 6.13); the run is not `awaiting_input` or the interrupt is already answered (returns `answer_refused_not_awaiting`, Requirement 6.12); the answer is outside the interrupt's `options` when options are set (returns `answer_refused_invalid_option`, Requirement 6.11). Otherwise stores `answer`/`answered_at` and sets the run `queued` in the same transaction, returning a success marker. Sets `pipeline.transition_cause` to `answer` (transaction-local) before the status update. Returns a machine code the server wrapper maps to a copy key. Takes no worker id: the run is `awaiting_input`, so no worker holds it.

**Privilege and policy changes (Requirement 6.15):**

```sql
revoke update (answer, answered_at) on public.interrupts from authenticated;
drop policy interrupts_answer_own_run on public.interrupts;
```

This makes `answer_interrupt` the only Creator answer path. The existing `interrupts_select_own_run` SELECT policy stays so the run screen can read open questions.

**Status-transition trigger (defense in depth, Requirement 2.2, 2.7, 2.8).** A `SECURITY INVOKER` `before update` trigger on `pipeline_runs` rejects any `status` change outside the Run_State_Machine set, rejects `running → queued` unless the transaction-local setting `pipeline.transition_cause` equals `abandon`, and rejects `awaiting_input → queued` unless it equals `answer`. The trigger reads the setting with `current_setting('pipeline.transition_cause', true)`, so an unset setting reads as null and the transition is rejected.

The setting key `pipeline.transition_cause` is a custom namespaced setting. It is set with `set_config('pipeline.transition_cause', '<cause>', true)`; the third argument `true` makes it local to the current transaction, so it disappears at commit or rollback and cannot leak to a later statement or connection. Only `abandon_run` (value `abandon`) and `answer_interrupt` (value `answer`) call `set_config` for this key, and no other function, server action or worker code sets it. A source-scan test and a pgTAP test enforce this (see Testing Strategy). Because the setting is writable by any session that can run SQL, it is a backstop against bugs in code that goes through the API, not a defense against an attacker with a database connection; the API roles (`anon`, `authenticated`) cannot run arbitrary SQL and have no UPDATE on `pipeline_runs`. The abandon marker is therefore no longer part of `Resume_State`.

The pure `nextStatus` function in code stays the primary definition and is kept alongside the trigger; both stay (owner decision). The trigger classifies by `current_user`, never `auth.role()`.

### Write inventory

Every worker-side or Start/Cancel write, with its form and whether it takes `p_worker_id`:

| Write | Form | Takes `p_worker_id` | Why |
| --- | --- | --- | --- |
| Start a run | RPC `start_run` | no (no worker yet) | Advisory lock, count and two inserts (`pipeline_runs`, `worker_state`) in one transaction |
| Claim a run | RPC `claim_next_run` | yes, as the identity to record (not a guard) | `FOR UPDATE SKIP LOCKED` select, status change and `worker_state` upsert together |
| Heartbeat | single-row conditional UPDATE of `worker_state` (`where run_id = :run and worker_id = :me`) | filter, not RPC parameter | One row; zero rows updated means lost run |
| Stale sweep | RPC `sweep_stale_runs` | no (acts on other workers' runs) | Status, failure reason, worker identity and running attempt change together |
| Attempt start | RPC `start_attempt` | yes (guard) | Insert must not happen for a lost run |
| Attempt end (succeeded, failed retry, looped_back) | RPC `end_attempt` | yes (guard) | Attempt row and `resume_state` / `current_stage` change together |
| Ask | RPC `open_interrupt` | yes (guard) | Attempt, interrupt row, `resume_state` and status together (Requirement 6.3) |
| Abandon | RPC `abandon_run` | yes (guard) | Attempt, `resume_state`, status and worker identity together (Requirement 5.11) |
| Finish (succeeded, early end, failed, worker-observed cancel) | RPC `finish_run` | yes (guard) | Last attempt, terminal status, `finished_at`, outcome and reason together (Requirement 11.9) |
| Config snapshot append | RPC `append_config_snapshot` | yes (guard) | Server-side JSON append, no read-modify-write race |
| Answer an interrupt | RPC `answer_interrupt` | no (no worker holds an `awaiting_input` run) | Answer and status change together; caller is the Creator |
| Cancel of `queued` or `awaiting_input` | single conditional UPDATE of `pipeline_runs` (`set status = 'cancelled', finished_at = now() where id = :id and creator_id = :creator and status in ('queued','awaiting_input')`) | no | One row; zero rows updated means a worker claimed it first, so the Cancel_Path then records a Cancel_Request |
| Cancel request on `running` | single-row UPDATE of `worker_state.cancel_requested` | no | One row; the worker reads it at the next Stage_Boundary |
| Read of `cancel_requested` at a Stage_Boundary | single-row SELECT | no | Read only |

The `awaiting_input` cancel also ends nothing else (the open interrupt stays unanswered as a record). If the conditional UPDATE matches zero rows because the run is `running`, the Cancel_Path performs the Cancel_Request write; if the run is terminal or not owned, it returns `cancel_refused` or the unknown-run result.

### Resume_State schema (design rule RS-1)

**Design rule RS-1 (security):** `Resume_State` holds only data of the Creator's own run and never a secret, an API key, a token, an environment value or another user's data. It lives in `pipeline_runs.resume_state`, which the Creator can read through the existing SELECT grant, so the worker writes only the declared fields below. The schema is a Zod `strictObject` (unknown keys rejected), and the worker validates the object against it before every write and after every read.

```ts
// src/pipeline/resume-state.ts — proposed
export const resumeStateSchema = z.strictObject({
  nextStage: z.enum(STAGE_ORDER),
  loopRound: z.number().int().nonnegative(),
  loopCounts: z.strictObject({
    panel_revision: z.number().int().nonnegative(),
    too_few_items: z.number().int().nonnegative(),
  }),
  stageInput: z.unknown(),          // the next stage's input, itself schema-checked by that stage
  pendingInterruptId: z.string().uuid().nullable(),
  itemWriterInput: z.unknown().nullable(),  // item_writer's input, null until known; lets a loop_back work after a worker restart
});
export type ResumeState = z.infer<typeof resumeStateSchema>;
```

`stageInput` is produced only by a prior stage's `completed` output (itself labeled `TEST ONLY` in this spec) and never contains credentials; the schema admits no field for a secret, and a strict object rejects any extra key, so a future stage cannot smuggle one in without failing validation and the test.

`itemWriterInput` is set by the orchestrator when `item_writer` becomes the next stage (it copies that stage's `stageInput`), is carried unchanged through every later Resume_State, and is the input of the rerun on a `loop_back`. It is the same kind of data as `stageInput` and follows the same no-secret rule. `initialResumeState` sets it to `null`; a `loop_back` with `itemWriterInput` null fails as an invalid loop back.

### Config_Snapshot shape (Requirement 11)

`pipeline_runs.config_snapshot` is a JSON object:

```jsonc
{
  "entries": [                       // append-only hash entries; one at first claim, one per later claim (resume)
    { "at": "<iso8601>", "hashes": { "procedure": "<sha256>", "model": "...", "copy": "...", "runtime": "..." } }
  ],
  "values": [                        // append-only value entries; see rule CS-1
    { "at": "<iso8601>", "key": "stages.max_attempts", "file": "pipeline-runtime.yaml", "value": "<the value read>" }
  ]
}
```

Earlier entries are never changed (Requirement 11.3); a reader can compare consecutive `hashes` objects to see which file changed and when (Requirement 11.11).

**Rule CS-1 (value entries).**

- A value entry is recorded the first time a run reads a key from a file, with the value used.
- A later read of the same key and file in the same run appends a new value entry only when the value read differs from the latest recorded value for that key and file. An identical re-read appends nothing. If a value changes and later changes back, each change is appended (comparison is always against the latest entry for that key, not against any earlier one).
- Only keys read on behalf of a run are recorded: the stage-level and loop keys (`stages.max_attempts`, `stages.attempt_timeout_seconds`, `content_panel.max_revision_rounds`, `rewrite.max_rounds_scientist`, `rewrite.max_rounds_business`, and any key a stage reads). Worker-level keys read outside a run (`worker.poll_interval_seconds`, `worker.heartbeat_interval_seconds`, `worker.heartbeat_timeout_seconds`, `worker.shutdown_grace_seconds`) and the Start_Path keys (`runs.max_active_per_creator`, `runs.max_request_chars`, read before the run exists) are not recorded on any run.
- The decision is a pure function `planValueEntries(recorded, reads)` in `src/pipeline/config-snapshot.ts` that returns the entries to append. At each claim the worker loads the run's recorded `values` into memory as the starting `recorded` list, so the rule holds across an answer, an Abandon and a Worker restart. The worker sends the planned entries (possibly none) to `append_config_snapshot`; the RPC only appends.
- Resume behaviour, stated once: at every claim after the first (after an answer or an Abandon), one new hash entry is appended whether or not any hash changed (this matches Requirement 11.3); value entries are appended only for keys whose value differs from the latest recorded value. A resume therefore adds a value entry only for a value that actually changed since the earlier read, and the hash entries still identify which file changed and when.

### `app-config/pipeline-runtime.yaml` and its schema

A fourth config file, all keys `null` until the owner decides (Requirement 12.1). The config loader gains a fourth file id.

```yaml
# app-config/pipeline-runtime.yaml — created by the tasks, every value null (owner decision)
worker:
  poll_interval_seconds: null        # positive number
  heartbeat_interval_seconds: null   # positive number; must be < heartbeat_timeout_seconds
  heartbeat_timeout_seconds: null    # positive number
  shutdown_grace_seconds: null       # positive number
stages:
  max_attempts: null                 # positive integer
  attempt_timeout_seconds: null      # positive number
runs:
  max_active_per_creator: null       # positive integer
  max_request_chars: null            # positive integer
# graph.* keys are intentionally omitted: the orchestration is a plain worker loop, not the Graph.
```

The `graph.*` keys of Requirement 12.1 are omitted because the design does not adopt the Strands Graph (Requirement 12.1 makes them conditional on that adoption).

**Loader change.** `src/lib/config/files.ts` adds `runtime` to `ConfigFileId` and `CONFIG_FILES` with `fileName: "pipeline-runtime.yaml"` and a new `runtimeSchema`; `src/lib/config/hash.ts` `getConfigHashes` adds the `runtime` hash (Requirement 12.3). The schema is a strict Zod object accepting a Null_Value for every key via `emptyToNull` and rejecting unknown keys (Requirement 12.2). Reading a null key through `get("runtime", ...)` throws `ConfigError` reason `unset` naming the key and file (Requirement 12.4). `app-config/README.md` gains the file and its key ranges (Requirement 12.7). Nothing writes to `psychometric-procedure.yaml` (Requirement 12.8); the config-guard hook already blocks that file.

### New copy keys (`app-config/copy-text.yaml` + `src/lib/config/schemas/copy.ts`)

A new `pipeline_run` section. Drafted_Chrome_Keys get drafted text; Owner_Wording_Keys stay `null`.

| Key | Kind | Placeholder | Draft / state |
| --- | --- | --- | --- |
| `start_refused_active_limit` | Drafted_Chrome | `{limit}` | "The limit of {limit} runs in progress is reached. Wait for one to finish or cancel one, then try again." |
| `start_refused_too_long` | Drafted_Chrome | `{limit}` | "Your description is longer than {limit} characters. Shorten it and try again." |
| `start_error` | Drafted_Chrome | — | "The run could not be started. Please try again." |
| `cancel_confirmed` | Drafted_Chrome | — | "The run is being cancelled." |
| `cancel_refused` | Drafted_Chrome | — | "This run has already ended, so it cannot be cancelled." |
| `answer_refused_invalid_option` | Drafted_Chrome | — | "That answer is not one of the available options. Choose one of the listed options." |
| `answer_refused_not_awaiting` | Drafted_Chrome | — | "This question is no longer waiting for an answer." |
| `answer_error` | Drafted_Chrome | — | "Your answer could not be saved. Please try again." (returned by the answer wrapper on an RPC or transport error; the error is logged server-side) |
| `failed_generic` | Drafted_Chrome | — | "The run stopped because of an unexpected problem. You can start a new run." |
| `failed_stale` | Drafted_Chrome | — | "The run stopped because the background worker stopped responding. You can start a new run." |
| `failed_attempts` | Drafted_Chrome | `{stage}` | "The {stage} step did not finish after repeated tries, so the run stopped. You can start a new run." (`{stage}` is the stage name from `stage_names.<stage>`; see "Stage names" below) |
| `failed_config` | Drafted_Chrome | `{key}` | "The run stopped because a required setting has no value: {key}. The setting must be filled in before a run can continue." |
| `status_queued` | Drafted_Chrome | — | "Waiting to start" |
| `status_running` | Drafted_Chrome | — | "Running" |
| `status_awaiting_input` | Drafted_Chrome | — | "Waiting for your answer" |
| `status_succeeded` | Drafted_Chrome | — | "Ended" |
| `status_failed` | Drafted_Chrome | — | "Stopped because of a problem" |
| `status_cancelled` | Drafted_Chrome | — | "Cancelled" |
| `stub_question` | Drafted_Chrome (owner-approved) | — | "This is a placeholder question from a test stage. Continue the run?" |
| `stub_question_option_continue` | Drafted_Chrome (owner-approved) | — | "Continue" |
| `stub_run_notice` | Owner_Wording | — | `null` |
| `early_end_existing_scale` | Owner_Wording | — | `null` |

Wording notes for the owner: the texts are plain chrome, name no condition or result, and make no claim that anything is validated; `status_succeeded` reads "Ended" because a stub run or an early end also ends `succeeded` and must not read as a finished scale. The failure texts carry no stack trace and no path. `failed_config` interpolates only the key; the Run_Read_Model returns the config file name (no directory) next to it as the separate field `configFile`, so the page can show the key and the file name as Requirement 9.6 requires. The `{stage}` value is the stage name from `stage_names.*`, not the internal Stage_Name.

**Stage name copy keys (new section `stage_names`, separate from `pipeline_run`).** One Drafted_Chrome_Key per Stage_Slot, no placeholder. The existing `labels` section holds honesty labels for results and is not used for stage names and not changed.

| Key | Kind | Placeholder | Draft |
| --- | --- | --- | --- |
| `stage_names.interviewer` | Drafted_Chrome | — | "Interview" |
| `stage_names.literature` | Drafted_Chrome | — | "Literature research" |
| `stage_names.item_writer` | Drafted_Chrome | — | "Item writing" |
| `stage_names.language_reviewer` | Drafted_Chrome | — | "Language review" |
| `stage_names.content_panel` | Drafted_Chrome | — | "LLM content screening" |
| `stage_names.structural_screening` | Drafted_Chrome | — | "Structural semantic screening" |
| `stage_names.simulation` | Drafted_Chrome | — | "Technical rehearsal" |
| `stage_names.reporter` | Drafted_Chrome | — | "Report" |

**Forbidden-list check.** Checked against the `copy-text.test.ts` lists (`FORBIDDEN_PHRASES`, `VALIDATION_PATTERN`, `DIAGNOSTIC_TERMS`, `DIAGNOSIS_PATTERN`; the file has no other list or rule): the old `start_refused_active_limit` draft began "You have", which matches the diagnostic term "you have" (whole-word, case-insensitive), so it was reworded to the text in the table; no other drafted text matches any list (none contains a forbidden phrase, the word "validation", a diagnostic term or the word "diagnosis"; "You can start a new run" does not match "you have"). Change: old "You have reached the limit of {limit} runs in progress. Wait for one to finish or cancel one, then try again." → new "The limit of {limit} runs in progress is reached. Wait for one to finish or cancel one, then try again." The existing `copy-text.test.ts` walks every string value of the parsed `copy-text.yaml`, so the new `pipeline_run` keys are covered automatically once they exist, with no new test needed. The eight `stage_names` texts were checked against the same lists and match none of them (no forbidden phrase, no "validation", no diagnostic term, no "diagnosis"); the existing test covers them once the section exists.

**Stage names.** `failed_attempts` fills `{stage}` with the name read from the copy key `stage_names.<stage>` through the copy helper, never the raw Stage_Name and never from `labels.*` (the `labels` section holds result honesty labels and keeps its own purpose). The Run_Read_Model and the failure rendering resolve `stage_names.<stage>` at read time, so the stored `failure_reason` keeps only the Stage_Name and `copy_key`. Behaviour when a key is null or missing: the keys are Drafted_Chrome_Keys, so `copy-text.yaml` fails validation at load with a `ConfigError` naming the key (for example `stage_names.item_writer`), and `committed-config.test.ts` catches it before deploy. The failure rendering has no null-handling path and no fallback to the raw Stage_Name, any `labels.*` key or a default string. The copy schema adds `stage_names` as a `z.strictObject` with eight keys as `text()` (strings, no placeholder). The keys are exactly the Stage_Names of the Stage_Registry; an example test asserts that the `stage_names` keys equal the `STAGE_ORDER` list, so a new slot cannot be added without a name.

The copy schema adds the section as a `z.strictObject`; `*_limit`/`failed_attempts`/`failed_config` use `template("{limit}")`/`template("{stage}")`/`template("{key}")`; the two Owner_Wording keys use `openText()` (nullable); the rest use `text()`. The Start_Path, Cancel_Path, Answer_RPC wrapper and Run_Read_Model return copy keys or text read through the copy helper, with no inline user text (Requirement 13.4). New texts avoid the forbidden-phrase list of `copy-text.test.ts` (Requirement 13.6).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties use property-based testing because the core of the skeleton is pure control flow: the Run_State_Machine, the orchestrator's stage progression, the loop-bound and retry accounting, and the Resume_State schema are pure functions with large input spaces. The database guarantees (atomic claim, active-run limit, RLS, RPC branches) are not pure functions over inputs. Their sequential behavior, grants and policies are covered by pgTAP tests, and their concurrent behavior (two claims, parallel starts) by the integration test against the local stack, all described in the Testing Strategy, not by the properties below. Properties 7 and 9 test pure models and a pure function only.

Reflection removed three redundancies from the prework. The separate statements "transitions accepted", "terminals final" and "running→queued only on abandon" are one statement about `nextStatus`, merged into the state-machine property. "Loop target is always item_writer" and "loop count never exceeds the bound" are one statement about the loop accounting, merged into the loop-bound property. Resume_State "rejects extra keys" and "round-trips declared fields" are one statement about one strict schema, merged into the Resume_State property.

### Property 1: The state machine accepts exactly the allowed transitions

*For all* run statuses, transitions and transition contexts, `nextStatus` returns the target status given in Requirement 2.1 when the transition is allowed from that status (and, for `answer`, only when the context is the Answer_RPC and, for `abandon`, only as the `running → queued` cause), and throws for every other combination; every terminal status (`succeeded`, `failed`, `cancelled`) yields a throw for every transition.

**Validates: Requirements 2.1, 2.3, 2.7, 2.8**

### Property 2: Stages run in order within a loop round

*For all* finite scripts of stage outcomes in which `item_writer` and the slots before it return `completed`, the orchestrator visits stage slots in `STAGE_ORDER`, and within a single `Loop_Round` it never starts a later slot before an earlier one has produced a `completed` outcome.

**Validates: Requirements 3.1, 3.5**

### Property 3: Loop counts stay within their bounds and always target item_writer

*For all* finite scripts of `loop_back` outcomes with configured loop bounds, each Loop_Reason's Loop_Count never exceeds that reason's Loop_Bound (`panel_revision` bounded by `content_panel.max_revision_rounds`; `too_few_items` bounded by `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business` for the run's Creator_Role), every accepted `loop_back` sets the next slot to `item_writer`, and the Loop_Round recorded on each attempt equals the total number of accepted loops so far.

**Validates: Requirements 8.1, 8.3, 8.4, 8.5, 8.7**

### Property 4: Only failed attempts count toward the attempt limit

*For all* finite sequences of Stage_Attempt outcomes (`failed`, `asked`, `abandoned`) for one slot within one Loop_Round, the number counted toward `stages.max_attempts` equals the number of `failed` outcomes only, and the run is set `failed` with reason `attempts_exhausted` exactly when that count reaches `stages.max_attempts`.

**Validates: Requirements 9.2, 9.3, 9.8**

### Property 5: Resume_State admits only its declared fields

*For all* objects, `resumeStateSchema` parses the object if and only if it contains exactly the declared fields with valid types, so any object carrying an undeclared key (including a would-be secret, token or environment value) is rejected (design rule RS-1); and *for all* valid Resume_State values, serializing then parsing yields an equal value, so an answer, an Abandon or a Worker restart preserves the loop counts.

**Validates: Requirements 6.6, 8.10**

### Property 6: The run view never exposes internal fields

*For all* run states (any status, any stage attempts, with or without an open question or terminal outcome), the `RunView` returned by the Run_Read_Model contains no `resume_state`, no `worker_state` field and no `stage_results.error_message`, and for an unknown run id or a run owned by another Creator it returns the same empty result.

**Validates: Requirements 14.5, 14.6**

### Property 7: At most one worker holds a run, and only the holder's writes apply

*For all* interleavings of claim, sweep, abandon and guarded-write steps by several simulated workers against an in-memory run model whose claim is a compare-and-set from `queued` to `running` and whose guarded writes check the recorded worker id, at most one claim succeeds for a given run, a second claim succeeds only after the run has returned to `queued` (through an Abandon or an answer), and a guarded write by a worker that is not the current holder is a no-op reported as `lost_run` and leaves the model unchanged.

This property checks the model of the protocol, not the database. The real concurrent claim is tested in the integration test.

**Validates: Requirements 5.5, 5.6**

### Property 8: An out-of-options answer is rejected on resume

*For all* answers that are not members of an interrupt's non-empty `options`, the worker's resume-time re-validation rejects the answer, sets the run `failed` with reason `unexpected_error`, and passes no answer to the stage.

**Validates: Requirements 6.10**

### Property 9: Config value entries are recorded once and appended only on change

*For all* sequences of config reads for one run (each a key, a file and a value) and any starting list of recorded value entries, `planValueEntries` returns, for each key and file, an entry for the first read when none is recorded, and a further entry for a later read only when its value differs from the latest recorded or planned value for that key and file; applying the planned entries to the recorded list never changes or removes an earlier entry, and after the planned entries are applied, re-planning a read whose value equals the latest recorded value for its key and file returns no entry; in particular, re-planning the final read of every key returns no entries. A change followed by a change back stays recorded as separate entries (rule CS-1 is unchanged).

**Validates: Requirements 11.2, 11.3**

## Error Handling

The worker distinguishes three error kinds by class, never by message text (Requirement 9.5):

- **ConfigError** (from `src/lib/config/errors.ts`): the run stops immediately with no retry. The worker records the current attempt `failed`, sets the run `failed` with `failure_reason = { code: "config_error", copy_key: "pipeline_run.failed_config", stage, config_file: <file name without directory>, config_key: <key> }` (Requirement 9.4, 9.6). This covers a null `stages.max_attempts`, a null Loop_Bound, a null `runs.*` value, or any null runtime key.
- **Retryable_Error** (any other thrown error): the worker records the attempt `failed` with its message in `stage_results.error_message` (not shown to the Creator), and retries the same slot with `attempt + 1` while the failed count in this Loop_Round is below `stages.max_attempts`; at the bound it sets the run `failed` with `failure_reason.code = "attempts_exhausted"` and `copy_key = "pipeline_run.failed_attempts"` carrying the Stage_Name; the display name is resolved from `stage_names.<stage>` at read time, and a missing or null name follows the `errors.page_config` path described under "Stage names" (Requirement 9.1–9.3).
- **Stage timeout** (`stages.attempt_timeout_seconds`): enforced by an `AbortSignal`; a stage that exceeds it ends the attempt `failed` with a Retryable_Error naming the stage and the key (Requirement 12.6), so it follows the retry path.

Other failure handling:

- **Escaped error** (anything uncaught in a stage or the worker while a run is `running`): the run is set `failed` with `failure_reason.code = "unexpected_error"` before the next run is handled (Requirement 5.13). An invalid `loop_back` (at/before `item_writer`, unknown reason, or `panel_revision` from a non-`content_panel` slot) and an out-of-options answer found on resume both take this path (Requirements 8.8, 8.9, 6.10).
- **Lost run** (a worker RPC or the heartbeat reports `lost_run`): the worker's id no longer matches `worker_state.worker_id`, usually because the sweep marked the run stale while the worker was slow. The RPC has changed nothing. The worker aborts the in-flight stage, writes nothing more for that run (no attempt end, no status), stops its heartbeat for it and returns to polling. It is not a failure of the run and is logged server-side only.
- **Start refusals**: `start_run` returns a refusal code (`empty`, `invalid_role`, `too_long`, `active_limit`), mapped to copy keys in the Start_Path table; an RPC or transport error maps to `pipeline_run.start_error` and is logged, never shown.
- **Crash without Abandon**: the run stays `running` until a later worker's stale sweep marks it `failed` with `stale_heartbeat` (or `cancelled` if a Cancel_Request is present) (Requirement 5.8, 5.14).
- **Config error surfaced to a page**: the existing `surfaceConfigError` helper keeps a ConfigError's message in the server log and rethrows a plain error; the Start_Path returns `errors.page_config` for a null `runs.*` value (Requirement 1.8, 1.13).
- **All user-visible failure text** comes from copy keys; `failure_reason` never carries a stack trace or a raw Retryable_Error message (Requirement 9.6).
- **Fail explicitly** (core-rules): every error path names what is missing and never swallows an error; the config loader's `ConfigError` carries `key`, `reason` and `file`.

## Testing Strategy

Dual approach: fast-check property tests for the pure control flow and schema, vitest example/edge tests for specific branches, pgTAP for every database object, and one integration test for a full stub run on the local Supabase stack. Tests set a fixed documented seed, label every config value `TEST ONLY`, use temporary config directories, and modify no committed file in `app-config/` (Requirement 16.13, testing steering).

### Property tests (fast-check, ≥ 100 iterations each, fixed seed)

Each test is tagged `Feature: pipeline-skeleton, Property {n}: {property text}` and references the design property it implements. fast-check is already a devDependency (`^4.11.0`); property tests are written only for the pure functions above (testing steering: property tests only for pure functions).

| Property | Test focus | Maps to Requirement 16 |
| --- | --- | --- |
| 1 | `nextStatus` accepts exactly Requirement 2.1, terminals final, `running→queued` only on `abandon`, `awaiting_input→queued` only via Answer_RPC context | 16.1 |
| 2, 3 | orchestrator stage order within a Loop_Round and loop-bound accounting with injected outcomes and bounds | 16.2 |
| 4 | retry accounting: only `failed` attempts count toward `stages.max_attempts` | 16.4 |
| 5 | `resumeStateSchema` rejects extra keys and round-trips declared fields | 16.1 support / RS-1 |
| 6 | `RunView` redaction invariant over arbitrary run states | 16 (read model) |
| 7 | in-memory protocol model: at most one holder per run, guarded writes by a non-holder are no-ops (`lost_run`); the real concurrent claim is in the integration test | 16.3 (model part) |
| 8 | resume-time answer re-validation rejects out-of-options answers | 16.11 |
| 9 | `planValueEntries`: values recorded once, appended only on change, never rewritten, idempotent | 11.2, 11.3 support |

### Example and edge tests (vitest)

- Start refusals (server action with a mocked `start_run` result): refusal codes `empty` and `invalid_role` → `measure.validation_empty`; `too_long` → `pipeline_run.start_refused_too_long`; `active_limit` → `pipeline_run.start_refused_active_limit`; RPC error → `pipeline_run.start_error`; no session → refuse, RPC not called; null `runs.*` → `errors.page_config`, RPC not called; both limits passed to the RPC come from the config loader (Requirement 1).
- A `lost_run` result from any `StageRunners` call stops the orchestrator with no further write (injected fakes).
- A source scan confirms `pipeline.transition_cause` is set (`set_config`) only in the migration bodies of `abandon_run` and `answer_interrupt`.
- ConfigError fails the run without retry, with `key` and file name (Requirement 16.11).
- A Retryable_Error retried up to `stages.max_attempts` then `attempts_exhausted` (Requirement 16.11).
- Cancel of each Active_Run status; cancel of a terminal run → `cancel_refused` (Requirement 16.11).
- Early_End finishes `succeeded` with its Early_End_Outcome recorded (Requirement 16.11).
- Invalid `loop_back` slot/reason → `unexpected_error` (Requirements 8.8, 8.9).
- Every entry of `RunView.stages` has a `nameKey` that resolves in `copy-text.yaml`, present for all eight Stage_Slots, and the `stage_names` keys equal `STAGE_ORDER`; an `attempts_exhausted` failure carries `stageNameKey`; a null `stage_names.<stage>` returns `errors.page_config` naming that key.
- Null runtime key read through `get("runtime", ...)` → `ConfigError` unset naming key and file (Requirement 12.4).

### pgTAP tests (`supabase test db`, local stack only)

Run each case as `anon`, Creator A, Creator B and `service_role` with `set local role` plus `set local request.jwt.claims`, inside a rolled-back transaction with synthetic fixtures; property loops call `setseed()` and print failing inputs (supabase-database steering). A pgTAP session is one connection running one transaction, so it cannot run two claims or two starts at the same time. pgTAP therefore covers sequential behavior, grants and the shape of the lock call; true concurrency is tested in the integration test. New files under `supabase/tests/database/`:

- Schema: new columns exist with their defaults; `loop_round >= 0` CHECK rejects a negative value; `stage_results_status_check` rejects a status outside the Stage_Attempt_Status set; `worker_state` cannot be read or written by `authenticated` or `anon`; the status-transition trigger's `prosecdef`/`search_path` asserted (Requirement 16.7, supabase-database schema-test rule).
- Grants: each RPC except `answer_interrupt` has EXECUTE for `service_role` and none for `public`, `anon` and `authenticated`; `answer_interrupt` is executable by `authenticated` only; every RPC is `SECURITY DEFINER` with `search_path` set to empty (`pg_proc.prosecdef`, `proconfig`).
- `start_run` (sequential): returns `empty`, `invalid_role`, `too_long` and `active_limit` refusals with no row written; at the limit exactly, the next start is refused; below it, the run and its `worker_state` row are inserted and the id is returned; a null limit raises. The advisory lock is asserted two ways where feasible: the function body (`pg_proc.prosrc`) contains `pg_advisory_xact_lock`, and after a successful `start_run` call inside the test transaction a row for an advisory lock held by the current backend is visible in `pg_locks` (the lock is held until the transaction ends, so it is observable in the same transaction). If the `pg_locks` check proves unreliable on the local stack, the `prosrc` assertion stays and the owner is told.
- Claim (sequential): `claim_next_run` claims the oldest `queued` run, returns null when none, never returns a run twice in one session, and a Creator cannot insert or update `pipeline_runs` directly (Requirement 16.6).
- Worker guard (sequential): each guarded RPC (`start_attempt`, `end_attempt`, `open_interrupt`, `abandon_run`, `finish_run`, `append_config_snapshot`) called with a `p_worker_id` that does not match `worker_state.worker_id` returns false (or a null attempt id) and changes no row; called with the matching id it applies. After `sweep_stale_runs` marks a run stale, the former worker's calls are no-ops.
- Multi-row writes: `open_interrupt`, `abandon_run` and `finish_run` each change all their rows together (attempt, interrupt, `resume_state`, status, worker identity, outcome or reason); a forced failure inside one (for example an invalid status value) leaves every row unchanged.
- Transition trigger: `running → queued` is rejected for a plain UPDATE and accepted through `abandon_run`; `awaiting_input → queued` is rejected for a plain UPDATE and accepted through `answer_interrupt`; the setting `pipeline.transition_cause` is unset after each call's transaction ends.
- Answer: `answer_interrupt` stores the answer and moves the run to `queued` for the owning Creator; rejects Creator B and `anon`; rejects an answer on a non-`awaiting_input` run and on an answered interrupt; rejects an answer outside set options; `authenticated` has no UPDATE on `interrupts` and `interrupts_answer_own_run` no longer exists (Requirement 16.8).
- Stale sweep: a Stale_Run is marked `failed`; a Stale_Run with a Cancel_Request is marked `cancelled` (Requirement 16.10, via the sweep RPC).

### Integration test (local Supabase stack)

The integration harness loads `.env.local` with `process.loadEnvFile` when the file exists, before reading the variables, and does not overwrite variables already set.

The concurrency guarantees need several database connections at once, so they are tested here against the local stack with parallel requests through the Service_Role_Client (for example `Promise.all` over separate client calls), not in pgTAP:

- **Two concurrent claims, exactly one wins** (Requirement 16.6): seed one `queued` run, issue several `claim_next_run` calls in parallel with different worker ids, and assert exactly one returns the run id and the others return null, and `worker_state.worker_id` equals the winner. Repeated for a fixed documented number of rounds set in the test file (not a config value).
- **Parallel starts never exceed the limit** (Requirement 16.6): with a test-set `p_max_active` (labeled `TEST ONLY`), issue more parallel `start_run` calls for one Creator than the limit allows and assert that exactly the limit succeed, the rest return `active_limit`, and the Creator's Active_Run count equals the limit.
- **Starts by different Creators do not block each other's limit**: parallel starts for two Creators each reach their own limit.

The Stub_Run_Integration_Test (Requirement 16.9) runs a full stub run from start, through the `interviewer` stub's one Stage_Question and its answer via `answer_interrupt`, to `succeeded`. It asserts the Run_Status sequence `queued → running → awaiting_input → queued → running → succeeded`, one `stage_results` row per Stage_Attempt with `is_stub = true`, one answered `interrupts` row, the Config_Hash_Entries of the Config_Snapshot (two entries: first claim and resume), that `values` holds each per-run key once when its value did not change, and that no `scales` row was created. Companion tests (Requirement 16.10): resume in a new worker instance after the answer appends a Config_Hash_Entry and, when a test-config value was changed between claims, one new value entry for only that key; a worker whose run was swept as stale gets `lost_run` on its next write and changes nothing; a Stale_Run is marked `failed`; a Stale_Run with a Cancel_Request is marked `cancelled`; an Abandon returns the run to `queued` and a new worker resumes the abandoned slot without rerunning earlier slots.

### Source-scan test

A source-scan test asserts that no module under the Stub_Stage and worker paths (`src/pipeline/worker.ts`, `src/pipeline/orchestrator.ts`, `src/pipeline/stages/**`, excluding test-variant files only where allowed) imports the Model_Factory, the Decision_Helper, the Structured_Call_Helper or an SDK provider subpath (Requirement 16.12), mirroring the existing `src/agents/__tests__/agents-source-scan.test.ts`. A companion check confirms no client component imports `src/lib/supabase/service-role.ts` or the Service_Role_Client (Requirement 15.4).

### Config and copy tests

The committed-config test parses `app-config/pipeline-runtime.yaml` against `runtimeSchema` (all keys null is valid); the committed-text test parses the new `pipeline_run` copy section; the copy-text forbidden-phrase test covers the new keys (Requirement 13.6). `getConfigHashes` includes the `runtime` hash (Requirement 12.3).

## Owner decisions and open confirmations

### Confirmed by the owner

1. **Orchestration (Requirement 15.6/15.7).** A plain orchestrator replaces the PRD §11 "Orchestration: Strands Graph" decision for this pipeline. The Strands SDK stays for agent stages' model calls, decision models and any in-stage interview loop. The tasks update `.kiro/steering/tech.md` and `.kiro/steering/strands-agents.md`; the owner updates the PRD.
2. **Worker identity.** `worker_state.worker_id` is `hostname + pid + random suffix`, generated at worker start, operational only, never shown to a Creator.
3. **Worker script.** `npm run worker` runs the worker with `tsx` in development and in production for now. The deploy spec may change this.
4. **Both guards stay.** The pure `nextStatus` function and the status-transition trigger are both kept.
5. **Refusal codes accepted.** `start_run` returns `empty`, `invalid_role`, `too_long` and `active_limit`; `empty` and `invalid_role` both map to `measure.validation_empty`, `too_long` to `pipeline_run.start_refused_too_long`, `active_limit` to `pipeline_run.start_refused_active_limit` (Requirement 1.3, 1.4).
6. **Extra RPCs accepted.** `start_attempt`, `end_attempt` and `append_config_snapshot` are added beyond `open_interrupt`, `abandon_run` and `finish_run`, because the worker guard needs every worker write on a running run to check the worker id.
7. **`open_interrupt` clears the worker identity** after the run moves to `awaiting_input`; the worker stops its heartbeat for that run.
8. **Sweep ends running attempts.** `sweep_stale_runs` ends any still-`running` attempt of the swept run as `failed` (or `cancelled`).
9. **`status_succeeded` reads "Ended"**, so a stub run or an early end does not read as a finished scale.
10. **Lock observation in pgTAP.** The `pg_locks` check is dropped if it proves unreliable on the local stack; only the function-body (`pg_proc.prosrc`) assertion for `pg_advisory_xact_lock` then stays.
11. **Stage names.** The `{stage}` placeholder is filled from a new `stage_names` copy section with one Drafted_Chrome key per Stage_Slot (eight keys, texts in the stage name table). The existing `labels` section holds result honesty labels, is not used for stage names and is unchanged. A null or missing `stage_names.<stage>` raises a ConfigError naming the key, with no fallback; the Creator-facing path returns `errors.page_config` with the key filled in. This replaces the earlier plan to add stage keys under `labels`.
12. **`p_loop_reason` on `end_attempt`.** `end_attempt` takes `p_loop_reason` as its last parameter and records it in `stage_results.metrics.loop_reason` for `looped_back` attempts (Requirement 8.11).
13. **Integration tests assert only on their own rows.** Each integration test asserts only on rows it created.

### Still to confirm

1. **Drafted copy wording.** The English text of every other Drafted_Chrome_Key is in the copy table above for review (`start_refused_active_limit` was reworded to pass the `copy-text.test.ts` diagnostic-term list); `stub_run_notice` and `early_end_existing_scale` stay `null` (Owner_Wording). The eight `stage_names` texts are listed in the stage name table and are open to the same review. Confirm or reword.

### Differences from requirements.md wording (the owner may update requirements)

- **Requirement 11.2 (config values on the Config_Snapshot).** The requirement says the worker adds the key, file and value each time a stage or the worker reads a config value for a run. The design (rule CS-1) records each key and file once per run and appends a new value entry only when a later read returns a different value; worker-level keys read outside a run and the Start_Path keys (`runs.*`) are not recorded on any run. Hash entries at each resume (Requirement 11.3) are unchanged.
- **Requirement 1 (Start_Path form).** The glossary allows an RPC or a server action. The design uses both: a server action that calls the `start_run` RPC, executable by `service_role` only.
- **Requirement 2.7 and 2.8 (recognizing an Abandon or an answer).** The requirements do not name how the trigger recognizes these. The design uses the transaction-local setting `pipeline.transition_cause`, set only by `abandon_run` and `answer_interrupt`; `Resume_State` holds no abandon field.
- **Requirements 5.11, 6.3 and 7.4 (atomic writes).** The design implements them as single RPCs (`abandon_run`, `open_interrupt`, `finish_run`); the requirements say "in one transaction" or "together" without naming RPCs.
- **Requirements 16.5 and 16.6 (concurrency tests).** The requirements put the concurrent claim and concurrent start tests under pgTAP. A pgTAP session cannot run two claims or starts at the same time, so the design tests them in the integration test with parallel requests, and keeps pgTAP for sequential behavior, grants and the lock call.
