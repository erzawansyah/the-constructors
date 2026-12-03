# Design Document

> Note: the Stage_List / StageList parts of this spec are superseded by the visual-committee spec (CommitteeBench, FloorCard, MinutesList). `run_page.succeeded_body` will be removed by report-and-review task 9.5.

## Overview

The run screen joins the ui-shell screens to the pipeline-skeleton backend. A Creator types a topic and picks a role in the Measure_Box, presses Generate, lands on `/runs/[id]`, watches the eight Stage_Slots update by polling, answers the open Stage_Question, can cancel the run, and sees how it ended. The Dashboard gains a Run_List. A signed-out visitor keeps the typed text and role in the tab's sessionStorage through sign-up or sign-in and finds them restored on the Landing_Page. The `/generate` placeholder is retired.

Every Stage_Implementation is still a Stub_Stage. This design adds screens, wiring, copy keys and one config key. It adds no table, RPC, column or migration (Requirement 14.3). The only change to the Run_Read_Model is the new `requestText` field, read from the existing `request_text` column (Requirement 14.6).

### Scope

In scope: the Landing_Page Generate flow (signed in and signed out), the Pending_Request in sessionStorage, the `/generate` redirect, the Run_Page with Stage_List, Question_Panel, Cancel_Control, Terminal_Panel, Stub_Notice and Run_Poller, the poll endpoint, the Run_List on the Dashboard, a client sign-out control that clears the Pending_Request, the copy keys of the approved table, the `ui.poll_interval_seconds` key, the Component_Gallery samples, and the tests.

Out of scope (requirements "Dependencies and sequencing"): real agent stages, the report view, item review, publishing, Supabase Realtime, a Free_Text_Answer length limit, and any database change.

### Verified facts this design relies on

Checked against the code in the workspace and the Next.js docs for v16.4.5 (Context7, `/vercel/next.js`), with Next.js 16.4.6 installed.

- **Server actions from the client run one at a time.** The Next.js client dispatches Server Actions sequentially per client and the docs recommend a Route Handler for non-mutation requests ([Server Actions guide, "Sequential dispatch on the client"](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/server-actions.mdx)). A poll built as a server action would queue an answer or a cancel behind it, so the poll uses a GET Route Handler and the mutations stay server actions. Content was rephrased for compliance with licensing restrictions.
- **Route Handlers can read cookies** through `cookies()` from `next/headers`, so `createClient()` in `src/lib/supabase/server.ts` gives the Creator's Session_Client inside a GET handler ([route.ts reference](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/03-api-reference/03-file-conventions/route.mdx)).
- **Server actions reach client components as props.** The repo already does this: `src/app/s/[token]/page.tsx` binds `submitResponse` and passes it down; `MeasureBox` receives `action`. A client module never imports a `"use server"` file directly, because the import-graph walk in `src/agents/__tests__/import-graph.ts` does not stop at `"use server"` files and `src/app/actions/pipeline-run.ts` reaches `admin.ts` and `copy.ts`. This design keeps that rule.
- **Import-graph semantics.** `import type` creates no edge. A client module may use a type from `src/pipeline/` but no value.
- **`request_text` is nullable.** `supabase/migrations/20261201134626_pipeline_skeleton.sql` adds `request_text text` with no `not null`, so runs created before that migration can hold `null`. `start_run` always writes it.
- **`isSafeReturnPath("/")` is true**, so `resolveReturnPath("/")` returns `/` and `signUpHref("/", role)` builds `/sign-up?role=<role>&next=%2F`. Sign-up and sign-in already redirect to `next` (`src/app/actions/auth.ts`), and the sign-up page's link to sign-in carries `next` through `signInHref(rawNext)`.
- **Sign-out is a server action** (`signOut` in `src/app/actions/auth.ts`, `auth.signOut()` then `redirect("/")`), used only through `SignOutHeader` in `src/app/dashboard/_lib/sign-out-header.tsx`, a server component holding `<form action={signOut}>`. The server cannot touch sessionStorage.
- **Theme tokens** in `src/app/globals.css`: `accent` (indigo), `kept` (green), `dropped` (muted red), `waiting` (amber), plus the shadcn neutrals. `StatusLabel` shows the class pattern (`border-waiting/40 bg-waiting/15`).
- **`toRunView` casts** the database `stage_results.status` to `StageAttemptStatus` without checking, so an unknown value can reach the page. Requirement 5.6 handles it.

## Architecture

### Module map

```mermaid
flowchart TD
  subgraph browser["Client components (use client)"]
    MB[MeasureBox]
    PR[pending-request.ts]
    RS[RunScreen]
    POLL[run-poller.ts]
    QP[QuestionPanel]
    CC[CancelControl]
    SOB[SignOutButton]
  end
  subgraph server["Server (pages, actions, route handler)"]
    LP["app/page.tsx (Landing_Page)"]
    GEN["actions/generate.ts: generateRun"]
    PRA["actions/pipeline-run.ts: startRun, cancelRun, answerInterrupt"]
    RP["app/runs/[id]/page.tsx (Run_Page)"]
    API["app/api/runs/[id]/route.ts (GET poll)"]
    PROJ["lib/run-screen/project.ts (server-only)"]
    RM["pipeline/read-model.ts: getRunView, renderFailureText"]
    DB["app/dashboard/page.tsx (Run_List + scales)"]
    COPY["copy() / get()"]
  end
  VIEW["lib/run-screen/view.ts (pure, client-safe)"]
  LP -- props: texts, signedIn, signUpHrefs, generateRun --> MB
  MB --> PR
  SOB --> PR
  GEN --> PRA
  RP --> RM
  RP --> PROJ
  API --> RM
  API --> PROJ
  PROJ --> COPY
  PROJ --> VIEW
  RP -- props: labels, initial view, interval, actions --> RS
  RS --> POLL
  POLL -- fetch GET --> API
  RS --> QP
  RS --> CC
  QP -. answerInterrupt prop .-> PRA
  CC -. cancelRun prop .-> PRA
  RS --> VIEW
  DB --> VIEW
```

- **Server by default.** Pages, the poll Route Handler, the projection and every copy read run on the server.
- **Client only for interaction:** `MeasureBox` (existing, changed), `RunScreen` with its poller, `QuestionPanel`, `CancelControl`, `SignOutButton`. They get every text through props or through the poll response (Requirement 12.7) and get server actions only as props.
- **One pure, client-safe module** `src/lib/run-screen/view.ts` holds the display types, the terminal-status list, the poll stop decision, the attempt-status key list, the Run_List order function and the status-to-tone maps. It has no value import from `src/pipeline/`, `src/lib/copy/` or Supabase.
- **One server-only projection** `src/lib/run-screen/project.ts` turns a `RunView` into the `RunScreenView` the browser receives. The pure core takes its text resolvers as arguments, so it can be property-tested without config files.

### Flow: signed-out Generate and return (Requirement 2)

```mermaid
sequenceDiagram
  participant V as Visitor tab
  participant MB as MeasureBox (client)
  participant SS as sessionStorage (this tab)
  participant S as Server
  V->>MB: types text, picks role, presses Generate
  MB->>MB: validate (non-empty text, role chosen)
  alt signedIn prop is false
    MB->>SS: savePendingRequest({requestText, creatorRole})
    MB->>V: navigate to signUpHrefs[role] = /sign-up?role=<role>&next=%2F
  else signedIn prop is true
    MB->>S: generateRun(text, role) (POST body only)
    S-->>MB: signed_out + signUpHref (session ended, Requirement 1.8)
    MB->>SS: savePendingRequest(...)
    MB->>V: navigate to signUpHref
  end
  V->>S: sign-up (or sign-in via link, next=/ kept)
  S-->>V: redirect to /
  V->>S: GET / (signed in)
  S-->>MB: props signedIn=true
  MB->>SS: readPendingRequest()
  MB->>V: fills text and role, shows measure.restored_notice
  V->>MB: presses Generate
  MB->>S: generateRun(text, role) -> startRun
  S-->>MB: started, runId
  MB->>SS: clearPendingRequest()
  MB->>V: router.push(/runs/runId)
```

### Flow: Run_Page polling (Requirement 6)

```mermaid
sequenceDiagram
  participant B as RunScreen (client)
  participant H as GET /api/runs/[id]
  participant RM as getRunView (Session_Client)
  participant P as projectRunView
  Note over B: first view comes from the server render
  loop while not terminal and mounted
    B->>B: wait Poll_Interval (setTimeout after the previous poll settles)
    B->>H: fetch (cache: no-store)
    H->>RM: getRunView(id)
    alt null
      H-->>B: 200 {kind: not_found}
      B->>B: show Run_Not_Found_View, stop
    else view
      H->>P: project
      alt projection ok
        H-->>B: 200 {kind: view, view}
        B->>B: replace view, hide poll error, stop if terminal
      else ConfigError or page-stopping error
        H-->>B: 200 {kind: reload}
        B->>B: router.refresh() so the server render throws into error.tsx, stop
      end
    else read error
      H-->>B: 500 (no body text shown)
      B->>B: keep last view, show run_page.poll_error, keep polling
    end
  end
```

### Directory layout changed by this spec

| Path | Change |
| --- | --- |
| `src/app/page.tsx` | Remove the `generate` action and `GENERATE_PATH`; read the session; pass `signedIn`, `signUpHrefs`, `restoredNotice` and `generateRun` to `MeasureBox` |
| `src/app/actions/generate.ts` | New `"use server"`: `generateRun` (session check, then `startRun`) |
| `src/components/organisms/MeasureBox.tsx` | Call `generateRun`, show refusals, restore the Pending_Request |
| `src/lib/pending-request/pending-request.ts` | New, client-safe: save, read and clear the Pending_Request in an injected `Storage` |
| `src/components/organisms/SignOutButton.tsx` | New client organism: clears the Pending_Request, then calls the `signOut` action prop |
| `src/app/dashboard/_lib/sign-out-header.tsx` | Render `SignOutButton` with `action={signOut}` instead of the bare form |
| `src/app/generate/page.tsx` | Replaced by `redirect("/")` |
| `src/app/generate/error.tsx` | Removed |
| `src/lib/supabase/proxy.ts` | `PROTECTED_PREFIXES = ["/dashboard", "/runs"]` |
| `src/app/runs/[id]/page.tsx`, `src/app/runs/[id]/error.tsx` | New Run_Page and its segment error view |
| `src/app/api/runs/[id]/route.ts` | New GET poll endpoint |
| `src/lib/run-screen/view.ts` | New pure, client-safe module |
| `src/lib/run-screen/project.ts` | New server-only projection and label bundle |
| `src/lib/run-screen/run-poller.ts` | New `"use client"` hook `useRunPoller` plus the pure loop `createPollLoop` |
| `src/lib/run-screen/run-date.ts` | New server-only `formatRunDate` for the Run_List created line |
| `src/lib/run-screen/answer.ts` | New pure answer builder (client-safe) |
| `src/components/atoms/RunStateChip.tsx` | New atom |
| `src/components/molecules/StageList.tsx`, `TerminalPanel.tsx`, `RunNotFound.tsx`, `StubNotice.tsx` | New presentational molecules |
| `src/components/organisms/RunScreen.tsx`, `QuestionPanel.tsx`, `CancelControl.tsx` | New client organisms |
| `src/components/organisms/RunList.tsx` | New presentational organism (server-rendered) |
| `src/app/dashboard/page.tsx` | Add the Run_List and both section headings |
| `src/pipeline/read-model.ts` | Add `requestText` (Requirement 14.6) |
| `src/lib/config/schemas/runtime.ts`, `app-config/pipeline-runtime.yaml`, `app-config/README.md` | Add `ui.poll_interval_seconds` |
| `src/lib/config/schemas/copy.ts`, `app-config/copy-text.yaml` | Add the approved keys; remove `pipeline_pending` |
| `src/app/dev/components/` | New gallery samples |
| `.kiro/steering/ui-components.md` | Proxy paragraph and `error.tsx` list |

## Components and Interfaces

### Landing_Page and `generateRun` (Requirements 1, 2.1, 2.10, 3.4)

`src/app/page.tsx` keeps the catalog and drops the `generate` action, `GENERATE_PATH` and the `/generate` comment. Inside `withConfigErrorSurfaced` it adds:

```ts
const supabase = await createClient();
const { data } = await supabase.auth.getClaims();
const signedIn = Boolean(data?.claims);
const signUpHrefs = {
  scientist: signUpHref(LANDING_PATH, "scientist"),
  business: signUpHref(LANDING_PATH, "business"),
}; // "/sign-up?role=scientist&next=%2F" and the business form
```

`LANDING_PATH = "/"`. The hrefs are built from the role alone, so no Request_Text can enter them (Property 6). `signedIn` is a hint for the client. It decides whether the text is sent to the server at all; it grants nothing, because `generateRun` and `startRun` check the session again.

`src/app/actions/generate.ts`:

```ts
"use server";
export type GenerateResult =
  | StartRunResult                                   // started | refused (unchanged)
  | { status: "signed_out"; signUpHref: string };

export async function generateRun(requestText: unknown, creatorRole: unknown): Promise<GenerateResult>;
```

1. `supabase.auth.getUser()` through the Session_Client. With no user it returns `{ status: "signed_out", signUpHref: signUpHref("/", creatorRole) }` (`signUpHref` drops an invalid role) and reads nothing else. This is the path of Requirement 1.8; the Measure_Box never shows `pipeline_run.start_error` for a missing session.
2. Otherwise it returns `startRun(String(requestText), String(creatorRole))` unchanged (Requirement 14.1). A non-string `requestText` becomes `""` before the call, which `start_run` refuses as `empty`.
3. It writes no log line. It never puts `requestText` into an error, a URL or a redirect.

`generateRun` only calls the existing Start_Path, so `startRun` is unchanged (Requirement 14.4) and `admin.ts` keeps its two importers (the existing test in `client-boundary.test.ts` checks direct importers).

### Measure_Box (Requirements 1, 2.3, 2.4, 2.7)

New props (all texts resolved by the page):

```ts
export type MeasureBoxProps = {
  heading: string;
  roleLabels: { scientist: string; business: string };
  generateLabel: string;
  validationMessage: string;          // measure.validation_empty
  restoredNotice: string;             // measure.restored_notice
  signedIn: boolean;
  signUpHrefs: { scientist: string; business: string };
  generate: (requestText: string, creatorRole: CreatorRole) => Promise<GenerateResult>;
};
```

Behavior:

- **Validation (1.6).** An empty or whitespace-only text or no role shows `validationMessage`, calls nothing, keeps both fields.
- **Pending state (1.5).** `useTransition`; Generate is `disabled` while `isPending`, which also covers the navigation after `started`.
- **Clear before retry (1.7).** The refusal message is cleared when a new call starts.
- **Signed in.** `generate(text, role)`. On `started`: `clearPendingRequest(window.sessionStorage)` (2.7), then `router.push(\`/runs/${encodeURIComponent(runId)}\`)` (1.2). On `refused`: show `message` unchanged with `FieldError`, keep text and role (1.3, 1.4). On `signed_out`: the signed-out path below.
- **Signed out (2.1).** `savePendingRequest(window.sessionStorage, { requestText: text, creatorRole: role })`, then `router.push(signUpHrefs[role])`. The text is not sent to the server on this path.
- **Restore (2.3, 2.4).** In a `useEffect` on mount, when `signedIn` is true and `readPendingRequest(window.sessionStorage)` returns a value, set the text and role and show `restoredNotice` in a polite live region. No run starts until Generate is pressed. The effect runs only on the client, so server and client HTML match on hydration.
- The form keeps the `topic` and `role` field names but no longer posts a form to the server; `submit` calls `generate` with the state values.

### Pending_Request (Requirements 2.5, 2.6, 2.9, 2.11, 2.12)

`src/lib/pending-request/pending-request.ts`, no directive, no server import, so it is usable from client modules and from tests:

```ts
export const PENDING_REQUEST_KEY = "the-constructors.pending-request";
export type PendingRequest = { requestText: string; creatorRole: "scientist" | "business" };
type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function savePendingRequest(store: SessionStore, value: PendingRequest): void;
export function readPendingRequest(store: SessionStore): PendingRequest | null;
export function clearPendingRequest(store: SessionStore): void;
```

- **Format.** `JSON.stringify({ v: 1, requestText, creatorRole })`. `readPendingRequest` returns `null` for no entry, unparsable JSON, a wrong `v`, a non-string or whitespace-only `requestText`, or a role other than the two roles. It does not remove an invalid entry, so only 2.7, 2.11 and the end of the tab's session remove the key (2.12). A later save overwrites it.
- **Only sessionStorage (2.9).** Callers always pass `window.sessionStorage`. The module never touches `document.cookie` or `localStorage`; a test with spies checks this (Requirement 15.7).
- **No expiry (2.12).** The stored object has no timestamp and the reader checks none.
- **Storage errors.** `setItem` can throw (storage disabled or full). `savePendingRequest` lets the error through; the Measure_Box catches it and still navigates to sign-up, so the visitor can sign up but retypes the text. Nothing is logged.

**How the Request_Text stays out of URLs, logs and rows (2.5, 2.6):**

| Channel | Why the text cannot appear |
| --- | --- |
| URL, query string, redirect target | The sign-up target comes from `signUpHrefs[role]` or `signUpHref("/", role)`, built from the role only. `next` is the constant `/`. The Landing_Page has no query. |
| `Referer` | Every URL the visitor loads on this path (`/`, `/sign-up?role=…&next=%2F`, `/sign-in?next=%2F`) is free of the text, so no `Referer` can carry it. |
| Server and proxy logs | On the signed-out path no request carries the text: it goes from React state straight to sessionStorage. The proxy logs nothing about requests. `generateRun` logs nothing. `startRun` logs only RPC error messages and logs no Request_Text (pipeline-skeleton fact). |
| Database rows | Only `start_run`, called by `startRun` after a session check, writes `request_text`. |
| Cookies, localStorage, server stores | Not used (2.9). |

When the `signedIn` hint is stale (session ended after the page rendered), the text travels once in the POST body of `generateRun`, which checks the session first, returns `signed_out` and neither logs nor stores it. The POST goes to `/`, so the URL carries no text.

**Sign-in link from sign-up (2.8).** Both pages are in the same tab, so sessionStorage is unchanged, and `signInHref(rawNext)` carries `next=/`.

### Sign-out clears the Pending_Request (Requirement 2.11)

`signOut` runs on the server and cannot clear browser storage, so the clearing happens in the browser just before the action runs:

```tsx
// src/components/organisms/SignOutButton.tsx
"use client";
export function SignOutButton({ label, action }: { label: string; action: () => Promise<void> }) {
  return (
    <form
      action={async () => {
        clearPendingRequest(window.sessionStorage);
        await action(); // server action: auth.signOut(), redirect("/")
      }}
    >
      <Button type="submit" variant="outline" size="sm">{label}</Button>
    </form>
  );
}
```

`SignOutHeader` stays a server component and renders `<SignOutButton label={label} action={signOut} />`, so `signOut` reaches the client only as a prop. `clearPendingRequest` swallows a storage error (it can only make the key absent). The key is cleared even if the sign-out request then fails; the Pending_Request is a convenience, and losing it costs a retype. Every current sign-out control is `SignOutHeader`, so both Dashboard pages are covered. Signing out in another tab does not clear this tab's storage, because sessionStorage is per tab; the restore only fills the box for a signed-in Creator (2.3).

### `/generate` retirement (Requirement 3)

- `src/app/generate/page.tsx` becomes `export default function GenerateRedirect() { redirect("/"); }` with no copy read (3.1). `src/app/generate/error.tsx` is deleted (3.2).
- `src/lib/supabase/proxy.ts`: `PROTECTED_PREFIXES = ["/dashboard", "/runs"] as const` and its comment updated (3.3, 4.3). A signed-out request for `/generate` passes the proxy and meets the page redirect.
- `src/lib/supabase/proxy.test.ts`: `/generate` and `/generate/abc` move from the protected list to the pass-through list, the `/generate?a=1` redirect case becomes `/runs/x?a=1`, `/runs` and `/runs/x` join the protected and signed-in pass-through lists, and `/runsx` joins the non-protected list (3.5, 15.5). Every other assertion stays.
- `src/lib/auth/__tests__/auth-links.test.ts`: the sample path `/generate` becomes `/runs/x` in the three assertions, same expectations otherwise (3.5).
- Copy: remove `pipeline_pending` from `copy-text.yaml`, from `copySchema`, from `arbitraries.ts` (`["pipeline_pending.body", "text"]`) and from `OWNER_TEXTS` in `owner-texts.test.ts`, in one change (3.7).
- `.kiro/steering/ui-components.md`: the proxy paragraph reads "redirects signed-out requests for `/dashboard/**` and `/runs/**`"; the `error.tsx` list becomes `src/app/error.tsx`, `dashboard`, `runs/[id]`, `s/[token]` (3.6).
- The task report states that ui-shell Requirements 4.3 to 4.5 are superseded; no file under `.kiro/specs/ui-shell/` changes (3.8).

### Run_Read_Model change (Requirements 5.9, 14.6)

In `src/pipeline/read-model.ts`:

- `RunRow` gains `request_text?: string | null`.
- `RunView` gains `requestText: string | null`.
- `toRunView` sets `requestText: typeof run.request_text === "string" ? run.request_text : null`.
- `getRunView` selects `"status, current_stage, early_end_outcome, failure_reason, request_text"`.

`null` covers rows from before the pipeline-skeleton migration, where the column is null, and existing test fixtures that omit the field, so every existing test of `toRunView` and `getRunView` keeps passing (14.4). The select still names no `resume_state`, `worker` or `error_message` column. No other function in `src/pipeline/` or `src/app/actions/pipeline-run.ts` changes.

### Display model: `src/lib/run-screen/view.ts` (pure, client-safe)

```ts
import type { RunStatus } from "@/pipeline/state-machine";   // type-only, no graph edge
import type { StageName } from "@/pipeline/registry";

export const TERMINAL_RUN_STATUSES = ["succeeded", "failed", "cancelled"] as const satisfies readonly RunStatus[];
export const RUN_STATUSES = ["queued", "running", "awaiting_input", "succeeded", "failed", "cancelled"] as const satisfies readonly RunStatus[];
export const ATTEMPT_STATUS_VALUES = [
  "not_started", "running", "succeeded", "failed", "asked",
  "ended_early", "looped_back", "abandoned", "cancelled",
] as const;
export type DisplayAttemptStatus = (typeof ATTEMPT_STATUS_VALUES)[number];

export function isTerminalStatus(s: RunStatus): boolean;
export const shouldStopPolling = isTerminalStatus;

export type TerminalDisplay =
  | { kind: "succeeded"; body: string }
  | { kind: "early_end"; heading: string; body: string; stageLine: string }
  | { kind: "failed"; body: string; configFileLine: string | null }
  | { kind: "cancelled" };

export type RunScreenView = {
  status: RunStatus;
  currentStage: StageName | null;
  isStubRun: boolean;
  stages: Array<{ name: StageName; status: DisplayAttemptStatus }>;
  openQuestion: { id: string; stage: StageName; question: string; options: string[] | null } | null;
  terminal: TerminalDisplay | null;
};

export type PollResult =
  | { kind: "view"; view: RunScreenView }
  | { kind: "not_found" }
  | { kind: "reload" };

export type RunScreenLabels = {
  runStatus: Record<RunStatus, string>;                 // pipeline_run.status_*
  attemptStatus: Record<DisplayAttemptStatus, string>;  // run_page.attempt_status.*
  stageNames: Record<StageName, string>;                // stage_names.*
  heading: string; stagesHeading: string; currentStepLabel: string;
  questionHeading: string; answerOptionsLabel: string; answerTextLabel: string;
  answerSubmit: string; answerEmpty: string; answerSent: string;
  cancelButton: string; cancelPrompt: string; cancelYes: string; cancelNo: string;
  pollError: string; notFound: string; backToDashboard: string;
  stubNotice: string;                                   // pipeline_run.stub_run_notice
};

export type Tone = "neutral" | "active" | "waiting" | "kept" | "dropped";
export const RUN_STATUS_TONE: Record<RunStatus, Tone>;
export const ATTEMPT_STATUS_TONE: Record<DisplayAttemptStatus, Tone>;

export type RunListRow = { id: string; status: RunStatus; requestText: string | null; createdAt: string };
export function orderRunList<T extends { status: RunStatus; createdAt: string }>(rows: readonly T[]): T[];
```

- `RUN_STATUS_TONE`: `awaiting_input` is `waiting` (5.7), `queued` and `running` are `active`, `failed` is `dropped`, `succeeded` and `cancelled` are `neutral`. A `succeeded` run is not green because a Stub_Run or an early end also ends `succeeded` and must not read as a finished scale (pipeline-skeleton owner decision 9, `run_page.succeeded_body` note).
- `ATTEMPT_STATUS_TONE`: `asked` is `waiting` (5.7), `running` is `active`, `succeeded` is `kept`, `failed` is `dropped`, the rest are `neutral`.
- `orderRunList` returns a new array: all runs whose status is not terminal, then all terminal runs; inside each group, descending by `Date.parse(createdAt)`, with ties kept in input order (`Array.prototype.sort` is stable). An unparsable `createdAt` throws naming the value, because the column is `not null` timestamptz and a bad value means a broken read (11.3, 11.4, 11.10).
- A type-level test checks that `TERMINAL_RUN_STATUSES` and `RUN_STATUSES` cover `RunStatus` exactly, and that `ATTEMPT_STATUS_VALUES` equals `StageAttemptStatus | "not_started"`, so this module cannot drift from `src/pipeline/` without a compile error.

`RunScreenView` holds only what the Run_Page displays. It has no `loopRound`, `loopCounts`, `attempt`, `isStub` per slot, early-end `basis`, raw failure codes or config keys beyond the rendered text (13.7). The poll response carries no `requestText`, because the Request_Text never changes after the run starts; the page passes it once as a prop.

### Projection: `src/lib/run-screen/project.ts` (server-only)

```ts
import "server-only";

export const EARLY_END_COPY_MAP: Readonly<Record<string, CopyKeyPath>> = {
  existing_scale: "pipeline_run.early_end_existing_scale",
}; // built with Object.fromEntries; looked up with Object.hasOwn

export function earlyEndCopyKey(code: string): CopyKeyPath;  // throws naming the code (9.4)

export type ProjectionDeps = {
  text: (key: CopyKeyPath, values?: Record<string, string>) => string;  // copy()
  failureText: (f: RunFailure) => string;                                 // renderFailureText
  logMissingFailure: (runId: string) => void;                             // console.error
};

/** Pure core: RunView -> RunScreenView. */
export function projectRunView(runId: string, view: RunView, deps: ProjectionDeps): RunScreenView;

/** Server wrappers with the real copy(), renderFailureText and console.error. */
export function toScreenView(runId: string, view: RunView): RunScreenView;
export function runScreenLabels(): RunScreenLabels;
```

`projectRunView`:

1. **Stages (5.2 to 5.6).** Maps `view.stages` in their order (the Run_Read_Model already returns Stage_Order) to `{ name, status }`. If a `status` is not in `ATTEMPT_STATUS_VALUES` it throws `Error('No run_page.attempt_status label for stage status "<status>".')`.
2. **Open question (7.1, 7.9, 7.11).** Copied only when `status === "awaiting_input"` and `view.openQuestion` exists; `null` otherwise.
3. **Terminal (9).** Only when the status is terminal:
   - `cancelled` gives `{ kind: "cancelled" }` (9.10).
   - `succeeded` with `terminal.earlyEnd` gives `early_end` with `heading = text("run_page.early_end_heading")`, `body = text(earlyEndCopyKey(code))` (9.3 to 9.5; a `null` key throws ConfigError) and `stageLine = text("run_page.early_end_stage_template", { stage: text(\`stage_names.${stage}\`) })` (9.2). `basis` is not read (9.6).
   - `succeeded` without one gives `{ kind: "succeeded", body: text("run_page.succeeded_body") }` (9.1).
   - `failed` with `terminal.failure` gives `body = failureText(failure)` and `configFileLine = failure.configFile ? text("run_page.failure_config_file_template", { file: failure.configFile }) : null` (9.7, 9.8).
   - `failed` without a failure gives `body = text("pipeline_run.failed_generic")` and calls `logMissingFailure(runId)`, which writes `[run-page] run <runId> is failed with no failure_reason` (9.9). The line holds the run id only, no Request_Text.
4. **Never copied:** `loopRound`, `loopCounts`, `stages[].attempt`, `stages[].isStub`, `basis`, `requestText` (the page adds it separately) (9.11, 13.7, 14.5).

Placeholders `{stage}` and `{file}` hold names, not metric numbers, so filling them on the server follows the raw-template rule in `ui-components.md`.

`runScreenLabels()` reads every label with `copy()`, including `pipeline_run.stub_run_notice` on every call (10.2), all six `pipeline_run.status_*`, all nine `run_page.attempt_status.*` and all eight `stage_names.*`. An unset key throws ConfigError.

### Run_Page: `src/app/runs/[id]/page.tsx` (Requirements 4, 5, 6.5, 6.6, 10, 13.7)

```ts
export const dynamic = "force-dynamic";
export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withConfigErrorSurfaced(async () => {
    const labels = runScreenLabels();                                    // 10.2: stub notice read every render
    const pollIntervalSeconds = get("runtime", "ui.poll_interval_seconds"); // 6.6
    const view = await getRunView(id);                                   // 4.1; a throw reaches error.tsx (4.6)
    if (view === null) return <PageShell><RunNotFound text={labels.notFound} backLabel={labels.backToDashboard} /></PageShell>; // 4.2
    const screen = toScreenView(id, view);
    return (
      <PageShell>
        <RunScreen
          runId={id}
          requestText={view.requestText}
          initialView={screen}
          labels={labels}
          pollIntervalSeconds={pollIntervalSeconds}
          answerAction={answerInterrupt}
          cancelAction={cancelRun}
        />
      </PageShell>
    );
  });
}
```

- Config and copy are read before the run, so an unset key stops every open of the page, including a not-found id (10.2, 10.3, 6.6). The error is turned into a plain `Error` by `withConfigErrorSurfaced` and shown by `src/app/runs/[id]/error.tsx`, which is `"use client"` and passes `{ error, reset }` to `PageErrorView` (4.4).
- `answerInterrupt` and `cancelRun` are passed as server-action props, never imported by a client module (13.3, 14.1).
- `getRunView` returns `null` for no session, an unknown id, an invalid uuid and a foreign run, and the page shows the same Run_Not_Found_View for all four (4.2).

### Poll endpoint: `src/app/api/runs/[id]/route.ts` (Requirements 6.4, 6.7, 6.9, 13.7)

```ts
export const dynamic = "force-dynamic";
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>;
```

1. `getRunView(id)`. If it throws, log `[run-poll] read failed for run <id>: <message>` and return status 500 with an empty body. The client treats it as a failed poll (6.7).
2. `null` returns `200 { kind: "not_found" }` (6.9).
3. Otherwise `toScreenView(id, view)`. A `ConfigError` or an `Error` from the projection (unknown attempt status, unknown early-end code, `renderFailureText` refusal) is logged with `surfaceConfigError`-style text (`[run-poll] <message>`) and returns `200 { kind: "reload" }`.
4. Success returns `200 { kind: "view", view }`.

Every response sets `Cache-Control: no-store`. The handler reads no `worker_state` (14.5) and never returns an error message to the browser. The path is under `/api`, not `/runs`, so the proxy does not redirect a signed-out poll to the sign-in HTML page; the handler answers `not_found` instead, because `getRunView` returns `null` without a session. The proxy still refreshes the session cookies on this path (its matcher covers it).

Why a Route Handler rather than a server action: server actions are dispatched one at a time per client, so a slow poll would delay an answer or a cancel. GET also matches the docs' advice for non-mutation requests.

### Run_Poller: `src/lib/run-screen/run-poller.ts` (Requirements 6.1 to 6.3, 6.7 to 6.11, 8.8)

Pure core plus a thin hook:

```ts
export type PollOutcome = PollResult | { kind: "error" };
export type PollLoopDeps = {
  poll: () => Promise<PollOutcome>;           // fetch + JSON parse; any throw or non-OK -> { kind: "error" }
  schedule: (fn: () => void, ms: number) => () => void;  // returns cancel
  intervalMs: number;
  onOutcome: (o: PollOutcome) => void;
};
export function createPollLoop(deps: PollLoopDeps): { start(): void; stop(): void };

// src/lib/run-screen/use-run-poller.ts ("use client")
export function useRunPoller(args: {
  runId: string; initialStatus: RunStatus; pollIntervalSeconds: number;
}): { view: RunScreenView | null; notFound: boolean; pollError: boolean };
```

Because `"use client"` applies to a whole file, the hook lives in `src/lib/run-screen/use-run-poller.ts` and the pure `createPollLoop` in `run-poller.ts` (no directive).

Loop rules:

- **Start.** If `shouldStopPolling(initialStatus)`, never schedule (6.3). Otherwise schedule the first poll after `intervalMs`, because the first view came from the server render.
- **One at a time (6.10).** The next poll is scheduled only after the current one settles (a `setTimeout` chain, not `setInterval`), so two requests never overlap.
- **Outcomes.** `view`: replace the view, clear the poll error (6.8); stop if the new status is terminal (6.2), otherwise schedule again. `not_found`: show Run_Not_Found_View and stop (6.9). `reload`: stop and call `router.refresh()`; the server render then throws the same error into `error.tsx`, so an unset key reached mid-run (for example `pipeline_run.early_end_existing_scale` on a real early end) shows the segment error view (9.5) instead of a poll error loop. `error`: keep the last view, show `run_page.poll_error`, schedule again (6.7).
- **Leave (6.11).** `stop()` cancels the pending timer and sets a stopped flag, so a response that arrives after unmount is ignored. The hook calls `stop()` in the `useEffect` cleanup.
- **Cancel on a `running` run (8.8).** Cancel does not touch the loop; polling continues until a terminal status arrives.
- **Interval.** `intervalMs = pollIntervalSeconds * 1000`. The value comes only from the page prop; there is no default.
- **Fetch.** `fetch(\`/api/runs/${encodeURIComponent(runId)}\`, { cache: "no-store", headers: { accept: "application/json" } })`. A non-OK status, a network error, a JSON parse error or a body that fails a small shape check all give `{ kind: "error" }`.

The `reload` behavior (that `router.refresh()` re-renders the server page and a thrown error reaches the segment `error.tsx`) is checked in the task with a dev-mode manual test and recorded in the task report, because it depends on Next.js runtime behavior that a unit test cannot show.

### RunScreen and its parts (Requirements 5, 7, 8, 9, 10)

`RunScreen` (client organism) props: `runId`, `requestText: string | null`, `initialView`, `labels`, `pollIntervalSeconds`, `answerAction`, `cancelAction`. It uses `useRunPoller` and renders, top to bottom:

1. Link to `/dashboard` with `labels.backToDashboard` (4.5).
2. `h1` `labels.heading`.
3. The Request_Text in a `<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{requestText}</p>`, rendered as a React text child, so HTML-like content shows literally (5.10, 5.11). When `requestText` is `null` (a pre-migration row) the paragraph is left out.
4. `RunStateChip` with `labels.runStatus[view.status]` and `RUN_STATUS_TONE[view.status]` (5.1, 5.7).
5. `StubNotice` with `labels.stubNotice` when `view.isStubRun` (10.1, 10.5, 10.6), above the Stage_List.
6. The poll error line `labels.pollError` when `pollError` (6.7, 6.8), in a polite live region.
7. `QuestionPanel` when `view.status === "awaiting_input"` and `view.openQuestion` is not `null`, keyed by `openQuestion.id` so a new question resets the form (7.1, 7.9, 7.11).
8. `StageList` (5.2 to 5.4, 5.7, 5.8).
9. `TerminalPanel` when `view.terminal` is not `null`.
10. `CancelControl` while the status is `queued`, `running` or `awaiting_input` (8.1, 8.2), and the last cancel message below it. The message sits in `RunScreen` state, so it stays visible after the control disappears on a terminal status.

When `notFound` is true (from a poll or from `cancelRun` returning `not_found`), `RunScreen` renders only `RunNotFound` (6.9, 8.7).

Every lookup into a label map uses `Object.hasOwn` and throws naming the missing key, like `DashboardList.lookup`.

**`RunStateChip` (atom).** `{ label: string; tone: Tone; icon?: LucideIcon }`. A `Badge` with token classes per tone: `waiting` uses `border-waiting/40 bg-waiting/15 text-foreground`, `kept` uses `kept`, `dropped` uses `dropped`, `active` uses `accent`, `neutral` uses `muted`. The icon is `aria-hidden`; the label carries the meaning.

**`StageList` (molecule).** `{ heading; currentStepLabel; currentStage: string | null; items: Array<{ key: string; name: string; statusLabel: string; tone: Tone; icon: DisplayAttemptStatus }> }`. An ordered list (`<ol>`) in the given order. Each row shows the name, a `RunStateChip`, and, for the row whose key equals `currentStage`, `aria-current="step"`, an accent left border and the visible `currentStepLabel` (5.8). Icons, all lucide: `CircleDashed` (not_started), `Loader` (running), `CircleCheck` (succeeded), `CircleX` (failed), `MessageCircleQuestion` (asked), `Flag` (ended_early), `Undo2` (looped_back), `CirclePause` (abandoned), `Ban` (cancelled). Icon names are checked against the installed `lucide-react` exports in the task. The Run_Page builds `items` from `view.stages` and `labels`; the molecule does no lookup.

**`QuestionPanel` (client organism, 7.1 to 7.8, 7.10).** Props: the texts, `stageName`, `question`, `options: string[] | null`, `interruptId`, `answerAction`. It shows `questionHeading`, the stage name, and the question text as a text child. With options, a shadcn `RadioGroup` under `answerOptionsLabel`, one item per option, keyed by index, value by index, display text the option string. Without options, an `Input` labeled `answerTextLabel`. The submit button `answerSubmit` calls `buildAnswer` from `src/lib/run-screen/answer.ts`:

```ts
export function buildAnswer(
  options: readonly string[] | null,
  input: { optionIndex: number | null; text: string },
): { ok: true; answer: string } | { ok: false };
```

With options it returns the option string at a valid index, otherwise `{ ok: false }`. Without options it returns the typed text unchanged when `text.trim() !== ""`, otherwise `{ ok: false }`. On `{ ok: false }` the panel shows `answerEmpty` and calls nothing (7.5). On `ok` it calls `answerAction(interruptId, answer)`; the string is sent as the JSON value, which the Answer_RPC compares with the `options` elements (7.4). `refused` shows the returned message and keeps the input (7.6); `answered` shows `answerSent` and disables the form (7.7). The button is disabled while the call runs (7.8).

**`CancelControl` (client organism, 8.1 to 8.6, 8.9).** Props: the four cancel texts, `runId`, `cancelAction`, `onResult(result: CancelRunResult)`. Activating `cancelButton` opens an inline confirmation (prompt, yes, no) and calls nothing (8.3). `cancelNo` closes it (8.4). `cancelYes` calls `cancelAction(runId)` and is disabled while the call runs (8.5, 8.9). `cancelled` and `refused` pass the message up to `RunScreen` (8.6); `not_found` makes `RunScreen` show `RunNotFound` (8.7). The confirmation is inline, not a modal dialog, so it needs no new shadcn component and stays readable at 360 px.

**`TerminalPanel` (molecule, 9).** Props: `terminal: TerminalDisplay`, `cancelledLabel: string`. `succeeded` shows `body`; `early_end` shows `heading`, `body`, `stageLine`; `failed` shows `body` and `configFileLine` when not `null`; `cancelled` shows only `cancelledLabel` (the `pipeline_run.status_cancelled` text) (9.10). It renders no stack trace, no `error_message` and no Worker_State data, because `TerminalDisplay` has no field for them (9.11).

**`StubNotice` (molecule).** `{ text }`, an `IconLabel` with lucide `FlaskConical` and the text, muted style.

**`RunNotFound` (molecule).** `{ text; backLabel }`, the not-found text and the Dashboard link.

### Dashboard Run_List (Requirement 11)

`src/app/dashboard/page.tsx` adds, before the scales section:

```ts
const runsRes = await supabase
  .from("pipeline_runs")
  .select("id, status, request_text, created_at");  // RLS: own rows only (11.2, 11.11)
if (runsRes.error !== null) throw new Error(`Could not load runs: ${runsRes.error.message}`); // 11.9
```

Each row is checked: `status` must be in `RUN_STATUSES`, else throw naming it. Rows become `RunListRow`, go through `orderRunList` (11.3, 11.4), and each gets `statusLabel = copy("pipeline_run.status_<status>")` and `createdLine = copy("dashboard.run_created_template", { date: formatRunDate(created_at) })`.

`RunList` (server-rendered presentational organism): `{ heading; emptyText; runs: Array<{ id; requestText: string | null; statusLabel; tone; createdLine }> }`. It renders `h2` `dashboard.runs_heading`, then either `dashboard.runs_empty` (11.7) or a `<ul>` whose items are `next/link` to `/runs/${encodeURIComponent(id)}` (11.6). Each item shows the Request_Text in `min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]` (11.8), a `RunStateChip`, and the created line (11.5). The existing `DashboardList` gets an `h2` `dashboard.scales_heading` above it (11.1). The page selects nothing else from `pipeline_runs` and reads no other table for the Run_List (11.11).

`formatRunDate(iso)` lives in the server-only module `src/lib/run-screen/run-date.ts` (first line `import "server-only"`), not in the client-safe `view.ts`, so no Client_Component can import it. Owner decided the format: date and time in UTC, in English, with an explicit ` UTC` suffix, for example `2 Dec 2026, 14:05 UTC`.

```ts
import "server-only";

const RUN_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** "2026-12-02T14:05:00Z" -> "2 Dec 2026, 14:05 UTC". Throws naming the value if it does not parse. */
export function formatRunDate(iso: string): string;
```

- It parses `iso` with `Date.parse`; a `NaN` result throws `Error('Unparsable run created_at "<iso>".')`, the same rule as `orderRunList`. Otherwise it returns `RUN_DATE_FORMAT.format(new Date(ms)) + " UTC"`.
- The fixed `timeZone: "UTC"` makes the output independent of the server's time zone, and the fixed locale makes it independent of the server's default locale. The ` UTC` suffix tells the Creator which zone the time is in, because the browser's zone is never used.
- **Data flow.** The Dashboard page (a server component) calls `formatRunDate(created_at)` for each row, puts the result into `{date}` of `dashboard.run_created_template` through `copy()`, and passes the finished `createdLine` string to `RunList`. `RunList` is server-rendered and receives no timestamp to format; no browser code formats a date.

### Config key `ui.poll_interval_seconds` (Requirement 6.5, 6.12)

`src/lib/config/schemas/runtime.ts`:

```ts
ui: z.strictObject({
  poll_interval_seconds: positiveNumber(),
}),
```

`app-config/pipeline-runtime.yaml` gains, after `runs`:

```yaml
ui:
  poll_interval_seconds: null        # positive number; Run_Page status poll interval
```

`app-config/README.md`: the file-table row for `pipeline-runtime.yaml` mentions the Run_Page poll interval, and the key table gains `ui.poll_interval_seconds | positive number (seconds)`. No recommended value is written anywhere (6.12).

## Follow-up changes after the manual test (Requirement 16)

These changes refine the sections above. They add no database object and no config key. They change `view.ts`, `project.ts`, five components, the Landing_Page and the Dashboard, and add three Drafted_Chrome_Keys (approved by the owner).

### Displayed_Stage_Status (Requirements 16.1 to 16.5)

**Cause.** `cancelRun` changes only `pipeline_runs.status`. The `stage_attempts` row of the Interview stays `asked`, so `getRunView` keeps returning `asked` for it, also after a reload. `answerInterrupt` likewise leaves the attempt `asked` until the worker resumes the stage. The projection must therefore read the Run_Status together with the attempt status. No database change is needed (Requirement 14).

`view.ts` (pure, client-safe) gains:

```ts
export const STAGE_DISPLAY_STATUS_VALUES = [...ATTEMPT_STATUS_VALUES, "answered"] as const;
export type StageDisplayStatus = (typeof STAGE_DISPLAY_STATUS_VALUES)[number];

/** 16.1, 16.2: only an `asked` slot depends on the Run_Status. */
export function displayStageStatus(attempt: DisplayAttemptStatus, run: RunStatus): StageDisplayStatus;
//  attempt !== "asked"            -> attempt
//  run === "awaiting_input"       -> "asked"
//  run === "cancelled"            -> "cancelled"
//  any other run status           -> "answered"

export const STAGE_STATUS_TONE: Record<StageDisplayStatus, Tone>; // ATTEMPT_STATUS_TONE plus answered: "neutral"
```

- `RunScreenView.stages[].status` becomes `StageDisplayStatus`. `ATTEMPT_STATUS_VALUES` stays the nine values, so Requirement 5.5 and the nine `run_page.attempt_status` keys are unchanged.
- `RunScreenLabels` gains `answeredLabel: string` (`run_page.answered_label`). The Run_Page builds a row's label from `labels.attemptStatus[status]` for the nine values and from `labels.answeredLabel` for `answered`.
- `cancelled` for an `asked` slot in a `cancelled` run reuses `run_page.attempt_status.cancelled`, so no second key is needed (16.1).
- `answered` is neutral: the user's part is done and the run is not waiting on them. The `asked` amber tone appears only while the run waits (Requirement 5.7 holds).
- The `StageList` icon for `answered` is the lucide `MessageCircleReply` (the name is checked against the installed `lucide-react` in the task).

`projectRunView` changes:

1. **Stages (5.2 to 5.6, 16.1, 16.2).** Each stage's status is validated against `ATTEMPT_STATUS_VALUES` as before (an unknown status still throws naming it), then mapped with `displayStageStatus(status, view.status)`.
2. **Current step (16.5).** `currentStage` is `view.currentStage` while the Run_Status is not terminal and `null` while it is terminal. `StageList` already shows no mark when `currentStage` is `null`, so it needs no logic change.
3. **Not changed:** open question, terminal display and the "never copied" list.

Because the projection runs on every page render and every poll, a reload of a cancelled run produces `cancelled` again without stored state (16.3).

### Run_Page state in `RunScreen` (Requirements 16.6, 16.7)

`RunScreen` keeps two more pieces of state:

- `answeredQuestionId: string | null`. `QuestionPanel` gets a prop `onAnswered(interruptId: string)`, called when `answerAction` returns `answered`. `RunScreen` sets the state and renders `labels.answerSent` in a polite live region directly under the Run_Status chip (the live region is always mounted; its content changes). `QuestionPanel` no longer renders `answerSent` itself; it still disables its form on `answered` (7.7 is refined by 16.6). The state clears when the current view is terminal, or when `view.status === "awaiting_input"` and `view.openQuestion.id !== answeredQuestionId`.
- The `cancelRun` message (existing state) is rendered only while `isTerminalStatus(view.status)` is false (16.7). The state is not cleared, only not rendered, so there is no extra effect.

Both rules read the current view, so a poll that shows a terminal status changes the screen with no extra request.

### CancelControl focus (Requirements 16.8, 16.9)

Two refs: one on the `cancelButton` and one on the `cancelNo` button. An effect that runs when the confirmation opens calls `cancelNoRef.current?.focus()`. `cancelNo` closes the confirmation and sets a `restoreFocus` flag; an effect after the render in which the cancel button is mounted again calls `cancelButtonRef.current?.focus()` and clears the flag. After `cancelYes` the flag is not set, so no focus is moved (the control disappears on a terminal status or the message shows). The shadcn `Button` forwards refs; the task checks this in the installed component.

### Measure_Box message link (Requirement 16.10)

The message already renders in a `FieldError`. The `FieldError` gets a stable `id` (`useId()` with a suffix) and the topic `Textarea`/`Input` gets `aria-describedby={message ? thatId : undefined}`. The same id serves the validation text and every refusal text, because one message state holds all of them (1.3, 1.6). The restored notice is not part of this rule.

### Navigation links (Requirements 16.11, 16.12)

- Landing_Page (`src/app/page.tsx`): when `signedIn`, it passes a `header` to `PageShell` with a `next/link` to `/dashboard` and the text of `nav.dashboard_link`, resolved on the server with `copy()`. A signed-out visitor sees no link.
- Dashboard (`src/app/dashboard/page.tsx`): the page `header` shows, next to the sign-out control, a `next/link` to `/` with the text of `nav.new_run_link`. `SignOutHeader` keeps its props; the page composes both in the `header` slot.
- Both links use the same link style as the existing Run_Page back link (`run_page.back_to_dashboard`); colours are left to the visual redesign.

### Copy keys added (Requirement 16.13)

`src/lib/config/schemas/copy.ts` gains `nav: z.strictObject({ dashboard_link: text(), new_run_link: text() })` and `run_page.answered_label: text()`. `arbitraries.ts` gains the three keys as `"text"`. The YAML values are the texts the owner approved, as in this table, character for character.

| Key | Text committed (approved by the owner) |
| --- | --- |
| `run_page.answered_label` | Answered |
| `nav.dashboard_link` | Your runs |
| `nav.new_run_link` | Start a new run |

## Data Models

### Copy keys (Requirement 12)

`src/lib/config/schemas/copy.ts` changes, in the same change as `copy-text.yaml` (12.2):

```ts
measure: z.strictObject({ /* existing */ restored_notice: text() }),
// pipeline_pending: removed (3.7)
dashboard: z.strictObject({
  /* existing */
  scales_heading: text(),
  runs_heading: text(),
  runs_empty: text(),
  run_created_template: template("{date}"),
}),
run_page: z.strictObject({
  heading: text(),
  stages_heading: text(),
  current_step_label: text(),
  attempt_status: z.strictObject({
    not_started: text(), running: text(), succeeded: text(), failed: text(), asked: text(),
    ended_early: text(), looped_back: text(), abandoned: text(), cancelled: text(),
  }),
  question_heading: text(),
  answer_options_label: text(),
  answer_text_label: text(),
  answer_submit_button: text(),
  answer_empty: text(),
  answer_sent: text(),
  cancel_button: text(),
  cancel_confirm_prompt: text(),
  cancel_confirm_yes: text(),
  cancel_confirm_no: text(),
  poll_error: text(),
  not_found: text(),
  succeeded_body: text(),
  early_end_heading: text(),
  early_end_stage_template: template("{stage}"),
  failure_config_file_template: template("{file}"),
  back_to_dashboard: text(),
}),
```

- The nine `attempt_status` fields are exactly `ATTEMPT_STATUS_VALUES` (5.5). A test compares the schema's shape keys with that constant.
- The three templates require their placeholders (12.3).
- `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` stay `openText()` and `null` (10.4, 12.6). No Owner_Wording_Key is added.
- The YAML values are the approved table, character for character. The `run_page` section goes after `pipeline_run`, with a comment line `# Run page chrome (run-screen). Approved by the owner.`

| Key | Text committed |
| --- | --- |
| `measure.restored_notice` | Your description and role were kept. Press Generate to start. |
| `run_page.heading` | Scale-building run |
| `run_page.stages_heading` | Steps |
| `run_page.current_step_label` | Current step |
| `run_page.attempt_status.not_started` | Not started |
| `run_page.attempt_status.running` | In progress |
| `run_page.attempt_status.succeeded` | Done |
| `run_page.attempt_status.failed` | Did not finish |
| `run_page.attempt_status.asked` | Waiting for your answer |
| `run_page.attempt_status.ended_early` | Ended the run early |
| `run_page.attempt_status.looped_back` | Sent back for rewriting |
| `run_page.attempt_status.abandoned` | Paused, will resume |
| `run_page.attempt_status.cancelled` | Cancelled |
| `run_page.question_heading` | A question for you |
| `run_page.answer_options_label` | Choose an answer |
| `run_page.answer_text_label` | Your answer |
| `run_page.answer_submit_button` | Send answer |
| `run_page.answer_empty` | Choose or type an answer before sending. |
| `run_page.answer_sent` | Your answer was sent. The run will continue. |
| `run_page.cancel_button` | Cancel run |
| `run_page.cancel_confirm_prompt` | Cancel this run? A cancelled run cannot be restarted. |
| `run_page.cancel_confirm_yes` | Yes, cancel the run |
| `run_page.cancel_confirm_no` | Keep the run |
| `run_page.poll_error` | The latest status could not be loaded. Showing the last known status. |
| `run_page.not_found` | That run was not found. |
| `run_page.succeeded_body` | The run has ended. Its results cannot be viewed yet. |
| `run_page.early_end_heading` | The run ended early |
| `run_page.early_end_stage_template` | Ended at the {stage} step. |
| `run_page.failure_config_file_template` | Settings file: {file} |
| `run_page.back_to_dashboard` | Back to dashboard |
| `dashboard.scales_heading` | Scales |
| `dashboard.runs_heading` | Runs |
| `dashboard.runs_empty` | No runs yet. |
| `dashboard.run_created_template` | Requested {date} |
| `run_page.answered_label` | Answered |
| `nav.dashboard_link` | Your runs |
| `nav.new_run_link` | Start a new run |

### Texts that are not Copy_Keys (Requirements 5.11, 7.10, 12.1)

The Request_Text, the Stage_Question text and the option strings are data read from the database. They are rendered only as React text children, never through `dangerouslySetInnerHTML`, so markup in them shows literally. The Component_Gallery's TEST ONLY props are the only other exception.

### Data reaching the browser (Requirement 13.7)

| Surface | Fields |
| --- | --- |
| Run_Page props | `runId`, `requestText`, `RunScreenView`, `RunScreenLabels`, `pollIntervalSeconds`, two server-action references |
| Poll response | `PollResult`: `RunScreenView` or a `not_found` / `reload` marker |
| Landing_Page props | texts, `signedIn`, the two sign-up hrefs, the `generateRun` reference |
| Dashboard | server-rendered HTML only; `RunList` is not a client component |

`loopCounts`, `loopRound`, per-slot `attempt` and `isStub`, `basis`, `failure.code`, `failure.configKey` as a separate field, `resume_state`, Worker_State and `error_message` reach no client.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Every property below is about a pure function: `orderRunList`, `projectRunView`, `earlyEndCopyKey`, `shouldStopPolling`, `createPollLoop` with a fake scheduler, the Pending_Request store with an in-memory `Storage`, the sign-up target builder, and `buildAnswer`.

### Property 1: Run_List order

*For any* list of runs with statuses drawn from the six Run_Statuses and any valid `created_at` timestamps (including ties), `orderRunList` returns a permutation of the input in which every run whose status is not terminal comes before every run in a Terminal_Status, and within each group no run comes before a run with a later `created_at`.

**Validates: Requirements 11.3, 11.4, 11.10, 15.1**

### Property 2: Stage_List projection and label coverage

*For any* `RunView` whose eight `stages` carry statuses drawn from `not_started` and the eight Stage_Attempt_Status values, `projectRunView` returns exactly eight stages in Stage_Order with the same statuses, and each status has exactly one key under `run_page.attempt_status`; *for any* `RunView` in which some stage carries a status outside those nine values, `projectRunView` throws an error whose message names that status.

**Validates: Requirements 5.2, 5.4, 5.5, 5.6, 15.2**

### Property 3: Poll stop decision

*For any* Run_Status, `shouldStopPolling` returns true exactly when the status is `succeeded`, `failed` or `cancelled`.

**Validates: Requirements 6.2, 6.3, 15.2**

### Property 4: Poll loop behavior

*For any* initial Run_Status and any finite sequence of poll outcomes (views with any status, `not_found`, `reload`, `error`) delivered with any delays, the loop driven by a fake scheduler never has two poll requests in flight at once, makes no request when the initial status is terminal, stops after the first outcome that is a terminal view, `not_found` or `reload`, keeps polling after an `error`, reports the poll error flag as true exactly when the latest settled outcome is `error`, and makes no request and delivers no outcome after `stop()`.

**Validates: Requirements 6.1, 6.2, 6.3, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8**

### Property 5: Projection carries only displayed fields

*For any* `RunView` (any status, any loop counts and loop round, any early-end `basis` holding a TEST ONLY marker string, any failure with config key and file), the JSON of `projectRunView`'s result has only the keys of `RunScreenView`, contains no `loopRound`, `loopCounts`, `attempt`, `isStub` or `basis` key, and does not contain the `basis` marker string.

**Validates: Requirements 9.6, 9.11, 13.7, 14.5**

### Property 6: Terminal display matches the outcome

*For any* `RunView` and resolvers that return a distinct TEST ONLY string per key, `projectRunView` gives `terminal` `null` for a status that is not terminal; for `cancelled` the `cancelled` variant; for `succeeded` with an Early_End_Outcome whose code is in the map the `early_end` variant whose body is the text of the mapped key and whose stage line is the `run_page.early_end_stage_template` text filled with the `stage_names` text of the outcome's stage; for `succeeded` without one the `succeeded` variant with `run_page.succeeded_body`; for `failed` with a Failure_Reason the `failed` variant whose body is the failure resolver's text and whose config-file line is present exactly when the failure carries a config file; and for `failed` without one the `failed` variant with `pipeline_run.failed_generic` and exactly one call to the missing-failure logger with the run id.

**Validates: Requirements 9.1, 9.2, 9.7, 9.8, 9.9, 9.10**

### Property 7: Early_End_Copy_Map lookup

*For any* string code, `earlyEndCopyKey(code)` returns the mapped Copy_Key when `Object.hasOwn(EARLY_END_COPY_MAP, code)` and otherwise throws an error whose message names the code, including for codes such as `__proto__`, `constructor` and `toString`.

**Validates: Requirements 9.3, 9.4**

### Property 8: Sign-up target never depends on the Request_Text

*For any* two request texts and any role, the signed-out sign-up target built for that role is the same string, it is a same-site relative path whose `next` value is `/`, and neither request text (raw or URI-encoded) occurs in it when the text holds a TEST ONLY marker.

**Validates: Requirements 2.1, 2.5, 2.10, 15.4**

### Property 9: Pending_Request store round trip

*For any* request text that is not whitespace-only and any Creator_Role, saving to an in-memory store and then reading returns the same text and role; after `clearPendingRequest` reading returns `null`; *for any* stored string that is not a valid Pending_Request, reading returns `null` and leaves the stored entry unchanged; and every write goes through the store passed in, never to a cookie or localStorage.

**Validates: Requirements 2.3, 2.7, 2.9, 2.11, 2.12, 15.7**

### Property 10: Answer builder

*For any* options list and any input, `buildAnswer` with a non-null options list returns `ok` exactly when the chosen index points into the list, and the answer is then that option string; with `null` options it returns `ok` exactly when the typed text is not whitespace-only, and the answer is then the typed text unchanged.

**Validates: Requirements 7.2, 7.3, 7.4, 7.5**

### Property 11: Displayed stage status and current step

*For any* Run_Status, any `currentStage` (a Stage_Name or `null`) and any eight stage statuses drawn from `not_started` and the eight Stage_Attempt_Status values, `projectRunView` returns for each stage the same status when it is not `asked`; when it is `asked`, `asked` if the Run_Status is `awaiting_input`, `cancelled` if it is `cancelled`, and `answered` for every other Run_Status; and it returns `currentStage` unchanged when the Run_Status is not terminal and `null` when it is terminal.

**Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.14**

The Stage_List projection property (number 2) is refined: for a stage that is not `asked`, or for any stage while the Run_Status is `awaiting_input`, the projected status equals the input status; the unknown-status throw is unchanged. Its test file expects Requirement 16.1 and 16.2 through Property 11, so Property 2's generator no longer asserts that `asked` is always passed through.

Reflection: Property 3 is kept separate from Property 4 because the stop decision is also used by the page to decide whether to start the loop at all, and it is the direct check of Requirement 15.2. Property 2 (stage statuses) and Property 6 (terminal variant) both test `projectRunView` but cover disjoint fields; Property 5 covers the absence of fields and subsumes a separate "no basis" check. A per-field "label exists" property was dropped because the strict schema plus the key-set test already gives it.

## Error Handling

| Situation | Where | Behavior | Requirement |
| --- | --- | --- | --- |
| `ui.poll_interval_seconds` unset | Run_Page render | `get` throws ConfigError; `withConfigErrorSurfaced` logs `[config] <message>` and rethrows; `runs/[id]/error.tsx` shows `PageErrorView` with the loader's message | 6.6 |
| `pipeline_run.stub_run_notice` unset (today's state) | Run_Page render, every run | Same path; the owner fills the key to unblock the page | 10.2, 10.3 |
| Any other run-page copy key unset | Run_Page render | Same path; the schema rejects a missing approved key at load, so in practice only the two open keys can be unset | 1.12 (ui-shell), 9.5 |
| `getRunView` throws on the page | Run_Page render | The error reaches `error.tsx` | 4.6 |
| `getRunView` returns `null` | Page or poll | Run_Not_Found_View, same for all four causes; polling stops | 4.2, 6.9 |
| Unknown stage status | Projection | Throws naming the status: on the page the error view; in a poll `reload`, then the error view | 5.6 |
| Unknown early-end code | Projection | Throws naming the code; same as above | 9.4 |
| Early-end Copy_Key unset | Projection | ConfigError naming the key; same as above | 9.5 |
| `failed` with no Failure_Reason | Projection | Shows `pipeline_run.failed_generic`; logs `[run-page] run <id> is failed with no failure_reason` | 9.9 |
| `renderFailureText` refuses (for example `attempts_exhausted` without a stage) | Projection | Treated as a page-stopping error (error view or `reload`) | 9.7 |
| Poll read error, network error, non-OK, bad JSON | Poller | Keep last view, show `run_page.poll_error`, keep polling; the server logs the read error with the run id only | 6.7 |
| `startRun` refusal | Measure_Box | Message shown unchanged; fields kept | 1.3, 1.4 |
| Session ended before Generate | `generateRun` | `signed_out`; signed-out path; no `start_error` | 1.8 |
| sessionStorage write fails | Measure_Box | Still navigates to sign-up; text is not kept; nothing logged | 2.1 |
| sessionStorage entry invalid | `readPendingRequest` | Returns `null`; box stays empty; entry left in place | 2.12 |
| `answerInterrupt` refusal or error | Question_Panel | Message shown; input kept | 7.6 |
| `cancelRun` `refused` / `not_found` | Cancel_Control | Message / Run_Not_Found_View | 8.6, 8.7 |
| `pipeline_runs` select fails on the Dashboard | Dashboard render | Throws `Could not load runs: <message>`; `dashboard/error.tsx` | 11.9 |
| Unknown run status or unparsable `created_at` on the Dashboard | Dashboard render | Throws naming the value (`orderRunList` or `formatRunDate`); `dashboard/error.tsx` | 11.5 |
| A label map lacks a key | Any component | Throws naming the key (`Object.hasOwn` lookup) | 5.6 |

No error path shows a stack trace, a database message or Worker_State data to the Creator. Server log lines name run ids, keys and statuses, never the Request_Text, an answer or a question.

## Testing Strategy

Tests follow `.kiro/steering/testing.md`: `vitest run`, fast-check for pure functions only, a fixed documented seed per property file, TEST ONLY labels on every config value and copy text in tests, temporary config directories, and no write to a committed file in `app-config/` (15.6). Component tests opt in to jsdom with `// @vitest-environment jsdom` and use `@testing-library/react`, as the existing component tests do.

### Property tests (fast-check, at least 100 runs each)

Each property is one test, tagged with a comment `Feature: run-screen, Property <n>: <title>` and the requirement numbers. Arbitrary names (`fc.array`, `fc.record`, `fc.constantFrom`, `fc.date`, `fc.string`, `fc.integer`, `fc.option`, `fc.oneof`, `fc.scheduler` or a hand-written fake scheduler) are checked against the installed fast-check 4.x types and recorded in a file comment, as `read-model.property.test.ts` does. A counterexample is reported to the owner; generators are not narrowed to make a property pass.

| Property | File | Generator notes |
| --- | --- | --- |
| 1 | `src/lib/run-screen/__tests__/run-list-order.property.test.ts` | statuses from `RUN_STATUSES`, dates from a bounded `fc.date` mapped to ISO strings, forced duplicates for ties |
| 2, 5, 6 | `src/lib/run-screen/__tests__/project.property.test.ts` | `RunView` arbitrary reusing the shape in `read-model.property.test.ts`; injected resolvers return `TEST ONLY <key> <values>`; a generated unknown status for the throw case |
| 3, 4 | `src/lib/run-screen/__tests__/run-poller.property.test.ts` | outcome sequences and delays; the fake scheduler records in-flight count and timers |
| 7 | `src/lib/run-screen/__tests__/early-end-map.property.test.ts` | `fc.string()` plus `__proto__`, `constructor`, `toString`, `existing_scale` |
| 8, 9 | `src/lib/pending-request/__tests__/pending-request.property.test.ts` | texts with a `TEST ONLY` marker, both roles, an in-memory `Storage`, plus arbitrary junk strings for the invalid-entry case |
| 10 | `src/lib/run-screen/__tests__/answer.property.test.ts` | options lists including duplicates and HTML-like strings, whitespace strings from `fc.stringOf` over whitespace characters |

### Example and component tests (vitest)

- **Measure_Box (15.3):** with a mocked `generate`, each result: `started` clears the store and pushes `/runs/<id>` (mocked `next/navigation`); each refusal text (`measure.validation_empty`, too long, active limit, `errors.page_config`, `start_error`, as TEST ONLY strings) shows unchanged with text and role kept; Generate disabled while pending; a second press clears the old message; empty text or no role shows the validation text and calls nothing; `signed_out` saves to sessionStorage and navigates to the returned href.
- **Restore:** signed in with a stored entry fills the box and shows the restored notice and calls nothing; signed out with a stored entry leaves the box empty.
- **Signed-out path and logs (15.4):** `generateRun` with no session (mocked Session_Client) returns `signed_out` with an href free of the TEST ONLY text, calls `startRun` zero times and writes no `console.*` line (spies on `console.log`, `info`, `warn`, `error`). The Measure_Box signed-out path makes no call to `generate`.
- **Storage location (15.7):** spies on `document.cookie` setter, `localStorage.setItem` and `sessionStorage.setItem` across save, the `started` path and the `SignOutButton` submit; only `sessionStorage` is written, and the key is removed after `started` and after sign-out.
- **Sign-up and sign-in return:** `signUpHref("/", role)` and the sign-in link from the sign-up page carry `next=%2F`; `resolveReturnPath("/")` is `/`.
- **Proxy and redirect (15.5):** `isProtectedPath` true for `/runs` and `/runs/x`, false for `/generate`, `/generate/abc` and `/runsx`; `updateSession` redirects a signed-out `/runs/x?a=1` with `next=/runs/x?a=1` and passes `/generate` through; the `/generate` page calls `redirect("/")` (mocked `next/navigation`).
- **Run_Read_Model (15.8):** `toRunView` maps `request_text` to `requestText`, and `null` when absent; `getRunView`'s `pipeline_runs` select names `request_text` and still no `resume_state`, `worker` or `error_message`. Every existing read-model test runs unchanged.
- **Run_Page and RunScreen:** HTML-like Request_Text `<b>TEST ONLY</b>` renders as literal text with no `<b>` element (15.8); Run_Not_Found_View for a `null` view; the Stub_Notice appears for `isStubRun` and appears after a poll flips it to true; amber tone class on the status chip and the `asked` slot while `awaiting_input`; `aria-current="step"` on the current slot; no answer form outside `awaiting_input` or without an `openQuestion`.
- **Unset keys (15.3):** with a temporary `APP_CONFIG_DIR` whose `pipeline-runtime.yaml` has `ui.poll_interval_seconds: null`, the Run_Page render rejects with an error naming `ui.poll_interval_seconds`; with all keys set (TEST ONLY values) except `pipeline_run.stub_run_notice`, it rejects naming `pipeline_run.stub_run_notice`, also for an unknown run id.
- **Question_Panel (15.3):** `answered` shows the sent text and disables the form; each refusal message shows and keeps the input; empty input shows `answer_empty`; the button is disabled while pending; option and free-text forms each send the expected string.
- **Cancel_Control (15.3):** open and close confirmation without calls; `cancelled` and `refused` messages; `not_found` gives the not-found view; yes is disabled while pending; no control for terminal statuses.
- **Terminal_Panel (15.3):** one test per variant, including the config-file line and the cancelled label only.
- **Poll endpoint:** with mocked `getRunView` and projection, `null` gives `not_found`, a throw gives 500 with an empty body, a projection ConfigError gives `reload`, a view gives the projected JSON; `Cache-Control: no-store` on all.
- **Dashboard:** Run_List order, links, empty text, created line, both headings; a select error throws; the select string is exactly `id, status, request_text, created_at`.
- **Run date format:** in `src/lib/run-screen/__tests__/run-date.test.ts`, `formatRunDate("2026-12-02T14:05:00Z")` (a TEST ONLY timestamp, labelled as such in the test) returns exactly `2 Dec 2026, 14:05 UTC`. The expected string was observed with Node v26.5.0 in this workspace: the `Intl.DateTimeFormat` call alone returns `2 Dec 2026, 14:05` (comma and one space between date and time), and the function appends ` UTC`. A second case checks that an unparsable string throws an error naming it.
- **Server-only date formatting:** `CLIENT_FORBIDDEN` in `client-boundary.test.ts` also gains `src/lib/run-screen/run-date.ts`, so a Client_Component that imports `formatRunDate` fails the test.
- **Config and copy:** the committed `copy-text.yaml` holds each approved text exactly (a new `run-screen-copy.test.ts`, modeled on `pipeline-run-copy.test.ts`); the three templates without their placeholder are rejected (12.3); the `attempt_status` schema keys equal `ATTEMPT_STATUS_VALUES` (5.5); `stub_run_notice` and `early_end_existing_scale` are `null` in the committed file (10.4, 12.6); `pipeline_pending` is absent; the runtime schema accepts `ui.poll_interval_seconds` as `null` or a positive number and rejects zero, a negative number and an unknown `ui` key (TEST ONLY values). `copy-text.test.ts` runs unchanged over the new texts (12.5). `arbitraries.ts` gains the new keys with their categories.
- **Client boundary (13.3):** `CLIENT_FORBIDDEN` in `client-boundary.test.ts` gains `src/pipeline/read-model.ts`, `src/lib/run-screen/project.ts`, and every value module under `src/pipeline/` (`src/pipeline/**` filtered from the file map, as the agents set already is). The existing whole-tree walk then covers the new client modules. A known-violation in-memory case checks that a client file importing `project.ts` is reported.
- **Gallery (13.6):** samples (TEST ONLY) for `RunStateChip` in every tone, a `StageList` with all nine statuses, a `QuestionPanel` with options and with free text (in `GalleryInteractive.tsx`, with a no-op action), each `TerminalPanel` variant, `StubNotice`, `RunNotFound` and `RunList` (empty and filled). The existing gallery test asserts the TEST ONLY marker on the new samples.
- **Layout at 360 px (11.8, 13.4):** checked by hand in the gallery and on the three pages, and recorded in the task report; the classes `min-w-0` and `[overflow-wrap:anywhere]` on the Request_Text are asserted in component tests.

- **Follow-up (Requirement 16).**
  - **Projection examples** in `project.property.test.ts`'s neighbour `project.test.ts`: a run `cancelled` whose Interview attempt is `asked` shows `cancelled` for that slot and `currentStage` `null`; the same `RunView` projected again (as after a reload) gives the same result; a run `queued` and a run `running` with an `asked` attempt show `answered`; `awaiting_input` with `asked` shows `asked`; a `failed` run with an `asked` attempt shows `answered`.
  - **StageList:** a row with status `answered` shows `run_page.answered_label` text (TEST ONLY label), the neutral tone class and no amber class; with `currentStage` `null` no row has `aria-current`.
  - **RunScreen:** after `answered`, `answerSent` shows under the Run_Status; it stays after a poll moves the run to `running` (the Question_Panel is gone); it clears on a terminal poll and on a poll with `awaiting_input` and a new question id, and stays when the poll shows the same question id; the `cancelRun` message shows while `running` and is gone after a poll returns a Terminal_Status.
  - **CancelControl:** with `@testing-library/user-event`, opening moves focus to the "no" button; closing with "no" returns focus to the cancel button; `cancelYes` moves no focus.
  - **Measure_Box:** with a refusal or validation message shown, the topic field's `aria-describedby` equals the message element's id; with no message the attribute is absent.
  - **Navigation:** the signed-in Landing_Page shows a link with `href="/dashboard"` and the TEST ONLY `nav.dashboard_link` text; the signed-out Landing_Page shows none; the Dashboard shows a link with `href="/"` and the `nav.new_run_link` text.
  - **Copy:** `run-screen-copy.test.ts` gains the three approved texts exactly, the `nav` section and `answered_label` in the schema, and `copy-text.test.ts` runs unchanged.

### Not property-tested

The proxy wiring, the Route Handler wiring, Supabase reads, `router.refresh()` behavior and page layout have no meaningful "for all inputs" statement and are covered by example tests, mocks and the manual checks above.

## Design decisions and rationale

- **Poll through a GET Route Handler under `/api`.** Server actions would serialize with the answer and cancel actions; GET is the documented fit for reads. Placing it under `/api` keeps the proxy from redirecting a signed-out poll to an HTML page, and `getRunView` already answers `null` without a session.
- **Labels once as props, dynamic texts in the poll response.** The static labels (run statuses, attempt statuses, stage names, chrome) never change during a page view, so they come with the first render. Texts that depend on the outcome (early-end body and stage line, failure text, config-file line) are resolved on the server in each projection. No Client_Component imports the Copy_Helper (12.7).
- **`reload` marker instead of an error message in the poll response.** It keeps error text out of the browser and reuses the existing ConfigError surfacing: the server render throws and `error.tsx` shows the loader's message.
- **Client decides the signed-out path from a server hint, server re-checks.** With a fresh signed-out page the Request_Text never leaves the tab. A stale hint costs one POST that is checked before anything else.
- **Clear sessionStorage in the browser before calling `signOut`.** The server action cannot reach browser storage, and the client wrapper keeps `signOut` unchanged.
- **Inline cancel confirmation.** No new shadcn dialog, no focus-trap code, readable at 360 px.
- **`requestText: string | null`.** The column is nullable for older rows; `null` keeps existing fixtures valid and the page omits the paragraph instead of showing invented text.
- **Succeeded runs use a neutral tone.** Green would suggest a finished scale for Stub_Runs and early ends.
- **Owner decided: Run_List date format.** `{date}` in `dashboard.run_created_template` is the date and time in UTC, in English, with an explicit ` UTC` suffix, for example `2 Dec 2026, 14:05 UTC`. `formatRunDate` uses `Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })` and appends ` UTC`. It runs on the server only, in the server-only module `src/lib/run-screen/run-date.ts`; `RunList` receives the finished string. A fixed zone and locale give the same output on any server, whatever its own zone and default locale, and formatting on the server means no browser code depends on the Creator's zone.
- **Owner decided (manual test): fix the stage display in the projection only.** The Stage_List shows an `asked` slot as `asked` only while the run is `awaiting_input`, as `cancelled` in a cancelled run and as `answered` in any other state. The alternative of updating the attempt row in `cancelRun` was rejected because it needs a database change (Requirement 14.3). `answered` is a Displayed_Stage_Status outside `ATTEMPT_STATUS_VALUES`, so the nine attempt labels stay the exact set of Requirement 5.5.
- **Owner confirmed:** the retained answer text clears on a different question or a Terminal_Status, not on the first poll; `answerSent` moves out of the Question_Panel so it shows once; focus returns to the cancel button only when the Creator keeps the run.

## Open questions for the owner

None.
