# Design Document

> Note: the accent colour (indigo-600, static `--color-accent` in `@theme`) and the Geist UI font are superseded by the visual-committee spec. The current values are described in `.kiro/steering/ui-components.md`.

## Overview

The UI shell is the first set of user-facing screens of The Constructors. It is built on the pieces already committed: the config loader in `src/lib/config/`, the Supabase schema and RPCs in `supabase/migrations/`, and `app-config/copy-text.yaml`. The shell adds a styling foundation, a server-side copy helper, an Atomic-Design component library, the landing page with the catalog, Creator authentication, the anonymous respondent flow at `/s/[token]`, the Creator dashboard, one new database migration (the respondent-feedback function and a required option-label rule), one change to the copy-text test, and a development-only demo data fixture with a load command that needs no `psql` on the host.

No pipeline agent is involved. The creator run screen (committee, item funnel, interrupts), item editing and the publish form belong to later specs.

This design follows the owner's Atomic Design approach: a token layer (Tailwind v4 theme variables), atoms, molecules, organisms, templates and pages. shadcn/ui components live in `src/components/ui/` exactly as the CLI writes them; atoms wrap them. Atoms and molecules are presentational — they receive every text and value through props and never call `copy()`, the config loader or Supabase. Pages and server organisms read copy and data and pass them down. `"use client"` is used only for interactive components. Every metric number renders through one `MonoNumber` atom. An automated import-graph test keeps privileged modules out of client components.

### Verified API facts (recorded with library version)

Checked with Context7 and against the installed packages before relying on them.

- **Next.js 16.4.6** (installed; `package.json` pins `next@^16.4.6`, `react@^19.3.1`).
  - `params` and `searchParams` are async: a page receives `props.params` as a `Promise` and must `await` it. The globally generated `PageProps<'/route'>` helper (from `next dev`/`next build`/`next typegen`) types them. Source: Next.js v16 upgrade guide.
  - `cookies()` from `next/headers` is async and must be awaited.
  - The old `middleware.ts` convention is renamed to **`proxy.ts`** in v16 (named export `proxy`, or a default export; `export const config = { matcher }`). `middleware.ts` still works but is deprecated. This design uses `proxy.ts`. The file lives at `src/proxy.ts` (not a root `proxy.ts`): Next.js reads it only next to the `app` folder, which is `src/app` in this project.
  - `notFound()` from `next/navigation` renders the nearest `not-found.tsx`; `redirect()` from `next/navigation` is used from server actions and server components.
  - `error.tsx` must be a Client Component; its props are `{ error: Error & { digest?: string }; reset: () => void }` — the installed build exposes both `reset` and `retry` (`node_modules/next/dist/client/components/error-boundary.d.ts`). This design uses `reset`. Errors thrown in a Server Component reach the client boundary with the message **stripped** in production and only a `digest`; the full message is available in development. This affects how the ConfigError view (Requirement 1.12) surfaces the key — see Error Handling.
  - Server Actions via `useActionState(action, initialState)` return `[state, formAction, pending]`; the form sets `disabled={pending}`.
  - Fonts: `next/font/google` exports `Geist` and `Geist_Mono` (confirmed in `node_modules/next/dist/compiled/@next/font/dist/google/index.d.ts`), each accepting `{ subsets, variable, display }` and returning `.variable` for the `<html>` className.
- **Tailwind CSS v4** (`tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`). CSS-first config: `@import "tailwindcss";` then an `@theme { ... }` block for tokens (no `tailwind.config.js`). PostCSS config lists only `@tailwindcss/postcss`. `@theme inline` is used when a token references another CSS variable (the font variables from `next/font`).
- **shadcn/ui CLI v4** (`shadcn@4.3.5`). `npx shadcn@latest init` writes `components.json`; for Tailwind v4 the `tailwind.config` field is left blank. Chosen `components.json`: `rsc: true`, `tsx: true`, `tailwind.css: "src/app/globals.css"`, `baseColor: "neutral"`, `cssVariables: true`, aliases `components: "@/components"`, `ui: "@/components/ui"`, `utils: "@/lib/utils"`, `iconLibrary: "lucide"`. Base UI is the CLI default as of 2026; this project pins Radix primitives with `-b radix` (owner decision, Requirement 2.4). Components land in `src/components/ui/`.
- **@supabase/ssr 0.12.7** (to be installed; latest verified). `createServerClient(url, key, { cookies: { getAll, setAll } })`. In a Server Component, `setAll` is wrapped in try/catch and the error ignored (Server Components cannot write cookies); `proxy.ts` refreshes the session and writes cookies on every request. `getClaims()` is preferred over `getUser()` for speed when asymmetric JWT keys are used, but the Supabase SSR guidance for the proxy refresh path calls `getUser()`/`getClaims()` to trigger refresh. This design calls `getClaims()` in the proxy to refresh, and treats the cookie-derived identity as a convenience only; every data read is still gated by RLS (the secret key is never used for Creator reads).
- **@supabase/supabase-js 2.119.2** (installed). `auth.signUp({ email, password, options: { data: { role } } })` stores `role` in `raw_user_meta_data`, which the committed `handle_new_user` trigger reads. `auth.signInWithPassword`, `auth.signOut`. Local `enable_confirmations` is `false` in `supabase/config.jsonc`, so sign-up returns a session immediately in local development.
- **lucide-react** (to be installed; `lucide-react@0.544`+) for icons.
- **fast-check 4.11.0** and **vitest 5.1.2** (installed) for property and unit tests. **pgTAP** via `npx supabase test db` for database tests.
- **psql variables (PostgreSQL client docs, `psql` "SQL Interpolation").** `-v name=value` sets a psql variable; `:'name'` interpolates it as a quoted SQL literal. psql does **not** interpolate variables inside quoted text, which includes a dollar-quoted `DO $$ ... $$` body. The Demo_Fixture therefore copies the variable into a custom setting at top level and reads it inside `DO` with `current_setting` (see Local demo data). `\if :{?name}` tests whether a variable is set (psql ≥ 10). `-v ON_ERROR_STOP=1` stops at the first error and `--single-transaction` wraps the file in one transaction, so a failed run inserts nothing.

No package is installed in this design step. Installs happen in tasks; the versions above are the intended pins.

## Architecture

### Layered module map

```mermaid
flowchart TD
  subgraph client["Client components (\"use client\")"]
    RoleToggle --> UiRadio[ui/radio-group]
    LikertScale --> UiRadio
    ItemNav
    ShareButton
    AuthForm
  end
  subgraph server["Server components / actions"]
    Pages["app/* pages"]
    Organisms["organisms (server)"]
    Copy["copy() helper"]
    SessionClient["Session_Client (@supabase/ssr)"]
    ServiceRole["admin.ts (service role)"]
  end
  Pages --> Copy
  Pages --> SessionClient
  Pages --> Organisms
  Organisms --> Copy
  Pages -->|result page only| ServiceRole
  ServiceRole --> Feedback[(respondent_feedback RPC)]
  SessionClient --> RPCs[(catalog_list / resolve_share_link / submit_response / scales)]
  Pages -. props .-> client
  Organisms -. props .-> Atoms[atoms + molecules]
```

- **Server by default.** Pages (`src/app/**`), templates and server organisms run on the server. They read copy through `copy()` and data through the Session_Client, then pass plain props down.
- **Client only where interaction lives.** `RoleToggle`, `LikertScale`, `ItemNavigator`, `ShareButton`, and the auth form are `"use client"`. They import no copy helper, no config loader, no `src/agents/**` and neither Supabase server client.
- **Privileged code is server-only and narrow.** The Service_Role_Client (`src/lib/supabase/admin.ts`, already guarded with `server-only`) is imported in exactly one place in this spec: the server code of the Result_Page, to call `respondent_feedback` once after a successful submission (Requirement 6.9, 9.3). Every Creator read and write goes through the Session_Client.

### Request flows

**Anonymous respondent at `/s/[token]`** (Session_Client as `anon`):
`resolve_share_link(token)` → consent (body filled with the scale's data-policy text) → one item per screen → `submit_response(token, answers, completionTime, null)` → Result_Page calls `respondent_feedback(token, scores, tier2_min)` through the Service_Role_Client on the server → renders the result disclaimer first, then tier-appropriate feedback.

**Creator** (Session_Client as `authenticated`): sign-up/sign-in through `@supabase/ssr`; `proxy.ts` refreshes the session and guards `/dashboard` and the Pipeline_Pending_Page; dashboard reads `scales` and `share_links` through RLS.

### Directory layout added by this spec

| Path | Holds |
| --- | --- |
| `src/app/globals.css` | `@import "tailwindcss"`, `@theme` tokens, font-variable wiring |
| `src/app/layout.tsx` | root layout: font variables on `<html>`, base classes |
| `src/app/page.tsx` | Landing_Page (catalog + Measure_Box) |
| `src/app/(auth)/sign-in`, `src/app/(auth)/sign-up` | Auth pages |
| `src/app/generate/page.tsx` | Pipeline_Pending_Page |
| `src/app/s/[token]/` | Respondent_Flow (consent, items, result) |
| `src/app/dashboard/` | Dashboard list and `dashboard/scales/[id]` detail |
| `src/app/dev/components/page.tsx` | Component_Gallery (dev only) |
| `src/app/actions/` | server actions (auth, submit, share-link create) |
| `src/components/ui/` | shadcn/ui components, CLI-generated |
| `src/components/atoms/`, `molecules/`, `organisms/`, `templates/` | Atomic layers |
| `src/lib/copy/` | the `copy()` helper (server-only) |
| `src/lib/respondent/` | pure helpers: tier selection, answers builder, submit-argument builder, result-text builder |
| `src/lib/supabase/server.ts` | `@supabase/ssr` Session_Client factory |
| `src/lib/supabase/proxy.ts` helper + `src/proxy.ts` | session refresh and route guard |
| `src/lib/utils.ts` | shadcn `cn()` util |
| `supabase/migrations/<new>_respondent_feedback_and_option_labels.sql` | Feedback_Migration |
| `supabase/tests/database/respondent_feedback.test.sql`, `option_labels.test.sql` | new pgTAP |
| `supabase/dev-fixtures/demo-data.sql` | Demo_Fixture (outside migrations and seed) |
| `supabase/dev-fixtures/load-demo-data.sh` | Demo_Load_Command wrapper (preflight + `docker exec`) |
| `.kiro/steering/ui-components.md` | UI_Steering_File (written in this phase) |

## Components and Interfaces

### The copy helper (Requirement 1)

`src/lib/copy/copy.ts` — server-only module (`import "server-only"` at the top).

```ts
// copy(key, values?) reads a text from app-config/copy-text.yaml through the
// config loader and fills {placeholders}.
export function copy(key: CopyKeyPath, values?: Record<string, string | number>): string;
```

- Reads only through `get("copy", key)` from `src/lib/config` (Requirement 1.1). `get` throws `ConfigError` reason `unset` naming the key for a null/absent/`""` value, with no fallback (Requirement 1.3). `copy()` adds no `??`.
- `import "server-only"` makes a client-component import a build error (Requirement 1.2); the import-graph test also forbids it (Requirement 13.4).
- Placeholder filling: every `{token}` in the text must have a value in `values`; a missing value throws an `Error` naming the key and the missing placeholder (Requirement 1.5). Extra values are ignored. A text with no placeholder and no `values` returns as-is (Requirement 1.4). The helper reuses the same `{lower_snake_case}` token shape the copy schema enforces.
- The interpolation itself is a pure function `fillPlaceholders(key, text, values)` exported from `src/lib/copy/interpolate.ts` (no `server-only`, no config import) so it is property-testable; `copy()` is `fillPlaceholders(key, get("copy", key), values)`.
- `CopyKeyPath` is `KeyPath<CopyConfig>` from the loader, so keys are checked at compile time.

### Placeholder filling rules (Requirements 1.14, 7.4, 9.10, 9.11, 9.15)

| Copy key | Placeholder | Filled with | Source |
| --- | --- | --- | --- |
| `informed_consent.body` | `{data_policy}` | `copy("consent.data_policy_research")` when `data_policy = 'research'`; `copy("consent.data_policy_private")` when `'private'` | `resolve_share_link.data_policy` |
| `feedback.tier2`, `feedback.tier3` | `{count}` | Comparison_Count (N − 1) | `respondent_feedback.comparison_count` |
| `respondent.norms_progress_template` | `{count}` | Total_Response_Count (N, includes own response) | `respondent_feedback.total_response_count` |
| `respondent.norms_progress_template` | `{target}` | Norms_Target | `get("procedure", "feedback_tiers.tier3_min")` |
| `result_phrasing.allowed[0]` | `{dimension}`, `{percentile}` | dimension name; integer Percentile_Rank as returned | `dimension_names`, `respondent_feedback.percentiles` |

The `{data_policy}` choice is a pure function `consentPolicyKey(dataPolicy)` returning one of the two keys; any other value throws naming the value. The counts are chosen by the pure `buildResultTexts` helper (Property 10) so the N versus N − 1 split lives in one place.

### Copy keys and their schema fields (Requirements 1.7–1.9, 1.13, 1.14)

Every new key is added to `app-config/copy-text.yaml` **and** to `src/lib/config/schemas/copy.ts` in the same change (Requirement 1.8). Every Owner_Wording_Key of this spec now has owner text (requirements "Owner-written copy texts"); the task writes each one character for character (Requirement 1.13). Because each text is decided, its schema field is a required `text()` or, where the text carries a placeholder, `template(...)` — no field of this spec uses `openText()`. The only undecided value this spec reads is the numeric `feedback_tiers.tier2_min` in `app-config/psychometric-procedure.yaml`, which stays `null` and is owner-edited only.

**Owner_Wording_Keys** (owner-written; exact text in the requirements table "Owner-written copy texts"):

| Key | Schema field | Status | Serves |
| --- | --- | --- | --- |
| `informed_consent.title` | `text()` (unchanged) | existing key; value changes from "Informed consent" to the owner text | Req 7.3 |
| `informed_consent.body` | `template("{data_policy}")` (was `openText()`) | existing key; value changes from `null` to the owner text | Req 7.3–7.5 |
| `consent.data_policy_research` | `text()` | new | Req 7.4 |
| `consent.data_policy_private` | `text()` | new | Req 7.4 |
| `consent.decline_closing` | `text()` | new | Req 7.6 |
| `respondent.result_disclaimer` | `text()` | new | Req 9.22 |
| `feedback.tier1` | `text()` | new | Req 9.8, 9.9 |
| `feedback.tier2` | `template("{count}")` | new | Req 9.8, 9.10 |
| `feedback.tier3` | `template("{count}")` | new | Req 9.8, 9.11 |
| `respondent.norms_progress_template` | `template("{count}", "{target}")` | new (moved from drafted chrome) | Req 9.15 |
| `respondent.share_label` | `text()` | new (moved from drafted chrome) | Req 9.17, 9.18 |
| `validity_ladder.draft` | `text()` | new | Req 3.4 |
| `catalog.external_label` | `text()` | new | Req 3.11, 5.4 |
| `pipeline_pending.body` | `text()` | new | Req 4.5 |

**Other owner-given literals** (given in requirements "Owner decisions recorded"):

| Key | Schema field | Text | Serves |
| --- | --- | --- | --- |
| `validity_ladder.human_gate` | `text()` | `"only real people can move a scale past here"` | Req 3.6 |
| `screening_draft_disclaimer` | `text()` | `"This is a screening draft, not a validated or diagnostic instrument."` | Req 1.7, 3.7, 10.6 |
| `measure.heading` | `text()` | `"What do you want to measure?"` | Req 4.1 |
| `badge.rung_template` | `template("{rung}", "{label}")` | `"Rung {rung} of 5 · {label}"` | Req 1.7, 3.2 |

**Coupling with the Copy_Text_Test (Requirement 16).** `informed_consent.body` and `respondent.result_disclaimer` contain "not a diagnosis", which the current `DIAGNOSTIC_TERMS` entry `diagnosis` rejects. The `DIAGNOSIS_PATTERN` allowance in `copy-text.test.ts` must land in the same task as, or a task before, the one that writes these two texts into `copy-text.yaml`; otherwise the copy-text test fails.

**Drafted_Chrome_Keys** — neutral UI chrome; schema field `text()` (or `template(...)` where a placeholder is shown). The owner approved every text as written, with `dashboard.empty` changed and `auth.sign_up_error` added (requirements "Owner decisions recorded"). The task report still lists the keys as added (Requirement 1.10). None carries an honesty claim.

| Key | Text (approved) | Serves |
| --- | --- | --- |
| `measure.role_scientist` | `"Scientist"` | Req 4.1, 4.2 |
| `measure.role_business` | `"Business"` | Req 4.2 |
| `measure.generate_button` | `"Generate"` | Req 4.1, 4.2 |
| `measure.validation_empty` | `"Enter what you want to measure and choose a role."` | Req 4.6 |
| `auth.email_label` | `"Email"` | Req 6.3 |
| `auth.password_label` | `"Password"` | Req 6.3 |
| `auth.sign_in_button` | `"Sign in"` | Req 6.3 |
| `auth.sign_up_button` | `"Create account"` | Req 6.2 |
| `auth.sign_out_button` | `"Sign out"` | Req 6.4 |
| `auth.error_generic` | `"Sign-in failed. Check your email and password and try again."` | Req 6.5 (sign-in failure only) |
| `auth.sign_up_error` | `"Account creation failed. Check your email and password and try again."` | Req 6.10 (sign-up failure) |
| `auth.to_sign_up_link` | `"No account yet? Sign up"` | Auth cross link on sign-in |
| `auth.to_sign_in_link` | `"Already have an account? Sign in"` | Auth cross link on sign-up |
| `scale.dimensions_heading` | `"Dimensions"` | Req 10 (Scale_Detail) |
| `scale.items_heading` | `"Items"` | Req 10 (Scale_Detail) |
| `scale.response_count_label` | `"Responses"` | Req 10 (Scale_Detail) |
| `scale.data_policy_research` | `"Research dataset"` | Req 10 (Scale_Detail) |
| `scale.data_policy_private` | `"Private"` | Req 10 (Scale_Detail) |
| `scale.results_hidden` | `"Results hidden from respondents"` | Req 10 (Scale_Detail) |
| `scale.results_shown` | `"Results shown to respondents"` | Req 10 (Scale_Detail) |
| `catalog.empty` | `"No published scales yet."` | Req 5.8 |
| `catalog.error` | `"The catalog could not be loaded. Try again shortly."` | Req 5.9 |
| `catalog.response_count_template` | `"{count} of {target} responses"` — `template("{count}", "{target}")` | Req 5.5 |
| `respondent.unavailable` | `"This link is not available."` | Req 7.2, 8.9 |
| `respondent.progress_template` | `"Item {current} of {total}"` — `template("{current}", "{total}")` | Req 8.3 |
| `respondent.next_button` | `"Next"` | Req 8.6 |
| `respondent.back_button` | `"Back"` | Req 8.4 |
| `respondent.submit_button` | `"Submit"` | Req 8.6, 8.7 |
| `respondent.submit_error` | `"Something went wrong submitting your answers. Please try again."` | Req 8.10 |
| `respondent.thank_you` | `"Thank you for your answers."` | Req 9.2 |
| `respondent.saved_error` | `"Your answers were saved. We could not load your feedback."` | Req 9.21 |
| `respondent.share_confirm` | `"Link copied."` | Req 9.20 |
| `dashboard.status_draft` | `"Draft"` | Req 10.2 |
| `dashboard.status_published` | `"Published"` | Req 10.2 |
| `dashboard.status_archived` | `"Archived"` | Req 10.2 |
| `dashboard.empty` | `"No scales yet."` | Req 10.3 |
| `dashboard.not_found` | `"That scale was not found."` | Req 10.8 |
| `share.needs_published` | `"Share links need a published scale."` | Req 11.3 |
| `share.create_button` | `"Create share link"` | Req 11.1 |
| `share.create_error` | `"The share link could not be created. Try again."` | Req 11.7 |
| `share.label_active` | `"Active"` | Req 11.4 |
| `share.label_inactive` | `"Inactive"` | Req 11.4 |
| `share.label_use_count` | `"Uses"` | Req 11.4 |
| `share.label_expires` | `"Expires"` | Req 11.4 |
| `share.label_max_uses` | `"Max uses"` | Req 11.4 |
| `share.label_not_set` | `"Not set"` | Req 11.4 |
| `errors.page_config` | `"This page is not ready: a required setting ({key}) has not been decided yet."` — `template("{key}")` | Req 1.12 |

`dashboard.empty` is "No scales yet." because the earlier draft "You have no scales yet." fails the `you have` diagnostic-term check. `errors.page_config` names the config key the ConfigError reported (placeholder `{key}`).

### Theme tokens (Requirement 2, token layer)

`src/app/globals.css`:

```css
@import "tailwindcss";

@theme {
  --color-accent: oklch(0.51 0.23 277);   /* indigo-600 */
  --color-kept: oklch(0.63 0.17 149);     /* green: kept / passed */
  --color-dropped: oklch(0.58 0.18 25);   /* muted red: dropped */
  --color-waiting: oklch(0.80 0.16 86);   /* amber: waiting on the user */
  /* neutral white/grey base comes from the shadcn neutral baseColor tokens */
}

@theme inline {
  --font-sans: var(--font-geist);        /* Geist, UI text */
  --font-mono: var(--font-geist-mono);   /* Geist Mono, every metric number */
}
```

`layout.tsx` sets `Geist({ variable: "--font-geist" })` and `Geist_Mono({ variable: "--font-geist-mono" })` on `<html className>`. The oklch values above are owner-confirmed. Semantic colors are referenced by name (`text-kept`, `bg-dropped`, etc.) so a component never hard-codes a hex. No Halloween styling anywhere (Requirement 2.6). Mobile-friendly at 360 CSS px is a layout constraint on every page and is checked by the gallery at a 360px viewport.

### Component catalogue

Every component names its layer, props, server/client nature and the requirement it serves. Atoms and molecules are presentational (props only; no `copy()`, no data client — Requirement 13.2). "use client" is set only for interaction (Requirement 13.3).

#### Atoms (`src/components/atoms/`)

| Component | Props | Server/Client | Serves |
| --- | --- | --- | --- |
| `MonoNumber` | `{ value: number \| string; className? }` | Server (presentational) | 2.2, 3.8, 5.5, 8.3, 9.14, 13.5 — renders one metric number in Geist Mono |
| `TierBadge` | `{ tier: number; before: string; after: string }` | Server | 3.1–3.2 — wraps `ui/badge`; renders before-text, `MonoNumber(tier)`, after-text |
| `StatusLabel` | `{ label: string; status: "draft"\|"published"\|"archived" }` | Server | 10.2 — colored chip from `ui/badge` |
| `DisclaimerText` | `{ text: string }` | Server | 3.7, 9.22, 10.6 — renders a passed disclaimer string |
| `IconLabel` | `{ icon: LucideIcon; label: string }` | Server | 2.3 — lucide icon + text |
| `FieldError` | `{ message?: string }` | Server | 4.6, 6.5, 6.10 — small error text under a field |
| `SubmitButton` | `{ label: string; pending: boolean; disabled? }` | Client | 8.6, 8.12, 6.x — wraps `ui/button`, disables while pending |

`MonoNumber` is the single atom every metric number flows through (Requirement 13.5, and 2.2/3.8/5.5/8.3/9.14). The import-graph test additionally asserts that number-bearing organisms render through it (see Testing Strategy).

#### Molecules (`src/components/molecules/`)

| Component | Props | Server/Client | Serves |
| --- | --- | --- | --- |
| `ValidityBadge` | `{ tier: number; label: string; template: string }` | Server | 3.1–3.2, 3.9 — Badge-size ladder. `label` = resolved rung label; `template` = raw `badge.rung_template` ("Rung {rung} of 5 · {label}"). Visible text equals the filled template; the rung number is rendered once, through `MonoNumber`. Throws naming the value for a `tier` outside integers 0–5 (3.10). Helpers in `validity-tier.ts`: `assertValidityTier`, `splitBadgeTemplate` |
| `ValidityLadderFull` | `{ tier: number; rungLabels: Record<0..5,string>; humanGate: string; disclaimer: string }` | Server | 3.1, 3.5–3.8 — Full-size ladder: rungs 5→1, `aria-current="step"` on the current rung, `humanGate` between rung 4 and rung 3; at tier 0 no listed rung is marked |
| `TemplateText` | `{ templateName: string; template: string; values: Record<string, ReactNode> }` | Server | 1.4, 13.5 — fills a raw template with React nodes (for example `MonoNumber`); pure `splitTemplate(templateName, template, allowed)` in `template-segments.ts` splits the template into text and placeholder segments and throws naming the template and the placeholder for an unknown or missing one |
| `RoleToggle` | `{ value: "scientist"\|"business"\|null; onChange(role); labels: {scientist, business}; name?; labelledBy? }` | Client | 4.1–4.2, 4.7 — wraps `ui/radio-group` |
| `LikertScale` | `{ options: {value:number,label:string}[]; selected: number\|null; onSelect(value:number); labelledBy?; disabled? }` | Client | 8.1–8.2, 8.6 — one choice per option, label shown, numeric value submitted |
| `ProgressBar` | `{ current: number; total: number; template: string; templateName: string; placeholders: { current: string; total: string } }` | Server | 5.5, 8.3, 9.15 — raw template; item progress uses placeholders `{current:"current", total:"total"}`, the norms bar uses `{current:"count", total:"target"}`; both numbers render through `MonoNumber`; throws if `total <= 0` or `current < 0`; the bar stops at 100% |
| `CatalogCard` | base `{ name; responseCount; normsTarget; countTemplate; linkToken?: string\|null }` plus either `{ sourceType: "app_built"; tier; tierLabel; badgeTemplate }` or `{ sourceType: "external"; externalLabel }` | Server | 5.2–5.7, 3.11 — name, badge or external label, count template with both numbers via `MonoNumber`; links to `/s/{token}` (URI-encoded) when a token is given |
| `ShareLinkRow` | `{ url; active; useCount; expiresAt: string\|null; maxUses: number\|null; labels: { active; inactive; useCount; expiresAt; maxUses; notSet } }` | Server | 11.4 — one share-link row; labels come from `share.label_active`, `share.label_inactive`, `share.label_use_count`, `share.label_expires`, `share.label_max_uses`, `share.label_not_set`. `expiresAt` shows as a medium date in UTC, `new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })`, inside `<time dateTime>` that keeps the stored ISO string; `null` shows `share.label_not_set` |
| `DimensionFeedback` | either `{ dimensionName; tier: 1; ownMean; tierText }` or `{ dimensionName; tier: 2\|3; percentile; percentileTemplate; comparisonCount; tierTemplate }` | Server | 9.1, 9.8–9.13 — one dimension section. Tier 1 takes the filled `feedback.tier1` text. Tiers 2/3 take raw templates plus numbers; `percentile` and `comparisonCount` render through `MonoNumber` |

`ValidityBadge`/`ValidityLadderFull` receive resolved rung labels (the page calls `copy()` and builds the rung-label map); `ValidityBadge` additionally receives the raw `badge.rung_template` so the rung number goes through `MonoNumber`. `tier` validation (Requirement 3.10) lives here because it is pure and presentational: a value outside integers 0–5 throws an `Error` naming the received value.

**Molecules take raw copy templates plus numbers** so every metric renders through `MonoNumber`. A caller never passes a filled string that contains a metric number.

#### Organisms (`src/components/organisms/`)

| Component | Props | Server/Client | Serves |
| --- | --- | --- | --- |
| `MeasureBox` | `{ heading; roleLabels; generateLabel; validationMessage; action }` | Client (wraps form + `RoleToggle`) | 4.1–4.7 |
| `CatalogSection` | `{ cards: CatalogCardProps[]; emptyText; errorText?; error? }` | Server | 5.1, 5.8, 5.9 |
| `AuthForm` | `{ mode: "sign-in"\|"sign-up"; labels; action; presetRole? }` | Client | 6.2–6.5, 6.10 — shows the error string returned in the action state |
| `ConsentScreen` | `{ title; body; agreeLabel; declineLabel; declineClosing; onAgree }` | Client | 7.3, 7.6, 7.7 — `body` arrives with `{data_policy}` already filled; decline shows `declineClosing` and submits nothing |
| `ItemRunner` | `{ items; responseFormat; progressTemplate; backLabel; nextLabel; submitLabel; submitAction }` | Client | 8.1–8.12 |
| `ResultView` | `ResultViewProps` (below) | Server (hosts client `ShareButton`) | 9.1–9.22 |
| `ShareButton` | `{ url: string; label; confirmText }` | Client | 9.17–9.20 |
| `DashboardList` | `{ scales; statusLabels; emptyText }` | Server | 10.1–10.3 |
| `ScaleDetail` | `{ scale; ladderLabels; disclaimer; businessDisclaimer? }` | Server | 10.4–10.7 |
| `ShareLinkManager` | `{ scaleId; published; links; createAction; needsPublishedText; createLabel; errorText }` | Client (create control) + server list | 11.1–11.7 |

```ts
// ResultView: the respondent disclaimer is always the first block (Requirement 9.22).
type ResultViewProps = {
  disclaimer: string;                       // copy("respondent.result_disclaimer")
  body:
    | { kind: "scores"; sections: DimensionFeedbackProps[];
        normsProgress: { count: number; target: number; template: string };  // raw respondent.norms_progress_template
        share: { url: string; label: string; confirmText: string } | null }
    | { kind: "hidden"; thankYou: string;   // hide_results = true
        normsProgress: { count: number; target: number; template: string };
        share: { url: string; label: string; confirmText: string } | null }
    | { kind: "feedback_error"; savedError: string };  // Requirement 9.21: no score, count, bar or share
};
```

`ResultView` renders `DisclaimerText(disclaimer)` before the body for every variant, including `hidden` and `feedback_error`. The page reads `respondent.result_disclaimer` before calling the Feedback_Function, so the disclaimer key is resolved even when feedback fails.

Client organisms receive every text as a prop and receive server actions (`action`/`createAction`/`submitAction`) bound by the page; they import no `copy()` and no Supabase (Requirement 13.4). `ItemRunner` holds the per-item selection and navigation state and disables Next/Submit until the current item is answered (Requirement 8.6), restores the previous answer on Back (8.4), and keeps answers after an `invalid submission:` error (8.10). It records the start time when the first item is shown and passes the answers and the start/end timestamps to `submitAction`.

#### Templates (`src/components/templates/`)

| Component | Props | Server/Client | Serves |
| --- | --- | --- | --- |
| `PageShell` | `{ children; header?; footer? }` | Server | 2.1, 2.5 — page frame, 360px-safe |
| `CenteredCard` | `{ children }` | Server | 2.5 — consent/auth/result single-column layout |

#### Pages (routes in `src/app/`)

| Route | Reads copy / data | Serves |
| --- | --- | --- |
| `/` (`page.tsx`) | `copy()` for Measure_Box + catalog chrome; `catalog_list` via Session_Client | 4, 5 |
| `/sign-in`, `/sign-up` | auth copy; auth server actions | 6 |
| `/generate` | `pipeline_pending.body`; guarded | 4.3–4.5 |
| `/s/[token]` (consent → items → result segments) | `resolve_share_link`, consent/feedback copy, `submit_response`, `respondent_feedback`, `respondent.result_disclaimer` | 7, 8, 9 |
| `/dashboard`, `/dashboard/scales/[id]` | `scales`/`share_links` via Session_Client; dashboard copy | 10, 11 |
| `/dev/components` | TEST ONLY sample props | 13.6, 13.7 |

### Respondent submission (Requirement 8.7)

The submit server action in `src/app/actions/submit.ts` builds its RPC arguments through the pure `buildSubmitArgs(token, answers, startedAt, endedAt)` in `src/lib/respondent/`:

```ts
// p_user_agent is always null: the browser user agent is not read or sent,
// so the consent text (which lists answers, scores and time taken) stays accurate.
{ p_token: token, p_answers: answers,
  p_completion_time: Math.floor((endedAt - startedAt) / 1000),  // whole seconds
  p_user_agent: null }
```

The action never reads the `user-agent` request header. `buildSubmitArgs` throws when `endedAt < startedAt`.

### The Session_Client and the proxy (Requirement 6)

`src/lib/supabase/server.ts`:

```ts
// Session_Client: @supabase/ssr, publishable key only, cookie-based.
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { checkPublicEnv } from "./env";

export async function createClient() {
  const cookieStore = await cookies();
  const { url, publishableKey } = checkPublicEnv();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component; the proxy refreshes the session.
        }
      },
    },
  });
}
```

- Uses only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` through the existing `checkPublicEnv()` (Requirement 6.8). Never imports `admin.ts`.
- Runs as `anon` with no session and as `authenticated` with a Creator session (Requirement 6.1).

`src/proxy.ts` (v16 name; next to `src/app`, not at the repository root) calls a helper in `src/lib/supabase/proxy.ts` that creates a request-scoped `createServerClient`, calls `supabase.auth.getClaims()` to refresh the token and write cookies on the response, and redirects a signed-out request for `/dashboard/**` or `/generate` to `/sign-in?next=<path and query>` (Requirement 6.6). In `@supabase/ssr` 0.12.7 the `setAll` callback receives a second `headers` argument; the proxy copies those headers onto its response. `src/lib/supabase/proxy.ts` exports `isProtectedPath`, `signInRedirectUrl`, `SIGN_IN_PATH` and `RETURN_PATH_PARAM` (`"next"`); the Landing_Page (task 11.2) may reuse them. `matcher` excludes `_next/static`, `_next/image`, `favicon.ico` and static image files. The proxy does not grant access by itself — RLS is the real gate; it only refreshes the session and short-circuits obvious unauthenticated navigation.

Sign-up/sign-in/sign-out are **server actions** in `src/app/actions/auth.ts`:
- `signUp`: `auth.signUp({ email, password, options: { data: { role } } })` — `role` is `scientist` or `business`, stored in user metadata so `handle_new_user` writes `user_profiles.role` (Requirement 6.2). Local `enable_confirmations: false` gives a session immediately; the action then `redirect`s to the `next` return path or `/dashboard`. **Return parameter `next`:** the sign-in and sign-up actions accept `next` only if it is a same-site relative path (starts with `/` but not `//`); otherwise they redirect to `/dashboard`. The proxy sends signed-out protected requests to `/sign-in?next=<path and query>`. On failure it returns `{ message: copy("auth.sign_up_error") }` through `useActionState` and stays on `/sign-up` (Requirement 6.10).
- `signIn`: `auth.signInWithPassword`; on failure returns `{ message: copy("auth.error_generic") }` and stays on `/sign-in` (Requirement 6.5).
- `signOut`: `auth.signOut`, then `redirect("/")` (Requirement 6.4).

The Service_Role_Client is imported only in the Result_Page server code to call `respondent_feedback` (Requirements 6.9, 9.3); the import-graph test enforces this.

## Data Models

Types the UI passes around (mirroring the RPC result shapes; no new tables beyond the Feedback_Migration).

```ts
// From catalog_list
type CatalogRow = {
  id: string; name: string; construct_name: string;
  source_type: "app_built" | "external";
  citation: string | null; doi: string | null;
  license_status: "open" | "closed" | "unknown" | null;
  verification_note: string | null;
  dimensions: unknown; validity_tier: number | null;
  response_count: number; search_rank: number | null;
  catalog_link_token: string | null;
};

// From resolve_share_link
type ResolvedLink = {
  scale_id: string; name: string; construct_name: string;
  items: { id: string; text: string; dimension: string; reverse_keyed: boolean }[];
  dimension_names: string[];
  response_format: { min_option: number; max_option: number;
    options: { value: number; label: string }[] };   // label now required (Req 15)
  data_policy: "research" | "private";
  hide_results: boolean; validity_tier: number | null;
};

// Arguments of submit_response (Req 8.7)
type SubmitArgs = {
  p_token: string; p_answers: Record<string, number>;
  p_completion_time: number;  // whole seconds, >= 0
  p_user_agent: null;         // always null
};

// From submit_response
type SubmitResult = { status: "ok"; dimension_scores?: Record<string, number> };

// From respondent_feedback (new RPC)
type Feedback = {
  total_response_count: number;         // N, includes own response
  comparison_count: number;             // N - 1
  percentiles: Record<string, number> | null; // integer 0..100 per dimension, or null
  share_token_usable: boolean;
  catalog_link_token: string | null;   // usable catalog token, else null
};
```

The answers object built by `ItemRunner` (Requirement 8.8) has one key per item id with a numeric value drawn from `response_format.options[*].value`.

### Feedback tier selection (Requirements 9.6–9.11, Glossary)

Given `comparisonCount = feedback.comparison_count`, `tier2Min = get("procedure","feedback_tiers.tier2_min")`, `tier3Min = get("procedure","feedback_tiers.tier3_min")`:

- Tier 1 when `comparisonCount < tier2Min` → show own mean per dimension, no comparison, with `feedback.tier1`.
- Tier 2 when `tier2Min <= comparisonCount < tier3Min` → percentile + `feedback.tier2` with `{count}` = `comparisonCount`.
- Tier 3 when `comparisonCount >= tier3Min` → percentile + `feedback.tier3` with `{count}` = `comparisonCount`.

Exactly one tier applies for all values (total order on the integer line). The percentile integer comes straight from the Feedback_Function, filled into `result_phrasing.allowed[0]` ("… higher than {percentile}% of respondents so far"); the UI does no rounding or rescaling (Requirement 9.12). The Norms_Progress_Bar label uses `respondent.norms_progress_template` with `{count}` = `total_response_count` (N) and `{target}` = `tier3Min`. At N = `tier3Min` the bar reads full while feedback is still tier 2, because only N − 1 others exist (owner decision).

`buildResultTexts(feedback, tier2Min, tier3Min, templates)` in `src/lib/respondent/` keeps returning `{ tier, tierText, normsLabel }`, taking the raw template strings as input so it stays pure.

**How the page uses it with the molecules.** The page reads the raw `feedback.tier2`, `feedback.tier3`, `respondent.norms_progress_template` and the percentile phrasing `result_phrasing.allowed[0]` with `get("copy", …)`, not `copy()`: `CopyKeyPath` covers string-valued keys only, and `copy()` throws on a template that has placeholders but no values. The page uses only `tier` from `buildResultTexts()` to choose the `DimensionFeedback` variant. `tierText` is passed on for tier 1 only (`feedback.tier1`, unfilled). For tiers 2 and 3 the page passes the raw `feedback.tier2` or `feedback.tier3` as `tierTemplate`, `comparison_count` as `comparisonCount`, the raw percentile phrasing as `percentileTemplate` and the integer from `respondent_feedback.percentiles` as `percentile`. `ResultViewProps.normsProgress` carries `count` = Total_Response_Count, `target` = `tier3Min` and the raw `respondent.norms_progress_template`; `ProgressBar` renders it with placeholders `{current:"count", total:"target"}`. `normsLabel` stays in the return value for the pure-function tests (Property 10) and is not rendered by the page.

### Scale-controlled keys

Any map built from scale-controlled keys (item ids, dimension names, option values, `dimension_scores`, `p_scores`, selections, percentiles) is built with `Object.fromEntries` or a `Map` and looked up with `Object.hasOwn`, never with plain object assignment, `in` or bare property access. A scale item id of `"__proto__"` broke `buildAnswers`; that is fixed, and every helper, organism and page that handles these maps follows the same rule.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

PBT applies to the pure logic of this spec: the placeholder filler, the tier selection and result-text builder, the answers-object and submit-argument builders, the ValidityBadge/ladder tier validation, the percentile formula in the Feedback_Function (tested through pgTAP), and the import-graph boundary (tested by the existing pure import-graph functions). UI layout and shadcn rendering are not property-tested; they use the Component_Gallery and example tests. The consent `{data_policy}` choice (two values), the result-disclaimer position (three variants), the owner-text literals and the demo loader abort are example or integration tests (see Testing Strategy).

The TypeScript properties use fast-check 4.11.0 + vitest; each runs ≥ 100 iterations with a fixed seed and is tagged `Feature: ui-shell, Property N: <text>`. The percentile properties run in pgTAP with `setseed()` and printed counterexamples.

### Property 1: Copy placeholder round-trip

*For any* copy text containing a set of `{lower_snake_case}` placeholders and any mapping that supplies a string or number value for each, `fillPlaceholders` returns a string in which every placeholder token is replaced by its value and no placeholder token remains.

**Validates: Requirements 1.4, 7.3**

### Property 2: Missing placeholder is an error

*For any* copy text with at least one placeholder and any value map missing at least one of those placeholders, interpolation throws an error whose message names the key and the first missing placeholder.

**Validates: Requirements 1.5**

### Property 3: Exactly one feedback tier

*For all* comparison counts (≥ 0) and all decided `tier2_min` and `tier3_min` with `tier2_min <= tier3_min`, the tier-selection function returns exactly one of tier 1, 2 or 3, following the Glossary boundaries (tier 1 below `tier2_min`, tier 2 in `[tier2_min, tier3_min)`, tier 3 at or above `tier3_min`).

**Validates: Requirements 9.6, 9.7**

### Property 4: Answers object covers exactly the items with valid values

*For any* scale item list and any selection of one option per item, the answers object the runner builds has keys equal to the set of item ids and each value equal to one of the scale's `response_format.options` values.

**Validates: Requirements 8.8**

### Property 5: Validity tier bounds

*For all* integers 0–5, `ValidityBadge` renders a badge whose label equals the text mapped to that rung; *for any* value outside the integers 0–5, it throws an error naming the received value.

**Validates: Requirements 3.9, 3.10**

### Property 6: Percentile formula

*For all* comparison groups and submitted scores with `comparisonCount >= tier2Min` and `comparisonCount >= 1`, the Feedback_Function returns, per dimension, an integer `floor(100 × strictly-lower-count ÷ comparisonCount)` in 0–100, counting a tied score as not lower.

**Validates: Requirements 14.12, 14.14, 14.15, 9.12**

### Property 7: Own response excluded from comparison

*For any* set of human responses of a scale and a submitted score matching one stored row, the Feedback_Function's comparison count equals the total response count minus one (exactly one Own_Response_Row removed).

**Validates: Requirements 14.7, 14.10**

### Property 8: Simulated rows never change the counts

*For any* human-response set and any additional rows in `sim_*` tables, the Feedback_Function returns the same total count, comparison count and percentiles as without the simulated rows.

**Validates: Requirements 14.16, 14.17, 9.16**

### Property 9: Client components never reach privileged modules

*For any* `"use client"` module in `src/components/**` or `src/app/**`, no import chain reaches the Copy_Helper, `src/agents/**`, `src/lib/supabase/admin.ts` or `src/lib/supabase/service-role.ts`.

**Validates: Requirements 13.4**

### Property 10: Result texts use the right count

*For any* feedback result with total count N ≥ 1 (comparison count N − 1) and any decided `tier2_min <= tier3_min`, `buildResultTexts` fills `{count}` of the tier-2 or tier-3 text with N − 1, fills `{count}` of `respondent.norms_progress_template` with N and `{target}` with `tier3_min`, and uses `feedback.tier1` unfilled when the tier is 1.

**Validates: Requirements 9.8, 9.10, 9.11, 9.15**

### Property 11: Submit arguments never carry a user agent

*For any* token, any answers object and any start/end timestamps with start ≤ end, `buildSubmitArgs` returns `p_user_agent === null` and a `p_completion_time` that is a non-negative integer equal to the elapsed whole seconds.

**Validates: Requirements 8.7**

## Error Handling

- **ConfigError on a page (Requirement 1.12).** A page or server organism that reads an unset copy key or `feedback_tiers.*` throws `ConfigError` (reason `unset`, naming the key). Each route segment has an `error.tsx` (Client Component) that renders the page-level error view. Because Next.js strips a Server Component error message in production and forwards only a `digest`, the ConfigError key must survive: the server segment catches `ConfigError` explicitly, reads `err.key`, and rethrows a plain `Error`. To avoid a loop when `errors.page_config` is the unset key, the catch builds the message from the loader's own `ConfigError.message` (already a complete sentence naming the key and file, built in code, not from copy-text); in production the digest links to the server log that holds the full text, and in development the message shows directly. The error view names the key (Requirement 1.12) and stops rendering the page.
- **`feedback_tiers.tier2_min` is unset today.** It is the only undecided value this spec reads. Until the owner sets it in `app-config/psychometric-procedure.yaml`, the Result_Page stops with the ConfigError naming `feedback_tiers.tier2_min` (Requirement 9.4) after the submission was saved. The page reads `tier2_min` and `tier3_min` before calling the Feedback_Function. The Landing_Page, consent and item screens do not read `tier2_min` and work with the Demo_Fixture loaded.
- **Catalog load failure (Requirement 5.9).** `catalog_list` is awaited in a try/catch inside `CatalogSection`'s data loader; a failure renders `catalog.error` and the Measure_Box and page frame stay usable. An unset `feedback_tiers.tier3_min` is a ConfigError that stops the whole Landing_Page (Requirement 5.10) because the Norms_Target is read before the cards render.
- **Respondent link failures (Requirements 7.2, 8.9).** `resolve_share_link` returning no row and `submit_response` raising `share link is not available` both render the single `respondent.unavailable` message. The flow distinguishes `submit_response` errors by message prefix only where the contract promises it: `invalid submission:` → `respondent.submit_error`, keep answers (Requirement 8.10); the unavailable string → the unavailable message.
- **Unknown data policy.** `consentPolicyKey` throws naming the received value when `data_policy` is neither `research` nor `private`; the consent page then shows the page error view. An unset policy text key raises the ConfigError naming it (Requirement 7.5).
- **Feedback failure after a saved submission (Requirement 9.21).** The Result_Page calls `respondent_feedback` in a try/catch. On any error or no result, it renders `ResultView` with `kind: "feedback_error"`: the result disclaimer first (Requirement 9.22), then `respondent.saved_error`, and no score, count, progress bar or share control. This also covers the "no Own_Response_Row" path (the function raises naming `p_scores`).
- **Share-link insert failure (Requirement 11.7).** The create action returns an error state rendered as `share.create_error`; no row appears.
- **Auth failure (Requirements 6.5, 6.10).** Returned through `useActionState`: `auth.error_generic` on `/sign-in`, `auth.sign_up_error` on `/sign-up`; the visitor stays on the same page.
- **Fail explicitly (core rules).** No `??`/`||`/default-parameter fallback for any config value; the loader's ConfigError is allowed to propagate to the page error view.

## Database design — the Feedback_Migration (Requirements 14, 15)

One new migration file, timestamped later than every existing migration (latest today is `20261130060937`): `supabase/migrations/20261201000000_respondent_feedback_and_option_labels.sql` (exact timestamp chosen at task time with `supabase migration new`). It changes no existing migration file (Requirement 14.1).

### `public.respondent_feedback(p_token text, p_scores jsonb, p_min_n integer)` (Requirement 14)

- `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names, owned by `postgres` (Requirement 14.2); EXECUTE revoked from `public`, `anon`, `authenticated`, granted to `service_role` only (Requirement 14.3). This matches the existing `security_hardening.test.sql` expectations, which assert every public function has a fixed empty `search_path`; the new function adds no executable entry for anon/authenticated, so no edit there is needed beyond confirming the function is service_role-only.
- Validation order:
  1. If `p_min_n is null` → raise naming `p_min_n` (Requirement 14.4).
  2. If `p_scores` is not a JSON object, or holds a key that is not a dimension name of the scale, or a value that is not a number → raise naming the offending key or the parameter (Requirement 14.16).
  3. Resolve the link: select the `share_links` row by `p_token` and join the scale. If no row, or the scale `status` is not `published` → `return` no result (same for both; Requirement 14.5). The function does **not** check `active`, `expires_at` or `max_uses` for returning a result (Requirement 14.6) — a link closed or used up by the respondent's own submission still yields feedback.
  4. `total_response_count` = count of `public.human_responses` of the scale (Requirement 14.7). Reads `human_responses` only; no `sim_*` table (Requirement 14.17).
  5. Own_Response_Row: pick one `human_responses` row of the scale whose `dimension_scores` equals `p_scores` on every key in `p_scores` (any one row when `p_scores` is the empty object). If none → raise naming `p_scores` (Requirement 14.10).
  6. `comparison_count` = `total_response_count - 1` (Requirement 14.7).
  7. Percentiles: when `comparison_count >= p_min_n` **and** `comparison_count >= 1`, for each dimension key in `p_scores` compute `floor(100 × (count of comparison rows strictly lower on that dimension) ÷ comparison_count)` (Requirements 14.12, 14.14, 14.15). When `comparison_count < p_min_n` or `comparison_count = 0` → percentiles null (Requirements 14.11, 14.13). The comparison group excludes exactly the Own_Response_Row (by its row id).
  8. Usable_Link flag: whether `p_token`'s link passes every `resolve_share_link` condition (active, not expired, within `max_uses`, scale published) (Requirement 14.8).
  9. Catalog token: the scale's `catalog`-purpose link token when that token is a Usable_Link, else null (Requirement 14.9).
- Returns a JSON object with `total_response_count`, `comparison_count`, `percentiles` (object or null), `share_token_usable` (bool), `catalog_link_token` (text or null).

**Percentile formula (owner-decided, recorded in requirements):** comparison group = all human responses minus one own row; `floor(100 × strictly-lower ÷ others)`; ties count as not lower; percentiles returned only when `others >= p_min_n`.

### `CREATE OR REPLACE` of `validate_and_normalize_scale_insert()` (Requirement 15)

The migration replaces the function body, keeping every existing check unchanged, and adds one rule in the options loop: each `response_format.options` entry must have a `label` that is a non-empty string (Requirement 15.2). A missing, non-string or empty-string label raises `check_violation` with a message naming the `label` field. A row whose every option has a non-empty string label and passes the existing checks is accepted (Requirement 15.3). The trigger binding (`scales_00_validate_and_normalize`) is untouched. No data backfill, no stored-row modification (Requirement 15.6) — the only stored scales are test fixtures and the Demo_Fixture, which carry labels. The function stays `SECURITY INVOKER` with `search_path = ''` so `security_hardening.test.sql`'s mode assertions still hold.

### pgTAP changes

- **New `respondent_feedback.test.sql`** asserting (Requirement 14.18): `anon` and `authenticated` are denied EXECUTE; a comparison count below `p_min_n` returns no percentile; the Own_Response_Row is excluded (comparison count = total − 1); a known percentile for a fixture with ties and strictly-lower scores; `sim_*` rows leave counts and percentiles unchanged; an unknown token returns no result; a token of an unpublished scale returns no result; an inactive, expired or used-up link of a published scale returns a result reported as not a Usable_Link; a null `p_min_n` raises naming `p_min_n`. Property-style percentile checks use `setseed()` with a fixed documented seed and `diag()` on failure.
- **New `option_labels.test.sql`** asserting rejection of a missing, non-string and empty-string label and acceptance of a labeled format (Requirement 15.5).
- **Edit existing fixtures (Requirement 15.4).** Every pgTAP file that inserts a `response_format` adds a non-empty `label` to each option (for example `{"value":1,"label":"TEST ONLY 1"}`), changing fixture values only and no assertion. The affected files (each uses the `{"value":n}` form today): `catalog_link`, `catalog_visibility`, `count_and_use`, `creator_write_protection`, `external_scales`, `hide_results`, `max_uses_boundary`, `resolve_share_link`, `share_links`, `sim_isolation`, `submit_bad_link`, `submit_policy_copy`, `submit_validation`, and the `generate_series`-built formats in `scoring.test.sql` (add a `label` built from the series index). No assertion text changes. After the migration applies, every existing pgTAP test still passes (Requirement 15.4).

### Copy-text test change (Requirement 16)

`src/lib/config/__tests__/copy-text.test.ts`:
- Replace the plain `"diagnosis"` entry in `DIAGNOSTIC_TERMS` with a negative-lookbehind pattern mirroring `VALIDATION_PATTERN`: a `DIAGNOSIS_PATTERN = /(?<!\bnot a )\bdiagnosis\b/i`, so "diagnosis" is flagged everywhere except inside "not a diagnosis" (Requirement 16.1).
- Accept "not a validated or diagnostic instrument": `"diagnostic"` is not a forbidden term today and `validated` does not match `VALIDATION_PATTERN`, so the `screening_draft_disclaimer` literal passes as-is (Requirement 16.2). No new blocking of "diagnostic" is added.
- Keep every other forbidden phrase and diagnostic term with its current rule (Requirement 16.3).
- Add scanner self-checks: `DIAGNOSIS_PATTERN` flags "diagnosis" alone, does not flag "not a diagnosis", and the disclaimer string "not a validated or diagnostic instrument" passes every check (Requirement 16.4).
- **Ordering:** this change lands in the same task as, or before, the task that writes `informed_consent.body` ("It is not a diagnosis …") and `respondent.result_disclaimer` ("Screening draft, not a diagnosis.") into `copy-text.yaml`. With both in place, every owner text passes the unchanged remaining checks (Requirement 16.5).

## Local demo data — Demo_Fixture (Requirement 12)

### Files

- `supabase/dev-fixtures/demo-data.sql` — the Demo_Fixture. Outside `supabase/seed.sql` and `supabase/migrations/`, not listed in `supabase/config.jsonc` `seed.sql_paths` (Requirement 12.1). It never takes part in a migration, `supabase db reset` seeding or `supabase db push` (Requirement 12.12).
- `supabase/dev-fixtures/load-demo-data.sh` — the Demo_Load_Command wrapper.

### Load command choice: `psql` inside the database container

The Demo_Load_Command runs the fixture with the `psql` client that ships inside the local Supabase database container, through `docker exec`:

```bash
bash supabase/dev-fixtures/load-demo-data.sh you@example.com
```

The wrapper does three things, and nothing else:

1. **Argument check.** If no email argument is given, it prints `usage: load-demo-data.sh <creator_email>` and exits 1.
2. **Preflight (Requirement 12.15).** It runs `docker inspect -f '{{.State.Running}}' supabase_db_the-constructors`. If the command fails or prints anything other than `true`, it prints `Cannot reach the local database: container supabase_db_the-constructors is not running or does not exist. Start it with 'npx supabase start'.` and exits 1 before sending any SQL.
3. **Load.** It streams the fixture into the container:

```bash
docker exec -i supabase_db_the-constructors \
  psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction \
       -v creator_email="$1" < supabase/dev-fixtures/demo-data.sql
```

and exits with psql's status. If the container is running but the database inside does not accept connections, psql's own error names the socket it tried, and the wrapper adds `Load failed against container supabase_db_the-constructors.` before exiting non-zero.

**Why this route.** The owner's machine has Docker and the container `supabase_db_the-constructors`, but no host `psql` (verified). The container's `psql` matches the server version and needs no connection string, port or password on the host, so the fixture and wrapper hold no secret (Requirement 12.8). A `tsx` loader would need either a new Postgres client package and a database URL, or would itself spawn `docker exec`, adding TypeScript code for the same result. The thin bash wrapper exists for two reasons a bare one-liner cannot cover: Docker's message for a stopped container names the container id rather than its name, so the preflight prints a message that names `supabase_db_the-constructors`; and the `<` redirect does not work in PowerShell, so the documented command is `bash …`, which runs in the Git Bash shell the owner uses. No `psql`, `pg` package or new npm dependency is added on the host (Requirement 12.13).

### Passing the email into a `DO` block

psql interpolates `:'creator_email'` only outside quoted text, and a `DO $$ … $$` body is quoted text. The fixture therefore starts with top-level psql commands, then reads the value inside `DO` through a custom setting:

```sql
\if :{?creator_email}
\else
  \echo 'creator_email is required: pass -v creator_email=<email>'
  select 1/0;  -- stop: ON_ERROR_STOP aborts, the single transaction inserts nothing
\endif

select set_config('app.creator_email', :'creator_email', true);  -- transaction-local

do $$
declare
  v_email text := current_setting('app.creator_email');
  v_creator uuid;
begin
  select id into v_creator from auth.users where email = v_email;
  if v_creator is null then
    raise exception 'demo fixture: no local Creator account with email %', v_email;
  end if;
  -- inserts follow, using v_creator
end
$$;
```

- `set_config(..., true)` scopes the setting to the transaction that `--single-transaction` opens, so it does not leak into later sessions. (`set app.creator_email = :'creator_email'` is equivalent; `set_config` is used because it takes the value as an ordinary function argument.)
- No match raises an exception naming the email; `ON_ERROR_STOP=1` with `--single-transaction` rolls back, so nothing is inserted (Requirements 12.9, 12.14).
- The fixture is idempotent: every inserted row uses a fixed TEST ONLY id with `on conflict (id) do nothing`, so a second run inserts no duplicate (Requirement 12.10).

### Inserted rows

- One published app-built scale, `creator_role = 'scientist'`, `data_policy = 'research'`, items, dimensions and a `response_format` whose every option carries a `label` (Requirement 12.2). `validity_tier` is set to 3 by an update run after `set local role service_role` (Requirement 12.3), then `reset role`. One `share`-purpose link (Requirement 12.4); the catalog link is created automatically by the `create_catalog_link` trigger on publish. The token is generated by the database.
- One published external scale with citation fields only, `license_status = 'unknown'`, no items, no catalog link (Requirement 12.5).
- Every name, construct name, item text, option label, dimension text and citation field marked `TEST ONLY` (Requirement 12.6); no real DOI, citation, license claim or item text (Requirement 12.7).
- After the inserts the fixture prints the share token with a final `select token from public.share_links where scale_id = '<fixed demo id>' and purpose = 'share';`, so the owner can open `/s/<token>`.

### Documentation

`supabase/README.md` gets a "Local demo data" section (task) stating: the prerequisite (`npx supabase start`, a local Creator account created through `/sign-up`), the command `bash supabase/dev-fixtures/load-demo-data.sh you@example.com`, that the email must match that local account and the load aborts with the email named otherwise, that a stopped container stops the load with a message naming `supabase_db_the-constructors`, how to read the share token (printed at the end of the run, or the same `select` through `docker exec -i supabase_db_the-constructors psql -U postgres -d postgres -c "…"`), and that the fixture is never a migration, never seeded by `db reset` and never pushed to Supabase Cloud (Requirement 12.11).

With the fixture loaded, the Landing_Page, catalog and respondent flow up to submission render with owner texts; the Result_Page stops with the ConfigError naming `feedback_tiers.tier2_min` until the owner sets that value.

## UI steering file

`.kiro/steering/ui-components.md` is written in this phase with `fileMatch` inclusion for `src/components/**` and `src/app/**`, stating the Component_Layer rules (layers, presentational atoms/molecules, `"use client"` only for interaction, `MonoNumber` for every metric, copy only on the server, the gallery) so later UI specs (the run screen) follow the same structure (Requirement 13.8). It follows the structure steering rules: kebab-case name, short, no file-reference syntax for planned files. The requirements update does not contradict it, so it is unchanged.

## Testing Strategy

**Dual approach.** Unit/example tests for concrete behavior and edge cases; property tests for the pure logic above; pgTAP for the database; the Component_Gallery and import-graph tests for the UI boundary; an integration run for the demo loader.

- **Property tests (fast-check 4.11.0 + vitest, ≥ 100 iterations, fixed seed, tagged `Feature: ui-shell, Property N`):** Properties 1–5, 9, 10 and 11 run in TypeScript on pure functions (`fillPlaceholders`, tier selection, `buildResultTexts`, the answers builder, `buildSubmitArgs`, tier validation, the import-graph walk reusing `src/agents/__tests__/import-graph.ts`). Properties 6–8 run in pgTAP against the real `respondent_feedback` code path with `setseed()` and `diag()` counterexamples; expected percentile values come from a real run on the fixture, not hand-typed (testing steering).
- **Import-graph boundary test (Requirement 13.4).** A vitest test reuses the pure functions in `src/agents/__tests__/import-graph.ts` (`findClientModules`, `findViolations`) over the whole `src` tree, with a forbidden set of `src/lib/copy/copy.ts`, every `src/agents/**` entry, `src/lib/supabase/admin.ts` and `src/lib/supabase/service-role.ts`. It asserts no `"use client"` module reaches any of them. The existing `CLIENT_FORBIDDEN` set is extended to include the copy helper; the agents-boundary test is unchanged.
- **MonoNumber coverage test (Requirement 13.5).** A test scans number-rendering molecules/organisms (`ProgressBar`, `CatalogCard`, `DimensionFeedback`, result/dashboard views) and asserts they render metric numbers through `MonoNumber` (import presence plus a rendered-output check with React Testing Library in jsdom).
- **Owner texts and schema (Requirements 1.13, 1.14).** The committed-config test asserts each Owner_Wording_Key in `copy-text.yaml` equals the literal text of the requirements table, character for character. Schema unit tests assert that `informed_consent.body` without `{data_policy}`, `feedback.tier2`/`feedback.tier3` without `{count}`, and `respondent.norms_progress_template` without `{count}` or `{target}` are rejected, and the committed values are accepted.
- **Consent data policy (Requirement 7.4).** Example test over both values: `research` fills the body with `consent.data_policy_research`, `private` with `consent.data_policy_private`, and no `{data_policy}` token remains; an unknown value throws naming it.
- **Result disclaimer position (Requirement 9.22).** Example test for each `ResultView` variant (`scores`, `hidden`, `feedback_error`): the first rendered block is the `respondent.result_disclaimer` text.
- **Submit action (Requirement 8.7).** Besides Property 11, an example test with a mocked Session_Client asserts the `submit_response` RPC receives `p_user_agent: null` even when the request carries a `user-agent` header.
- **Auth actions (Requirements 6.5, 6.10).** Mocked auth client: a failed `signInWithPassword` returns `auth.error_generic`; a failed `signUp` returns `auth.sign_up_error`; neither redirects.
- **Other example/unit tests:** copy helper happy paths and ConfigError propagation; consent decline path (shows `consent.decline_closing`, no submit call); respondent unavailable and invalid-submission branches; feedback-tier text selection per tier; share-control fallback (usable token → own; not usable + catalog → catalog; neither → hidden); `dashboard.empty` text on an empty list.
- **Demo loader (Requirements 12.9, 12.10, 12.13–12.15).** Integration checks run by hand against the local stack and recorded in the task report: a run with an unknown email exits non-zero, names the email, and leaves `scales` and `share_links` row counts unchanged; a run with a valid email inserts the TEST ONLY rows and prints the share token; a second run inserts no duplicate; a run with the container stopped exits non-zero with the message naming `supabase_db_the-constructors`. These are not property tests: they exercise Docker and the database, and behavior does not vary with input beyond these cases.
- **Gallery (Requirements 13.6, 13.7).** `/dev/components` renders every atom, molecule and organism with sample props labeled "TEST ONLY" in development; in production the route returns `notFound()`. A test asserts the production branch returns not-found and that sample props carry the TEST ONLY marker.
- **copy-text tests.** The amended `copy-text.test.ts` (Requirement 16) plus the existing `committed-config.test.ts` continue to pass with every owner text and drafted chrome string in place.
- **Test timeout.** vitest `testTimeout` is 30000 ms because parallel runs starved the property tests.
- **No watch mode.** `vitest run` and `npx supabase test db` only.

PBT is deliberately **not** used for: the Tailwind theme, shadcn rendering, page layout at 360px (gallery + manual check), the Next.js proxy wiring (example/integration), Supabase auth round-trips (example tests against the local stack), owner-text literals (example), or the demo loader (integration). These have no meaningful "for all inputs" statement.

## Design decisions and rationale

- **Atoms/molecules receive resolved strings or raw templates plus numbers, never keys.** Raw templates with numbers let every metric render through `MonoNumber`. Keeping `copy()` on the server (pages and server organisms) lets atoms stay pure and client-safe, and makes the import-graph boundary enforceable. Alternative (atoms call `copy()`) would pull the server-only helper into client bundles.
- **Pure helpers for counts and submit arguments.** `buildResultTexts` and `buildSubmitArgs` keep the N versus N − 1 split and the null user agent in one testable place each.
- **`src/proxy.ts` not `middleware.ts`.** v16 renames the convention; using the new name avoids a deprecation path and matches the codemod direction. The file sits in `src/` because Next.js reads it only next to the `app` folder.
- **Feedback via Service_Role_Client, server-only, once.** The function is `service_role`-only by grant; calling it anywhere else is impossible for `anon`/`authenticated`. The single call site keeps the privileged import narrow and testable.
- **ConfigError surfacing in production.** Because Next strips Server Component error messages, the error view relies on the loader's in-code ConfigError message (which names the key) rather than a copy-text string, so the key is visible even when a copy key is the thing that is unset.
- **Demo loader through `docker exec` with a bash preflight.** Uses the container's `psql`, needs no host client or credentials, and names the container when it is unreachable (see Local demo data).

## Owner decisions recorded (formerly for confirmation)

All items earlier listed for owner confirmation are now decided:

1. **Norms_Progress_Bar count:** total N (including the own response) against `tier3_min`; the tier uses N − 1. At N = `tier3_min` the bar reads full while feedback is still tier 2.
2. **Tier-3 boundary** uses the Comparison_Count, the same count as the tier-2 check.
3. **Comparison_Count of 0** returns no percentile.
4. **No Own_Response_Row** raises naming `p_scores`; the Result_Page shows the disclaimer and the saved-answers error with no score, count, bar or share control.
5. **Percentile of 100** is possible and shown as returned.
6. **Drafted chrome strings** approved as written, except `dashboard.empty` = "No scales yet." and the new `auth.sign_up_error`; `respondent.norms_progress_template` and `respondent.share_label` are owner-written.
7. **Theme oklch shades** as in the Theme tokens section.
8. **shadcn base = Radix** (`-b radix`).
9. **Routes:** `/sign-in`, `/sign-up`, `/generate`, `/dashboard/scales/[id]`.
10. **`submit_response`** receives `p_user_agent = null`.
11. **Demo_Load_Command** works without host `psql`, through `docker exec` into `supabase_db_the-constructors`.

The only open value this spec touches is `feedback_tiers.tier2_min` (numeric, `app-config/psychometric-procedure.yaml`, owner-edited only), which stays `null`.

## Owner texts: final keys

| Owner text | Final key |
| --- | --- |
| "Before you start" (replaces "Informed consent") | `informed_consent.title` |
| Consent body with `{data_policy}` | `informed_consent.body` |
| Research data-policy text | `consent.data_policy_research` |
| Private data-policy text | `consent.data_policy_private` |
| Decline closing text | `consent.decline_closing` |
| "Screening draft, not a diagnosis." | `respondent.result_disclaimer` |
| Tier 1 feedback | `feedback.tier1` |
| Tier 2 feedback with `{count}` | `feedback.tier2` |
| Tier 3 feedback with `{count}` | `feedback.tier3` |
| Norms progress with `{count}` / `{target}` | `respondent.norms_progress_template` |
| Share invitation | `respondent.share_label` |
| "Draft" (rung 0) | `validity_ladder.draft` |
| "Published scale" | `catalog.external_label` |
| Pipeline-not-connected text | `pipeline_pending.body` |
| "only real people can move a scale past here" | `validity_ladder.human_gate` |
| "This is a screening draft, not a validated or diagnostic instrument." | `screening_draft_disclaimer` |
| "What do you want to measure?" | `measure.heading` |
| "Rung {rung} of 5 · {label}" | `badge.rung_template` |
