# Implementation Plan: run-screen

> Note: the Stage_List / StageList parts of this spec are superseded by the visual-committee spec (CommitteeBench, FloorCard, MinutesList). `run_page.succeeded_body` will be removed by report-and-review task 9.5.

## Overview

The run screen is built in TypeScript (Next.js 16 App Router, React 19, Tailwind v4, shadcn/ui, `@supabase/ssr`, vitest, fast-check). It adds no migration, so no task runs `npx supabase db reset` and pgTAP is run only at checkpoints to confirm nothing changed. The order follows the design:

1. Config and copy: the `ui.poll_interval_seconds` key (`null`), the retirement of `/generate` together with the `pipeline_pending` section, and the approved run-screen copy keys.
2. The pure, client-safe modules (`view.ts`, `answer.ts`), the server-only date formatter and the `requestText` field of the Run_Read_Model.
3. The server-only projection `project.ts` and its properties.
4. The poll loop and its hook. Checkpoint 1.
5. The Pending_Request store, the sign-out control, `generateRun`, the Landing_Page and Measure_Box wiring, the proxy change and the steering update. Checkpoint 2.
6. The run-screen components, the Run_Page with its segment `error.tsx`, the poll Route Handler, the Dashboard Run_List, the client-boundary extension and the gallery samples. Checkpoint 3.
7. The manual checks and the owner handover report.

Every task cites the requirement clauses it implements. Design sections are referenced by their headings in `design.md`.

Rules for every task:

- Steering applies: `core-rules`, `tech`, `structure`, `testing`, `app-config`, `user-facing-copy`, `ui-components`, `supabase-database`.
- Never run `git add`, `git commit` or `git push`. Every task report lists the files to commit. Never edit anything in `notes/`. Change no file under `.kiro/specs/ui-shell/` or `.kiro/specs/pipeline-skeleton/`.
- Invent no numeric value. Every key in `app-config/pipeline-runtime.yaml` stays `null`, including the new `ui.poll_interval_seconds`; no task writes a value into it. Never change `app-config/psychometric-procedure.yaml`.
- `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` stay `null` in `app-config/copy-text.yaml` in every task. The owner writes `stub_run_notice` personally. Add no Owner_Wording_Key.
- Approved Drafted_Chrome_Key texts are committed exactly as in the design table "Copy keys (Requirement 12)", character for character.
- No `??`, `||` or default-parameter fallback for any config or copy value, and no numeric literal standing in for one. The poll interval reaches the client only as the page prop read with `get("runtime", "ui.poll_interval_seconds")`. A unit conversion (seconds to milliseconds) is not a config value.
- No Client_Component imports `src/lib/copy/copy.ts`, a value from `src/pipeline/`, `src/agents/`, `src/lib/supabase/admin.ts`, `src/lib/supabase/service-role.ts`, `src/lib/run-screen/project.ts` or `src/lib/run-screen/run-date.ts`, or a `"use server"` file. Server actions reach client components only as props. `import type` is allowed.
- The Request_Text, the Stage_Question text and the option strings are rendered only as React text children, never through `dangerouslySetInnerHTML`. No log line written by this spec contains a Request_Text, an answer or a question.
- Scale- and database-controlled keys (option strings, early-end codes, stage statuses): look them up with `Object.hasOwn` in maps built with `Object.fromEntries` or `Map`.
- Tests label every config value and copy text they set `TEST ONLY`, write config into a temporary directory with the helpers in `src/lib/config/__tests__/fixtures.ts` (`APP_CONFIG_DIR` or `LoadOptions.configDir`), and never modify a committed file in `app-config/`. A test that needs a poll interval uses a `TEST ONLY` value in such a fixture or as a test prop, never in `app-config/`.
- Property tests use fast-check with `numRuns >= 100`, a fixed seed documented at the top of the file and labeled `TEST ONLY` (reuse the seed constant of the existing property tests), and the tag comment `// Feature: run-screen, Property N: <title>` plus the requirement numbers. Verify arbitrary names against the installed fast-check types and record the check in a comment. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property or narrow the generator.
- Component tests opt in with `// @vitest-environment jsdom` and use `@testing-library/react`, as the existing component tests do.
- Tests run with `npm test` (`vitest run`) and `npm run typecheck`. No watch mode. A non-checkpoint task runs only its own test files with `npx vitest run <path>`. Run `npm test` only when no other sub-agent is running tests.
- Check every library API (Next.js Route Handlers, `useRouter().refresh()`, `useTransition`, shadcn `RadioGroup`, lucide icon names, fast-check) with Context7 or the installed package types before writing code against it.

## Tasks

- [x] 1. Config key and copy changes
  - [x] 1.1 Add `ui.poll_interval_seconds` to the runtime config
    - `app-config/pipeline-runtime.yaml`: add, after `runs`, the section `ui:` with `poll_interval_seconds: null` and a comment stating only the meaning and range ("positive number, seconds; Run_Page status poll interval"). No number.
    - `src/lib/config/schemas/runtime.ts`: add `ui: z.strictObject({ poll_interval_seconds: positiveNumber() })` with the existing field helper, so the key accepts a positive number or a Null_Value.
    - `app-config/README.md`: mention the Run_Page poll interval in the `pipeline-runtime.yaml` row and add `ui.poll_interval_seconds | positive number (seconds)` to the key table. No recommended value.
    - `src/lib/config/__tests__/arbitraries.ts`: add `ui.poll_interval_seconds` with category `positiveNumber` to `RUNTIME_LEAVES`. Change nothing else in that file.
    - Confirm `get("runtime", "ui.poll_interval_seconds")` type-checks as `number`. Run `npm run typecheck`.
    - _Requirements: 6.5, 6.12_

  - [x] 1.2 Write unit tests for the runtime `ui` section
    - Extend `src/lib/config/__tests__/runtime.test.ts` with temporary `TEST ONLY` config directories: the committed file parses with `ui.poll_interval_seconds` `null`; `get` on it throws `ConfigError` reason `unset` naming `ui.poll_interval_seconds` and `pipeline-runtime.yaml`; a `TEST ONLY` positive value is accepted; zero, a negative number and an unknown key under `ui` are rejected.
    - Run `npx vitest run src/lib/config/__tests__/runtime.test.ts`.
    - _Requirements: 6.5, 6.6, 15.3, 15.6_

  - [x] 1.3 Retire `/generate` and the `pipeline_pending` section
    - Replace `src/app/generate/page.tsx` with `export default function GenerateRedirect() { redirect("/"); }` (no copy read). Delete `src/app/generate/error.tsx`.
    - In one change remove `pipeline_pending` from `app-config/copy-text.yaml`, from `copySchema` in `src/lib/config/schemas/copy.ts`, the `["pipeline_pending.body", "text"]` leaf from `src/lib/config/__tests__/arbitraries.ts`, and `"pipeline_pending.body"` from `OWNER_TEXTS` in `src/lib/copy/__tests__/owner-texts.test.ts`. Keep every other assertion.
    - Grep `src/`, `app-config/` for `pipeline_pending` and confirm no reference is left.
    - Add `src/app/generate/__tests__/page.test.ts`: with mocked `next/navigation`, the page calls `redirect("/")`.
    - Leave `src/app/page.tsx` for task 7.4 and the proxy for task 8.1.
    - _Requirements: 3.1, 3.2, 3.7, 15.5_

  - [x] 1.4 Add the approved run-screen copy keys
    - `app-config/copy-text.yaml`: add `measure.restored_notice`; `dashboard.scales_heading`, `dashboard.runs_heading`, `dashboard.runs_empty`, `dashboard.run_created_template`; and a `run_page` section after `pipeline_run`, headed by the comment `# Run page chrome (run-screen). Approved by the owner.`, with every key of the design table, including the nine `run_page.attempt_status.*` keys. Texts exactly as in the table (for example `run_page.succeeded_body`: "The run has ended. Its results cannot be viewed yet.").
    - `src/lib/config/schemas/copy.ts`, same change: the fields of design section "Copy keys (Requirement 12)": `text()` for plain keys, `template("{stage}")` for `run_page.early_end_stage_template`, `template("{file}")` for `run_page.failure_config_file_template`, `template("{date}")` for `dashboard.run_created_template`, and a strict `attempt_status` object with exactly the nine keys.
    - `src/lib/config/__tests__/arbitraries.ts`: add every new key to `COPY_LEAVES` with its category (`"text"`, or `{ category: "template", requiredPlaceholders: [...] }`).
    - Keep `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` as `openText()` and `null`.
    - Task report: every Drafted_Chrome_Key with the text written.
    - _Requirements: 5.5, 12.2, 12.3, 12.4, 12.6_

  - [x] 1.5 Write unit tests for the run-screen copy keys
    - New file `src/lib/config/__tests__/run-screen-copy.test.ts`, modeled on `pipeline-run-copy.test.ts`: each committed key equals the approved text character for character; the `run_page` key set equals the approved keys; the schema rejects the three templates without `{stage}`, `{file}` and `{date}` and an unknown `run_page` key; the shape keys of `run_page.attempt_status` equal `ATTEMPT_STATUS_VALUES` from `src/lib/run-screen/view.ts`; `stub_run_notice` and `early_end_existing_scale` are `null`; `pipeline_pending` is absent.
    - Confirm `copy-text.test.ts` runs unchanged over the new texts and passes.
    - _Requirements: 3.7, 5.5, 10.4, 12.2, 12.3, 12.5, 12.6_

- [x] 2. Read model field and pure display modules
  - [x] 2.1 Add `requestText` to the Run_Read_Model
    - `src/pipeline/read-model.ts`: `RunRow` gains `request_text?: string | null`; `RunView` gains `requestText: string | null`; `toRunView` sets it to `run.request_text` when it is a string, else `null`; `getRunView` selects `"status, current_stage, early_end_outcome, failure_reason, request_text"`. No other change; no `resume_state`, `worker_state` or `error_message` read.
    - _Requirements: 5.9, 14.2, 14.4, 14.5, 14.6_

  - [x] 2.2 Write unit tests for `requestText`
    - In `src/pipeline/__tests__/read-model.test.ts`: `toRunView` maps a `TEST ONLY` `request_text` to `requestText` and gives `null` when absent or null; the `pipeline_runs` select string names `request_text` and still no `resume_state`, `worker` or `error_message`. Every existing read-model test, including `read-model.property.test.ts`, runs unchanged and passes.
    - _Requirements: 5.9, 14.4, 14.6, 15.8_

  - [x] 2.3 Implement `src/lib/run-screen/view.ts`
    - No directive, no value import from `src/pipeline/`, `src/lib/copy/` or Supabase; type-only imports of `RunStatus`, `StageName`, `StageAttemptStatus`.
    - Export as in design section "Display model": `TERMINAL_RUN_STATUSES`, `RUN_STATUSES`, `ATTEMPT_STATUS_VALUES`, `DisplayAttemptStatus`, `isTerminalStatus`, `shouldStopPolling`, `TerminalDisplay`, `RunScreenView`, `PollResult`, `RunScreenLabels`, `Tone`, `RUN_STATUS_TONE` (`awaiting_input` waiting, `queued`/`running` active, `failed` dropped, `succeeded`/`cancelled` neutral), `ATTEMPT_STATUS_TONE` (`asked` waiting, `running` active, `succeeded` kept, `failed` dropped, rest neutral), `RunListRow`, `orderRunList`.
    - `orderRunList`: new array; non-terminal runs first, then terminal; each group newest `createdAt` first by `Date.parse`, ties in input order; an unparsable `createdAt` throws naming the value.
    - _Requirements: 5.5, 5.7, 6.2, 6.3, 11.3, 11.4, 11.10, 13.7_

  - [x] 2.4 Write unit and type tests for `view.ts`
    - New file `src/lib/run-screen/__tests__/view.test.ts`: compile-time checks that `RUN_STATUSES` and `TERMINAL_RUN_STATUSES` match `RunStatus` exactly and that `ATTEMPT_STATUS_VALUES` equals `StageAttemptStatus | "not_started"`; the tone maps (`awaiting_input` and `asked` are `waiting`, `succeeded` run is `neutral`); `orderRunList` with an unparsable date throws naming it; an empty list gives an empty list.
    - _Requirements: 5.5, 5.7, 11.3, 11.4_

  - [x] 2.5 Write property test for the Run_List order
    - File `src/lib/run-screen/__tests__/run-list-order.property.test.ts`; statuses from `RUN_STATUSES`, bounded `fc.date` mapped to ISO strings, forced duplicate timestamps for ties; checks permutation, groups and order.
    - **Property 1: Run_List order**
    - **Validates: Requirements 11.3, 11.4, 11.10, 15.1**

  - [x] 2.6 Write property test for the poll stop decision
    - File `src/lib/run-screen/__tests__/run-poller.property.test.ts` (task 4.2 adds Property 4 to the same file later).
    - **Property 3: Poll stop decision**
    - **Validates: Requirements 6.2, 6.3, 15.2**

  - [x] 2.7 Implement the answer builder
    - `src/lib/run-screen/answer.ts` (pure, client-safe): `buildAnswer(options, { optionIndex, text })` as in design "QuestionPanel": with options, the option string at a valid integer index, else `{ ok: false }`; with `null` options, the typed text unchanged when `text.trim() !== ""`, else `{ ok: false }`.
    - _Requirements: 7.2, 7.3, 7.4, 7.5_

  - [x] 2.8 Write property test for the answer builder
    - File `src/lib/run-screen/__tests__/answer.property.test.ts`; options lists with duplicates and HTML-like strings, out-of-range and negative indexes, whitespace-only strings.
    - **Property 10: Answer builder**
    - **Validates: Requirements 7.2, 7.3, 7.4, 7.5**

  - [x] 2.9 Implement the server-only `formatRunDate`
    - `src/lib/run-screen/run-date.ts`, first line `import "server-only"`: the `RUN_DATE_FORMAT` `Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })` and `formatRunDate(iso)` returning the formatted text plus `" UTC"`; a `NaN` parse throws `Error('Unparsable run created_at "<iso>".')`.
    - _Requirements: 11.5_

  - [x] 2.10 Write example tests for `formatRunDate`
    - New file `src/lib/run-screen/__tests__/run-date.test.ts` (mock `server-only` as the existing server-only tests do): the TEST ONLY timestamp `"2026-12-02T14:05:00Z"` (labelled `TEST ONLY` in the test) returns exactly `"2 Dec 2026, 14:05 UTC"`; an unparsable string throws an error naming it.
    - _Requirements: 11.5_

- [x] 3. Projection `src/lib/run-screen/project.ts`
  - [x] 3.1 Implement the projection and the label bundle
    - `import "server-only"`. `EARLY_END_COPY_MAP` built with `Object.fromEntries` (`existing_scale` → `pipeline_run.early_end_existing_scale`) and `earlyEndCopyKey(code)` looking up with `Object.hasOwn`, throwing an error naming the code.
    - Pure `projectRunView(runId, view, deps)` with the four rules of design section "Projection": stages in order with a throw naming an unknown status (`No run_page.attempt_status label for stage status "<status>".`); `openQuestion` only while `awaiting_input`; the terminal variants (`cancelled`; `early_end` with heading, mapped body and `{stage}` filled from `stage_names.<stage>`; `succeeded` with `run_page.succeeded_body`; `failed` with `failureText(failure)` and the `{file}` line only when `configFile` is set; `failed` without a failure uses `pipeline_run.failed_generic` and calls `logMissingFailure(runId)` once); never copies `loopRound`, `loopCounts`, `attempt`, `isStub`, `basis` or `requestText`.
    - `toScreenView(runId, view)` wiring `copy()`, `renderFailureText` and `console.error("[run-page] run <id> is failed with no failure_reason")`; `runScreenLabels()` reading every label with `copy()`, including `pipeline_run.stub_run_notice` on every call, all six `pipeline_run.status_*`, all nine `run_page.attempt_status.*` and all eight `stage_names.*`.
    - _Requirements: 5.2, 5.3, 5.4, 5.6, 7.1, 7.9, 7.11, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 10.2, 12.7, 13.7, 14.2, 14.5_

  - [x] 3.2 Write property test for the Stage_List projection
    - File `src/lib/run-screen/__tests__/project.property.test.ts` (tasks 3.3 and 3.4 add to this file in later waves); `RunView` arbitrary reusing the shape in `read-model.property.test.ts`; injected resolvers return `TEST ONLY <key> <values>`; generated unknown statuses for the throw case.
    - **Property 2: Stage_List projection and label coverage**
    - **Validates: Requirements 5.2, 5.4, 5.5, 5.6, 15.2**

  - [x] 3.3 Write property test for displayed fields only
    - Same file as 3.2; `basis` carries a `TEST ONLY` marker string; any loop counts, loop round and failure with config key and file.
    - **Property 5: Projection carries only displayed fields**
    - **Validates: Requirements 9.6, 9.11, 13.7, 14.5**

  - [x] 3.4 Write property test for the terminal display
    - Same file as 3.2; distinct `TEST ONLY` text per key; a spy logger counts calls.
    - **Property 6: Terminal display matches the outcome**
    - **Validates: Requirements 9.1, 9.2, 9.7, 9.8, 9.9, 9.10**

  - [x] 3.5 Write property test for the Early_End_Copy_Map lookup
    - File `src/lib/run-screen/__tests__/early-end-map.property.test.ts`; `fc.string()` plus `__proto__`, `constructor`, `toString` and `existing_scale`.
    - **Property 7: Early_End_Copy_Map lookup**
    - **Validates: Requirements 9.3, 9.4**

- [x] 4. Run_Poller
  - [x] 4.1 Implement the pure poll loop
    - `src/lib/run-screen/run-poller.ts` (no directive): `PollOutcome`, `PollLoopDeps`, `createPollLoop({ poll, schedule, intervalMs, onOutcome })` with the loop rules of design section "Run_Poller": the caller decides the start with `shouldStopPolling`; the first poll after `intervalMs`; the next poll scheduled only after the current one settles (setTimeout chain); `view` replaces and stops on a terminal status; `not_found` and `reload` stop; `error` schedules again; `stop()` cancels the timer and ignores late responses. No default interval.
    - _Requirements: 6.1, 6.2, 6.3, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8_

  - [x] 4.2 Write property test for the poll loop
    - Add to `src/lib/run-screen/__tests__/run-poller.property.test.ts`; outcome sequences and delays; a hand-written fake scheduler records in-flight count and timers; `TEST ONLY` interval.
    - **Property 4: Poll loop behavior**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8**

  - [x] 4.3 Implement the `useRunPoller` hook
    - `src/lib/run-screen/use-run-poller.ts` (`"use client"`): `useRunPoller({ runId, initialStatus, initialView, pollIntervalSeconds })` returning `{ view, notFound, pollError }`; makes no poll when `shouldStopPolling(initialStatus)`; `fetch(\`/api/runs/${encodeURIComponent(runId)}\`, { cache: "no-store", headers: { accept: "application/json" } })` with a shape check, any throw, non-OK or bad body becoming `{ kind: "error" }`; `reload` calls `router.refresh()`; `stop()` in the `useEffect` cleanup. Imports only types from `view.ts` and the loop from `run-poller.ts`.
    - _Requirements: 6.1, 6.3, 6.4, 6.7, 6.9, 6.11_

- [x] 5. Checkpoint 1: config, copy and pure core
  - Run `npm test` once (no other sub-agent running tests) and `npm run typecheck`. All must pass. On a failure, stop and report to the owner; never weaken a property or edit an expected value to pass. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Pending_Request and sign-out
  - [x] 6.1 Implement the Pending_Request store
    - `src/lib/pending-request/pending-request.ts` (no directive, no server import): `PENDING_REQUEST_KEY`, `PendingRequest`, `savePendingRequest`, `readPendingRequest`, `clearPendingRequest` over an injected `Pick<Storage, "getItem" | "setItem" | "removeItem">`, format `{ v: 1, requestText, creatorRole }`, no timestamp. `readPendingRequest` returns `null` for a missing, unparsable or invalid entry and leaves it in place. `savePendingRequest` lets a storage error through; `clearPendingRequest` swallows one. Never touches `document.cookie` or `localStorage`.
    - _Requirements: 2.3, 2.7, 2.9, 2.11, 2.12_

  - [x] 6.2 Write property test for the store round trip
    - File `src/lib/pending-request/__tests__/pending-request.property.test.ts` (task 7.3 adds Property 8 later); texts with a `TEST ONLY` marker, both roles, an in-memory `Storage`, junk strings for invalid entries; spies confirm no write to a cookie or localStorage.
    - **Property 9: Pending_Request store round trip**
    - **Validates: Requirements 2.3, 2.7, 2.9, 2.11, 2.12, 15.7**

  - [x] 6.3 Implement `SignOutButton` and wire it into `SignOutHeader`
    - `src/components/organisms/SignOutButton.tsx` (`"use client"`): props `{ label, action }`; the form action calls `clearPendingRequest(window.sessionStorage)` and then `await action()`.
    - `src/app/dashboard/_lib/sign-out-header.tsx` stays a server component and renders `<SignOutButton label={label} action={signOut} />`. `signOut` in `src/app/actions/auth.ts` is unchanged.
    - _Requirements: 2.11, 12.7, 13.2, 13.3_

  - [x] 6.4 Write unit tests for `SignOutButton`
    - jsdom: with a stored `TEST ONLY` Pending_Request, submitting clears the key from `sessionStorage` and calls the action once; spies on the `document.cookie` setter and `localStorage.setItem` record no write.
    - _Requirements: 2.11, 15.7_

- [x] 7. Generate flow on the Landing_Page
  - [x] 7.1 Implement the `generateRun` server action
    - New `src/app/actions/generate.ts` (`"use server"`): `GenerateResult` = `StartRunResult | { status: "signed_out"; signUpHref }`; `supabase.auth.getUser()` through the Session_Client; with no user return `signed_out` with `signUpHref("/", creatorRole)` and read nothing else; otherwise return `startRun(String(requestText), String(creatorRole))` unchanged. No log line; the Request_Text never enters an error, URL or redirect. `startRun` is unchanged.
    - _Requirements: 1.1, 1.8, 2.5, 2.6, 2.10, 14.1, 14.4_

  - [x] 7.2 Write unit tests for `generateRun`
    - Mocked Session_Client and `startRun`: no session gives `signed_out` with an href free of the `TEST ONLY` text (raw and URI-encoded), zero `startRun` calls and no `console.log`, `info`, `warn` or `error` line; with a session each `startRun` result is passed through unchanged with the text and role as given.
    - _Requirements: 1.1, 1.8, 2.5, 2.6, 15.4_

  - [x] 7.3 Write property test for the sign-up target
    - Add to `src/lib/pending-request/__tests__/pending-request.property.test.ts`; the target is built with `signUpHref("/", role)` as the Landing_Page and `generateRun` build it; any two `TEST ONLY` texts and any role.
    - **Property 8: Sign-up target never depends on the Request_Text**
    - **Validates: Requirements 2.1, 2.5, 2.10, 15.4**

  - [x] 7.4 Wire the Landing_Page and the Measure_Box
    - `src/app/page.tsx`: remove the `generate` action, `GENERATE_PATH` and every `/generate` reference; inside `withConfigErrorSurfaced` read the session with `auth.getClaims()`, build `signUpHrefs` for both roles with `signUpHref("/", role)`, and pass `signedIn`, `signUpHrefs`, `restoredNotice` (`measure.restored_notice`), `validationMessage` and `generate={generateRun}` to `MeasureBox`.
    - `src/components/organisms/MeasureBox.tsx`: the props of design section "Measure_Box"; validation before any call (1.6); `useTransition` with Generate disabled while pending (1.5); refusal cleared when a new call starts (1.7); signed in: `generate(text, role)`, on `started` `clearPendingRequest(window.sessionStorage)` then `router.push(\`/runs/${encodeURIComponent(runId)}\`)`, on `refused` show `message` unchanged with `FieldError` and keep both fields, on `signed_out` take the signed-out path; signed out: `savePendingRequest(window.sessionStorage, …)` (a thrown storage error is caught and the navigation still happens), then `router.push(signUpHrefs[role])` with no server call; on mount, when `signedIn` and a Pending_Request is read, fill text and role and show `restoredNotice` in a polite live region, starting no run.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.9, 2.10, 3.4, 12.7, 13.2_

  - [x] 7.5 Write unit tests for the Measure_Box
    - jsdom, mocked `generate` and `next/navigation`: `started` clears the store and pushes `/runs/<id>`; each refusal text (`TEST ONLY` strings standing for `measure.validation_empty`, too long, active limit, `errors.page_config`, `start_error`) shows unchanged with text and role kept; Generate disabled while pending; a second press clears the old message; empty or whitespace text or no role shows the validation text and calls nothing; signed out saves to sessionStorage, calls no `generate` and navigates to the role's href; `signed_out` result saves and navigates to the returned href; signed in with a stored entry fills the box, shows the restored notice and calls nothing; signed out with a stored entry leaves the box empty; spies show no cookie or localStorage write.
    - Assert `signInHref` from the sign-up page carries `next=%2F` and `resolveReturnPath("/")` is `/`.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4, 2.7, 2.8, 2.9, 15.3, 15.7_

- [x] 8. Proxy and steering
  - [x] 8.1 Protect `/runs` and unprotect `/generate`
    - `src/lib/supabase/proxy.ts`: `PROTECTED_PREFIXES = ["/dashboard", "/runs"] as const` and its comment.
    - `src/lib/supabase/proxy.test.ts`: `/generate` and `/generate/abc` move to the pass-through list; the `/generate?a=1` redirect case becomes `/runs/x?a=1` with `next=/runs/x?a=1`; `/runs` and `/runs/x` join the protected and signed-in pass-through lists; `/runsx` joins the non-protected list; a signed-out `/generate` passes through. Keep every other assertion.
    - `src/lib/auth/__tests__/auth-links.test.ts`: the sample path `/generate` becomes `/runs/x` in its assertions, same expectations otherwise.
    - _Requirements: 3.3, 3.5, 4.3, 15.5_

  - [x] 8.2 Update `.kiro/steering/ui-components.md`
    - Proxy paragraph: signed-out requests for `/dashboard/**` and `/runs/**` are redirected. Error-boundary list: `src/app/error.tsx`, `dashboard`, `runs/[id]`, `s/[token]`. Mention that the creator run screen now exists. Use no file-reference syntax. Grep `.kiro/steering/` for any other `/generate` or `pipeline_pending` mention and fix only those statements.
    - _Requirements: 3.6_

- [x] 9. Checkpoint 2: generate flow and routing
  - Run `npm test` once (no other sub-agent running tests) and `npm run typecheck`. All must pass. On a failure, stop and report to the owner. Ensure all tests pass, ask the user if questions arise.

- [x] 10. Run-screen components
  - [x] 10.1 Implement the `RunStateChip` atom
    - `src/components/atoms/RunStateChip.tsx`: `{ label, tone, icon? }`, a `Badge` with Theme token classes per tone (`waiting`: `border-waiting/40 bg-waiting/15 text-foreground`; `kept`, `dropped`, `active` with `accent`, `neutral` with `muted`); icon `aria-hidden`. No hex colors.
    - _Requirements: 5.1, 5.7, 13.1, 13.5_

  - [x] 10.2 Implement the presentational molecules
    - `src/components/molecules/StageList.tsx` (`<ol>` in the given order, `RunStateChip` per row, `aria-current="step"`, accent left border and visible `currentStepLabel` on the current row; lucide icons `CircleDashed`, `Loader`, `CircleCheck`, `CircleX`, `MessageCircleQuestion`, `Flag`, `Undo2`, `CirclePause`, `Ban`, checked against the installed `lucide-react` exports), `TerminalPanel.tsx` (four variants of `TerminalDisplay`; `cancelled` shows only `cancelledLabel`), `RunNotFound.tsx` (text and `/dashboard` link), `StubNotice.tsx` (`IconLabel` with `FlaskConical`, muted). Every text through props; no lookup, no copy or config import.
    - _Requirements: 4.2, 4.5, 5.2, 5.3, 5.4, 5.8, 9.1, 9.2, 9.7, 9.8, 9.10, 9.11, 10.1, 13.1, 13.5_

  - [x] 10.3 Write unit tests for the molecules
    - jsdom: `StageList` renders rows in order with `aria-current="step"` only on the current row and the amber class on an `asked` row; each `TerminalPanel` variant, including the config-file line and the cancelled label only; `RunNotFound` text and link to `/dashboard`; `StubNotice` text.
    - _Requirements: 5.2, 5.7, 5.8, 9.1, 9.2, 9.7, 9.8, 9.10, 15.3_

  - [x] 10.4 Implement the `QuestionPanel` organism
    - `src/components/organisms/QuestionPanel.tsx` (`"use client"`): heading, stage name, question as a text child; with options a shadcn `RadioGroup` under `answerOptionsLabel`, items keyed and valued by index, option string as text; without options an `Input` labeled `answerTextLabel`; submit uses `buildAnswer`; `{ ok: false }` shows `answerEmpty` and calls nothing; `ok` calls `answerAction(interruptId, answer)`; `refused` shows the message and keeps the input; `answered` shows `answerSent` and disables the form; the button is disabled while pending.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.10, 12.7, 13.2_

  - [x] 10.5 Write unit tests for the `QuestionPanel`
    - jsdom, mocked action: option and free-text forms each send the expected string; `answered` shows the sent text and disables the form; each refusal message (`answer_refused_invalid_option`, `answer_refused_not_awaiting`, `answer_error` as `TEST ONLY` strings) shows and keeps the input; empty input and no choice show `answer_empty` with no call; disabled while pending; an HTML-like question and option render literally.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.10, 15.3_

  - [x] 10.6 Implement the `CancelControl` organism
    - `src/components/organisms/CancelControl.tsx` (`"use client"`): `cancelButton` opens an inline confirmation (prompt, yes, no) with no call; `cancelNo` closes it; `cancelYes` calls `cancelAction(runId)` and is disabled while pending; the result goes to `onResult`.
    - _Requirements: 8.3, 8.4, 8.5, 8.9, 13.2_

  - [x] 10.7 Write unit tests for the `CancelControl`
    - jsdom, mocked action: opening and closing make no call; yes calls once with the run id and is disabled while pending; `cancelled`, `refused` and `not_found` results reach `onResult` unchanged.
    - _Requirements: 8.3, 8.4, 8.5, 8.6, 8.7, 8.9, 15.3_

  - [x] 10.8 Implement the `RunScreen` organism
    - `src/components/organisms/RunScreen.tsx` (`"use client"`): props `runId`, `requestText`, `initialView`, `labels`, `pollIntervalSeconds`, `answerAction`, `cancelAction`; uses `useRunPoller`; renders, top to bottom, the dashboard link, `h1`, the Request_Text in `<p className="whitespace-pre-wrap [overflow-wrap:anywhere] min-w-0">` (left out when `null`), the status chip with `RUN_STATUS_TONE`, the `StubNotice` when `isStubRun` above the Stage_List, the poll error line in a polite live region, the `QuestionPanel` keyed by `openQuestion.id` only while `awaiting_input` with an `openQuestion`, the `StageList`, the `TerminalPanel`, the `CancelControl` while `queued`, `running` or `awaiting_input`, and the last cancel message held in state. `notFound` (from a poll or `cancelRun`) renders only `RunNotFound`. Label lookups use `Object.hasOwn` and throw naming the key.
    - _Requirements: 4.5, 5.1, 5.7, 5.8, 5.10, 5.11, 6.1, 6.7, 6.8, 6.9, 7.9, 7.11, 8.1, 8.2, 8.6, 8.7, 8.8, 10.1, 10.5, 10.6, 12.7, 13.2, 13.4_

  - [x] 10.9 Write unit tests for the `RunScreen`
    - jsdom with a mocked `fetch` and `next/navigation` and a `TEST ONLY` interval prop with fake timers: `<b>TEST ONLY</b>` as Request_Text renders literally with no `<b>` element and carries `min-w-0` and `[overflow-wrap:anywhere]`; the Stub_Notice appears for `isStubRun` and after a poll flips it to true; amber tone on the status chip while `awaiting_input`; no answer form outside `awaiting_input` or without an `openQuestion`; a failed poll keeps the view and shows the poll error, a later success hides it; a `not_found` poll shows `RunNotFound`; a terminal initial status makes no fetch; no Cancel_Control for a terminal status; a `cancelled` result on a `running` run keeps polling.
    - _Requirements: 5.7, 5.10, 5.11, 6.2, 6.3, 6.7, 6.8, 6.9, 7.9, 7.11, 8.2, 8.8, 10.1, 10.5, 15.3, 15.8_

- [x] 11. Run_Page and poll endpoint
  - [x] 11.1 Implement the Run_Page and its segment error view
    - `src/app/runs/[id]/page.tsx` as in design section "Run_Page": `dynamic = "force-dynamic"`; inside `withConfigErrorSurfaced` read `runScreenLabels()` and `get("runtime", "ui.poll_interval_seconds")` before `getRunView(id)`; `null` renders `RunNotFound` in `PageShell`; otherwise `RunScreen` with `requestText={view.requestText}`, `toScreenView(id, view)`, the labels, the interval and `answerAction={answerInterrupt}`, `cancelAction={cancelRun}`.
    - `src/app/runs/[id]/error.tsx` with its own `"use client"`, passing `{ error, reset }` to `PageErrorView`.
    - _Requirements: 4.1, 4.2, 4.4, 4.6, 5.9, 5.10, 6.5, 6.6, 9.5, 10.2, 10.3, 13.7, 14.1, 14.2, 14.5_

  - [x] 11.2 Write tests for the Run_Page
    - With mocked `getRunView`: `null` renders the not-found text for an unknown id, a non-uuid and a foreign run; a throw from `getRunView` rejects the render.
    - With a temporary `APP_CONFIG_DIR` (every value `TEST ONLY`): `ui.poll_interval_seconds: null` rejects the render with an error naming `ui.poll_interval_seconds`; all keys set except `pipeline_run.stub_run_notice` rejects naming `pipeline_run.stub_run_notice`, also for an unknown run id.
    - `error.tsx` starts with `"use client"` and renders `PageErrorView`.
    - _Requirements: 4.2, 4.4, 4.6, 6.6, 10.2, 10.3, 15.3, 15.6_

  - [x] 11.3 Implement the poll Route Handler
    - `src/app/api/runs/[id]/route.ts`: `dynamic = "force-dynamic"`; `GET` calls `getRunView(id)`; a throw logs `[run-poll] read failed for run <id>: <message>` and returns 500 with an empty body; `null` returns `{ kind: "not_found" }`; a `ConfigError` or `Error` from `toScreenView` logs `[run-poll] <message>` and returns `{ kind: "reload" }`; success returns `{ kind: "view", view }`. Every response has `Cache-Control: no-store`. No error message reaches the body; no `worker_state` read.
    - _Requirements: 6.4, 6.7, 6.9, 9.5, 13.7, 14.2, 14.5_

  - [x] 11.4 Write unit tests for the poll Route Handler
    - Mocked `getRunView` and projection: `null` gives `not_found`; a throw gives 500 with an empty body; a projection `ConfigError` gives `reload`; a view gives the projected JSON with no `loopCounts`, `loopRound` or `basis` key; `Cache-Control: no-store` on all four.
    - _Requirements: 6.4, 6.7, 6.9, 13.7_

- [x] 12. Dashboard Run_List
  - [x] 12.1 Implement the `RunList` organism and the Dashboard change
    - `src/components/organisms/RunList.tsx` (server-rendered, presentational): `h2` heading, empty text or a `<ul>` of `next/link` items to `/runs/${encodeURIComponent(id)}`, each with the Request_Text in `min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]`, a `RunStateChip` and the created line.
    - `src/app/dashboard/page.tsx`: select `"id, status, request_text, created_at"` from `pipeline_runs` through the Session_Client; on error throw `Could not load runs: <message>`; check each `status` against `RUN_STATUSES` (throw naming it); `orderRunList`; `statusLabel` from `pipeline_run.status_<status>`, tone from `RUN_STATUS_TONE`, `createdLine` from `copy("dashboard.run_created_template", { date: formatRunDate(created_at) })`. Render the Run_List under `dashboard.runs_heading` and the existing `DashboardList` under `dashboard.scales_heading`. Read nothing else for the Run_List.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.11, 13.4, 13.5_

  - [x] 12.2 Write tests for the Run_List and the Dashboard
    - Mocked Session_Client: the select string is exactly `id, status, request_text, created_at`; a select error rejects with `Could not load runs:`; rows appear in `orderRunList` order with links, status labels and created lines (`TEST ONLY` timestamps); no runs shows `dashboard.runs_empty`; both headings render; an unknown status throws naming it. `RunList` renders a long `TEST ONLY` Request_Text literally with `min-w-0` and `[overflow-wrap:anywhere]`.
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 11.6, 11.7, 11.8, 11.9, 11.11_

- [x] 13. Client boundary and Component_Gallery
  - [x] 13.1 Extend the client-boundary test
    - `src/agents/__tests__/client-boundary.test.ts`: add to `CLIENT_FORBIDDEN` `src/pipeline/read-model.ts`, every value module under `src/pipeline/**` (filtered from the file map as the agents set is), `src/lib/run-screen/project.ts` and `src/lib/run-screen/run-date.ts`. Add a known-violation in-memory case where a client file importing `project.ts` is reported. Confirm the whole-tree walk covers `MeasureBox`, `SignOutButton`, `RunScreen`, `QuestionPanel`, `CancelControl`, `use-run-poller.ts` and passes; `admin.ts` keeps its existing importers.
    - _Requirements: 12.7, 13.3_

  - [x] 13.2 Add the gallery samples
    - `src/app/dev/components/samples.ts`: `TEST ONLY` props for `RunStateChip` in every tone, a `StageList` with all nine statuses and a current step, each `TerminalPanel` variant, `StubNotice`, `RunNotFound` and `RunList` (empty and filled with a long Request_Text). `GalleryInteractive.tsx`: `QuestionPanel` with options and with free text, `CancelControl`, each with a no-op action. `page.tsx` renders them.
    - _Requirements: 13.6_

  - [x] 13.3 Extend the gallery test
    - `src/app/dev/components/gallery.test.tsx`: every new sample string carries `TEST ONLY`; the new samples render; the production branch still calls `notFound()`.
    - _Requirements: 13.6, 12.1_

- [x] 14. Checkpoint 3: full suite
  - Run `npm test` once (no other sub-agent running tests), `npm run typecheck`, and `npx supabase test db` (local stack running, no reset) to confirm the database suite is unchanged by this spec. Grep that no task wrote a number into `app-config/pipeline-runtime.yaml` and that `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` are `null`. All must pass. On a failure, stop and report to the owner. Ensure all tests pass, ask the user if questions arise.

- [x] 15. Manual checks recorded in the task report
  - Ask the owner to start `npm run dev` in a terminal (do not start it from the agent). Use a temporary `APP_CONFIG_DIR` copy outside the repository with `TEST ONLY` values for the keys the page reads, so no committed file in `app-config/` changes.
  - `router.refresh()` check: the config loader caches each config directory per process, so a change to the config copy after the dev server started is never seen. The check therefore uses `pipeline_run.early_end_existing_scale`, which stays `null` in the copy.
    - With the dev server running on the temporary `APP_CONFIG_DIR` copy (`TEST ONLY` values, `pipeline_run.stub_run_notice` set in the copy so the page renders, `pipeline_run.early_end_existing_scale` left `null`), the owner starts a `TEST ONLY` run and opens its Run_Page while the run is `queued` or `running` and no worker runs.
    - In the local Supabase Studio SQL editor (role `postgres`), the owner runs the SQL below with `<run-id>` replaced by that run's id. The status-transition trigger `enforce_pipeline_run_transition` allows `queued -> running` and `running -> succeeded` by a plain UPDATE for a role other than `authenticated` or `anon`, and needs no other column. The first statement changes nothing if the run is already `running`.

      ```sql
      -- TEST ONLY: manual router.refresh() check, one run only.
      update public.pipeline_runs
        set status = 'running', started_at = coalesce(started_at, now())
        where id = '<run-id>' and status = 'queued';

      -- TEST ONLY
      update public.pipeline_runs
        set status = 'succeeded',
            finished_at = now(),
            early_end_outcome = '{"code": "existing_scale", "stage": "literature", "basis": {}}'::jsonb
        where id = '<run-id>' and status = 'running';
      ```

    - The next poll projects the early end, reads the `null` key, the Route Handler returns `{ kind: "reload" }`, and `router.refresh()` must re-render the server page so that `src/app/runs/[id]/error.tsx` shows the ConfigError naming `pipeline_run.early_end_existing_scale`. If the error view does not appear, stop and report to the owner.
  - 360 px check: at a viewport width of 360 CSS pixels, the Run_Page (with a long Request_Text, the Question_Panel and the cancel confirmation open), the Dashboard Run_List and the Landing_Page show no horizontal scrolling, in the gallery and on the pages.
  - Record each step, the config copy used (labelled `TEST ONLY`) and the result in the task report.
  - _Requirements: 6.6, 9.5, 11.8, 13.4_

- [x] 16. Owner handover report
  - Write no value into any config file and delete nothing beyond `src/app/generate/error.tsx`.
  - List every file to commit: `app-config/pipeline-runtime.yaml`, `app-config/copy-text.yaml`, `app-config/README.md`, `src/lib/config/schemas/runtime.ts`, `src/lib/config/schemas/copy.ts`, the changed and new tests under `src/lib/config/__tests__/`, `src/lib/copy/__tests__/owner-texts.test.ts`, `src/pipeline/read-model.ts` and its test, everything under `src/lib/run-screen/` and `src/lib/pending-request/`, `src/app/actions/generate.ts`, `src/app/page.tsx`, `src/app/generate/page.tsx` and its test, the deletion of `src/app/generate/error.tsx`, `src/app/runs/[id]/`, `src/app/api/runs/[id]/route.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/_lib/sign-out-header.tsx`, the new and changed components and their tests, `src/lib/supabase/proxy.ts`, `src/lib/supabase/proxy.test.ts`, `src/lib/auth/__tests__/auth-links.test.ts`, `src/agents/__tests__/client-boundary.test.ts`, `src/app/dev/components/`, `.kiro/steering/ui-components.md` and `.kiro/specs/run-screen/tasks.md`. Confirm the list against `git status`.
  - Report the keys the owner must fill before a manual run works: `ui.poll_interval_seconds` (new); the eight existing `null` keys in `app-config/pipeline-runtime.yaml` (`runs.max_active_per_creator`, `runs.max_request_chars`, `worker.poll_interval_seconds`, `worker.heartbeat_interval_seconds`, `worker.heartbeat_timeout_seconds` (the interval must be smaller than the timeout), `worker.shutdown_grace_seconds`, `stages.max_attempts`, `stages.attempt_timeout_seconds`); and `pipeline_run.stub_run_notice`, which the owner writes personally (until then every Run_Page shows the segment error view). Note that `pipeline_run.early_end_existing_scale` is needed only for a run that ends early with `existing_scale`, which no Stub_Stage does. Confirm the list by grepping every `get("runtime"`, `get("copy"` and `copy(` under `src/app/runs/`, `src/app/api/runs/`, `src/lib/run-screen/` and `src/app/page.tsx`, and report any difference.
  - State that ui-shell Requirements 4.3, 4.4 and 4.5 are superseded by this spec and that no file under `.kiro/specs/ui-shell/` changed.
  - List every Drafted_Chrome_Key with its committed text for the owner to check against the approved table.
  - _Requirements: 3.8, 10.4, 12.4, 12.6_

- [x] 17. Follow-up from the manual test (Requirement 16)
  - Rules for this group: the follow-up adds no migration and changes no value in `app-config/pipeline-runtime.yaml`, nor any existing value in `app-config/copy-text.yaml`. The owner has since set every runtime value and written `pipeline_run.stub_run_notice`; no task here changes them. `pipeline_run.early_end_existing_scale` stays `null`. Tests that need a `null` value keep using temporary `TEST ONLY` config directories. The owner approved the three follow-up Drafted_Chrome_Keys; commit exactly the texts in the design table "Copy keys (Requirement 12)" and the follow-up table.
  - [x] 17.1 Add the follow-up copy keys
    - `app-config/copy-text.yaml`: add `run_page.answered_label` inside the `run_page` section, and a new `nav:` section with `dashboard_link` and `new_run_link`, each with the approved text and a comment `# Follow-up chrome (run-screen). Approved by the owner.`. Change no other line.
    - `src/lib/config/schemas/copy.ts`: add `answered_label: text()` to `run_page` and `nav: z.strictObject({ dashboard_link: text(), new_run_link: text() })`.
    - `src/lib/config/__tests__/arbitraries.ts`: add the three keys to `COPY_LEAVES` with category `"text"`.
    - `src/lib/config/__tests__/run-screen-copy.test.ts`: assert the three committed texts exactly, that `nav` has exactly the two keys, that `run_page.answered_label` is not inside `run_page.attempt_status` and that the `attempt_status` keys still equal `ATTEMPT_STATUS_VALUES`. Keep every other assertion. `copy-text.test.ts` runs unchanged.
    - Run `npx vitest run src/lib/config` and `npm run typecheck`.
    - _Requirements: 16.13, 16.15, 12.5_
  - [x] 17.2 Add the Displayed_Stage_Status to `view.ts`
    - `src/lib/run-screen/view.ts` (stay pure and client-safe): export `STAGE_DISPLAY_STATUS_VALUES`, `StageDisplayStatus`, `displayStageStatus(attempt, run)` and `STAGE_STATUS_TONE` as in design.md "Displayed_Stage_Status". `RunScreenView.stages[].status` becomes `StageDisplayStatus`; `RunScreenLabels` gains `answeredLabel`.
    - Extend `src/lib/run-screen/__tests__/view.test.ts`: `displayStageStatus` for every attempt status and run status pair (the table of Requirement 16.1 and 16.2), `STAGE_STATUS_TONE` covers every value with `answered` `neutral` and `asked` `waiting`, and a type-level check that `STAGE_DISPLAY_STATUS_VALUES` equals `ATTEMPT_STATUS_VALUES` plus `"answered"`.
    - Run `npx vitest run src/lib/run-screen/__tests__/view.test.ts`; typecheck errors in files that task 17.3 and 17.5 fix are expected until those tasks finish, so run `npm run typecheck` in 17.5.
    - _Requirements: 16.1, 16.2, 5.5_
  - [x] 17.3 Change the projection
    - `src/lib/run-screen/project.ts`: map each validated stage status with `displayStageStatus(status, view.status)`; return `currentStage` `null` while the Run_Status is terminal; add `answeredLabel` (`run_page.answered_label`) to `runScreenLabels()`. Read nothing else; change nothing else. `getRunView`, `cancelRun` and `answerInterrupt` stay unchanged.
    - Run `npm run typecheck` once task 17.5 is done; here run `npx vitest run src/lib/run-screen/__tests__/project.property.test.ts` after task 17.4 updates it.
    - _Requirements: 16.1 to 16.5_
  - [x] 17.4 Write the property test and the examples for the stage display
    - `src/lib/run-screen/__tests__/project.property.test.ts`: update Property 2 as design.md describes (unknown status still throws; pass-through only for non-`asked` stages), and add **Property 11: Displayed stage status and current step** over all Run_Statuses, `currentStage` values and stage statuses.
    - New `src/lib/run-screen/__tests__/project.test.ts` with the examples of design.md "Testing Strategy, Follow-up": run `cancelled` from `awaiting_input` with an `asked` Interview attempt (`cancelled` slot, `currentStage` `null`, same result when projected again), the state right after an answer for Run_Status `queued` and `running` (`answered`), `awaiting_input` (`asked`), and a `failed` run (`answered`).
    - Follow the property-test rules at the top of this file. Report a counterexample; never weaken a property.
    - **Property 11: Displayed stage status and current step**
    - **Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.14**
  - [x] 17.5 Show the `answered` status in the Stage_List
    - `src/components/molecules/StageList.tsx` and `src/components/organisms/RunScreen.tsx`: the icon map gains `answered` with the lucide `MessageCircleReply` (check the name in the installed `lucide-react`); `RunScreen` builds each row's label from `labels.attemptStatus[status]` for the nine values and `labels.answeredLabel` for `answered`, and its tone from `STAGE_STATUS_TONE`. Keep the throw-naming-the-key lookup rule (`Object.hasOwn`).
    - Tests: extend `src/components/molecules/__tests__/run-screen-molecules.test.tsx` (an `answered` row shows its label, a neutral tone class and no amber class; `currentStage` `null` gives no `aria-current`) and `src/components/organisms/__tests__/RunScreen.test.tsx` (labels bundle includes `answeredLabel`). Add an `answered` row to the gallery sample `stageList` in `src/app/dev/components/samples.ts` and keep the gallery test passing.
    - Run `npx vitest run` on those files and `npm run typecheck`.
    - _Requirements: 16.1, 16.5, 16.14_
  - [x] 17.6 Keep the answer text and hide the cancel message
    - `src/components/organisms/QuestionPanel.tsx`: add the prop `onAnswered(interruptId: string)`, call it when `answerAction` returns `answered`, and stop rendering `answerSent` inside the panel (it still disables the form).
    - `src/components/organisms/RunScreen.tsx`: add the `answeredQuestionId` state and a polite live region under the Run_Status chip that shows `labels.answerSent` while the state is set and not cleared; clear it as design.md "Run_Page state in RunScreen" says. Render the `cancelRun` message only while the view's status is not terminal.
    - Update the tests that expected `answerSent` inside the panel (`question-panel.test.tsx`) and add to `RunScreen.test.tsx`: the sent text stays after a poll moves the run to `running`, clears on a terminal poll and on a poll with a different question id, and stays on a poll with the same id; the cancel message shows while `running` and is gone after a Terminal_Status poll.
    - Run `npx vitest run` on those files and `npm run typecheck`.
    - _Requirements: 16.6, 16.7, 16.14, 7.7_
  - [x] 17.7 Move focus in the cancel confirmation
    - `src/components/organisms/CancelControl.tsx`: refs and effects as in design.md "CancelControl focus"; check in the installed shadcn `Button` that it forwards `ref`.
    - Extend `src/components/organisms/__tests__/CancelControl.test.tsx` with `@testing-library/user-event` if installed (otherwise `fireEvent` and `document.activeElement`): opening focuses "Keep the run", closing with it focuses "Cancel run", `cancelYes` moves no focus. Keep every existing assertion.
    - Run `npx vitest run src/components/organisms/__tests__/CancelControl.test.tsx`.
    - _Requirements: 16.8, 16.9, 16.14_
  - [x] 17.8 Link the Measure_Box message to the topic field
    - `src/components/organisms/MeasureBox.tsx`: give the `FieldError` a stable id from `useId()` and set `aria-describedby` on the topic field only while a message shows.
    - Extend `src/components/organisms/__tests__/measure-box.test.tsx`: after a validation text and after a refusal, the topic field's `aria-describedby` equals the message element's id; with no message the attribute is absent. Keep every existing assertion.
    - Run `npx vitest run src/components/organisms/__tests__/measure-box.test.tsx src/components/organisms/__tests__/form-organisms.test.tsx`.
    - _Requirements: 16.10, 16.14_
  - [x] 17.9 Add the navigation links
    - `src/app/page.tsx`: when `signedIn`, pass a `header` to `PageShell` with a `next/link` to `/dashboard` and the text of `nav.dashboard_link`. `src/app/dashboard/page.tsx`: the `header` shows a `next/link` to `/` with the text of `nav.new_run_link` beside the sign-out control. The text comes from `copy()` on the server. No colour work.
    - Tests: a Landing_Page test that the link exists when signed in and not when signed out, and extend `src/app/dashboard/__tests__/page.test.tsx` for the Dashboard link (mocked `copy` echoes the key; `href` is asserted). Keep every existing assertion.
    - Run `npx vitest run` on those files and `npm run typecheck`.
    - _Requirements: 16.11, 16.12, 16.14_
- [x] 18. Checkpoint 4: follow-up verified
  - Run `npm test` once (no other agent is running tests) and `npm run typecheck`; both pass. Confirm by diff that no value in `app-config/pipeline-runtime.yaml` and no existing value in `app-config/copy-text.yaml` changed. Fix only fixture breakage caused by this follow-up; never weaken a property.
  - _Requirements: 16.14, 16.15_
- [x] 19. Follow-up handover addendum
  - Report the files to commit (confirm against `git status`) and the three Drafted_Chrome_Keys with their committed text.
  - List for the owner the manual re-check: cancel a run while it waits for an answer and reload (the Interview slot reads "Cancelled", no current-step mark); answer a question and watch the slot read "Answered" and the sent text stay until the next state; cancel a running run and see the message disappear when the poll shows the terminal status; open and close the cancel confirmation with the keyboard; trigger a Measure_Box refusal with a screen reader or the devtools accessibility tree; follow both new links.
  - _Requirements: 12.4, 16.13_
## Notes

- No sub-task is marked optional. This follows the convention of the ui-shell and pipeline-skeleton plans, where every test task is required.
- This spec adds no migration, so no task runs `npx supabase db reset`; checkpoint 3 runs `npx supabase test db` only to show the database suite is unchanged.
- Tasks 1.1, 1.3 and 1.4 all edit `src/lib/config/__tests__/arbitraries.ts`, and tasks 1.3 and 1.4 both edit `copy-text.yaml` and `copy.ts`, so they run in separate waves.
- Properties 2, 5 and 6 share `project.property.test.ts`, Properties 3 and 4 share `run-poller.property.test.ts`, and Properties 8 and 9 share `pending-request.property.test.ts`; the tasks that write each file run in separate waves.
- Task 1.3 removes `pipeline_pending` together with the page that read it, so typecheck never breaks between tasks. Until task 7.4, the signed-in Generate still redirects to `/generate`, which then redirects to `/`.
- Until the owner sets `ui.poll_interval_seconds` and writes `pipeline_run.stub_run_notice`, every Run_Page shows the segment error view naming the key, and until the `runs.*` keys are set the Measure_Box shows `errors.page_config`. This is expected behavior, not a bug.

- Task 17 follow-up notes: Tasks 17.3 and 17.5 leave typecheck errors until both are done (the `RunScreenView` status type changes), so each runs only its own tests and `npm run typecheck` runs in 17.5. 17.4 and 17.3 both involve `project.property.test.ts`, 17.5 and 17.6 both edit `RunScreen.tsx`, and 17.1 edits the copy files that 17.9 reads, so these run in separate waves.
## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.3", "2.7", "2.9"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.2", "2.4", "2.5", "2.8", "2.10", "4.1"] },
    { "id": 2, "tasks": ["1.4", "2.6", "4.3"] },
    { "id": 3, "tasks": ["1.5", "3.1", "4.2"] },
    { "id": 4, "tasks": ["3.2", "3.5"] },
    { "id": 5, "tasks": ["3.3"] },
    { "id": 6, "tasks": ["3.4"] },
    { "id": 7, "tasks": ["5"] },
    { "id": 8, "tasks": ["6.1", "7.1"] },
    { "id": 9, "tasks": ["6.2", "6.3", "7.2", "7.4"] },
    { "id": 10, "tasks": ["6.4", "7.3", "7.5", "8.1"] },
    { "id": 11, "tasks": ["8.2"] },
    { "id": 12, "tasks": ["9"] },
    { "id": 13, "tasks": ["10.1", "11.3"] },
    { "id": 14, "tasks": ["10.2", "10.4", "10.6", "11.4"] },
    { "id": 15, "tasks": ["10.3", "10.5", "10.7", "10.8"] },
    { "id": 16, "tasks": ["10.9", "11.1", "12.1"] },
    { "id": 17, "tasks": ["11.2", "12.2", "13.1", "13.2"] },
    { "id": 18, "tasks": ["13.3"] },
    { "id": 19, "tasks": ["14"] },
    { "id": 20, "tasks": ["15"] },
    { "id": 21, "tasks": ["16"] },
    { "id": 22, "tasks": ["17.1", "17.2", "17.7", "17.8"] },
    { "id": 23, "tasks": ["17.3", "17.5", "17.9"] },
    { "id": 24, "tasks": ["17.4", "17.6"] },
    { "id": 25, "tasks": ["18"] },
    { "id": 26, "tasks": ["19"] }
  ]
}
```
