# Implementation Plan: UI Shell

> Note: the accent colour (indigo-600, static `--color-accent` in `@theme`) and the Geist UI font are superseded by the visual-committee spec. The current values are described in `.kiro/steering/ui-components.md`.

## Overview

The UI shell is built in TypeScript (Next.js 16 App Router, React 19, Tailwind v4, shadcn/ui on Radix, `@supabase/ssr`), plus one SQL migration with pgTAP tests and a bash/SQL demo loader. The order follows the design: foundation and theme, copy helper and copy keys, the database migration, pure respondent helpers, then the Atomic layers (atoms, molecules, organisms, templates), then pages and routes, then the boundary tests, the demo fixture and the steering check.

Rules for every task:

- Steering applies: `core-rules`, `tech`, `structure`, `testing`, `supabase-database`, `app-config`, `user-facing-copy`, `ui-components`.
- Never run `git add`, `git commit` or `git push`. Every task report lists the files to commit.
- Package installs are allowed. Record each exact installed version in the task report. Check each library API with Context7 before writing code against it.
- Never change a value in `app-config/psychometric-procedure.yaml`. `feedback_tiers.tier2_min` stays `null`.
- Never edit an existing file in `supabase/migrations/`. Never edit anything in `notes/`.
- No `??`, `||` or default-parameter fallback for any config or copy value.
- Tests run with `npm test` (`vitest run`), `npm run typecheck` and `npx supabase test db`. No watch mode. `npx supabase test db` needs the local stack running (`npx supabase start`).
- Property tests use fast-check with at least 100 runs and a fixed seed, tagged `Feature: ui-shell, Property N: <text>`.
- Scale-controlled keys (item ids, dimension names, option values, `dimension_scores`, `p_scores`, selections, percentiles): build any map from them with `Object.fromEntries` or `Map` and look up with `Object.hasOwn`, never plain assignment, `in` or bare property access (a `"__proto__"` item id broke `buildAnswers`).
- Before each checkpoint task, run `npm test` once with no other sub-agent running tests. vitest `testTimeout` is 30000 ms; parallel runs starved the property tests.

## Tasks

- [x] 1. Foundation: packages, test setup, theme tokens and shadcn/ui
  - [x] 1.1 Install UI and test packages and extend the vitest setup
    - Check with Context7 first: Tailwind v4 PostCSS setup, `@supabase/ssr` `createServerClient`, `lucide-react`, React Testing Library with React 19.
    - Install `tailwindcss`, `@tailwindcss/postcss`, `@supabase/ssr`, `lucide-react`; dev: `jsdom`, `@testing-library/react`, `@testing-library/dom`. Record exact installed versions in the task report.
    - Extend `vitest.config.mts` `include` to also match `src/**/*.test.tsx`; keep the `node` default environment, and let component tests opt in with a `// @vitest-environment jsdom` comment.
    - Confirm `npm test` and `npm run typecheck` still pass with no test changed.
    - _Requirements: 2.3, 2.4, 6.1_

  - [x] 1.2 Add the Tailwind v4 theme tokens and root layout fonts
    - Create `postcss.config.mjs` listing only `@tailwindcss/postcss`.
    - Create `src/app/globals.css` with `@import "tailwindcss";`, the `@theme` color tokens `--color-accent`, `--color-kept`, `--color-dropped`, `--color-waiting` with the owner-confirmed oklch values from the design, and the `@theme inline` font tokens `--font-sans: var(--font-geist)` and `--font-mono: var(--font-geist-mono)`.
    - Update `src/app/layout.tsx`: load `Geist` and `Geist_Mono` from `next/font/google` with variables `--font-geist` and `--font-geist-mono`, put both `.variable` classes on `<html>`, import `globals.css`. No Halloween styling.
    - _Requirements: 2.1, 2.2, 2.6, 2.7_

  - [x] 1.3 Initialize shadcn/ui on the Radix base and add the base components
    - Run `npx shadcn@latest init -b radix` with the `components.json` values from the design (`rsc: true`, `tsx: true`, `tailwind.css: "src/app/globals.css"`, `baseColor: "neutral"`, `cssVariables: true`, aliases `@/components`, `@/components/ui`, `@/lib/utils`, `iconLibrary: "lucide"`, blank `tailwind.config`).
    - Add the components the design uses: `button`, `badge`, `radio-group`, `input`, `label`, `card`, `progress`. Leave the generated files in `src/components/ui/` as the CLI writes them.
    - Confirm the theme tokens from 1.2 are still present in `globals.css` after the CLI edit; record the shadcn CLI version and the installed Radix packages.
    - _Requirements: 2.3, 2.4, 2.7_

- [x] 2. Copy helper, copy-text test allowance and new copy keys
  - [x] 2.1 Implement the placeholder filler, the copy helper and the consent policy key
    - Create `src/lib/copy/interpolate.ts` with pure `fillPlaceholders(key, text, values?)`: replaces every `{lower_snake_case}` token, ignores extra values, returns the text as-is with no placeholder and no values, throws an `Error` naming the key and the first missing placeholder.
    - Create `src/lib/copy/copy.ts` with `import "server-only"` and `copy(key: KeyPath<CopyConfig>, values?)` = `fillPlaceholders(key, get("copy", key), values)`; the loader's `ConfigError` propagates unchanged.
    - Create `src/lib/copy/consent.ts` with pure `consentPolicyKey(dataPolicy)` returning `consent.data_policy_research` or `consent.data_policy_private`, throwing an error naming any other value.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 7.4_

  - [x] 2.2 Write property test for placeholder round-trip
    - **Property 1: Copy placeholder round-trip**
    - **Validates: Requirements 1.4, 7.3**

  - [x] 2.3 Write property test for a missing placeholder
    - **Property 2: Missing placeholder is an error**
    - **Validates: Requirements 1.5**

  - [x] 2.4 Add the "not a diagnosis" allowance to the Copy_Text_Test
    - In `src/lib/config/__tests__/copy-text.test.ts` replace the plain `diagnosis` entry of `DIAGNOSTIC_TERMS` with `DIAGNOSIS_PATTERN = /(?<!\bnot a )\bdiagnosis\b/i`, mirroring `VALIDATION_PATTERN`.
    - Keep every other forbidden phrase and diagnostic term with its current rule; add no block on "diagnostic".
    - Add scanner self-checks: "diagnosis" alone is flagged; "not a diagnosis" passes; "not a validated or diagnostic instrument" passes every check.
    - This task lands before 2.5, which writes the texts containing "not a diagnosis".
    - _Requirements: 16.1, 16.2, 16.3, 16.4_

  - [x] 2.5 Add every new copy key to `copy-text.yaml` and the copy schema
    - Write the Owner_Wording_Keys exactly as given in the requirements section "Owner-written copy texts", character for character: `informed_consent.title`, `informed_consent.body`, `consent.data_policy_research`, `consent.data_policy_private`, `consent.decline_closing`, `respondent.result_disclaimer`, `feedback.tier1`, `feedback.tier2`, `feedback.tier3`, `respondent.norms_progress_template`, `respondent.share_label`, `validity_ladder.draft`, `catalog.external_label`, `pipeline_pending.body`.
    - Write the other owner-given literals from the design: `validity_ladder.human_gate`, `screening_draft_disclaimer`, `measure.heading`, `badge.rung_template` (`"Rung {rung} of 5 · {label}"`).
    - Write every approved Drafted_Chrome_Key from the design table with its approved text (including `dashboard.empty` = "No scales yet." and `auth.sign_up_error`).
    - In `src/lib/config/schemas/copy.ts` add the matching fields in the same change: `text()` for plain texts; `template(...)` for `informed_consent.body` (`{data_policy}`, replacing `openText()`), `feedback.tier2`/`feedback.tier3` (`{count}`), `respondent.norms_progress_template` (`{count}`, `{target}`), `badge.rung_template`, `catalog.response_count_template`, `respondent.progress_template`, `errors.page_config`. No field of this spec uses `openText()`.
    - Do not touch `app-config/psychometric-procedure.yaml`.
    - Task report: list every Drafted_Chrome_Key and the text written.
    - _Requirements: 1.7, 1.8, 1.9, 1.10, 1.11, 1.13, 1.14, 16.5_

  - [x] 2.6 Write unit tests for owner texts, schema placeholders and consent policy
    - Assert each Owner_Wording_Key in the committed `copy-text.yaml` equals the requirements literal, character for character.
    - Assert the schema rejects `informed_consent.body` without `{data_policy}`, `feedback.tier2`/`feedback.tier3` without `{count}`, `respondent.norms_progress_template` without `{count}` or `{target}`, and accepts the committed values.
    - Assert `consentPolicyKey` for `research` and `private`, the filled body has no `{data_policy}` token left, and an unknown value throws naming it.
    - Assert `copy()` happy path and `ConfigError` propagation for an unset key (fixture config dir).
    - _Requirements: 1.3, 1.13, 1.14, 7.4_

- [x] 3. Feedback_Migration and its pgTAP tests
  - [x] 3.1 Create the Feedback_Migration
    - Run `npx supabase migration new respondent_feedback_and_option_labels`; the timestamp must be later than `20261130060937`. Edit no existing migration.
    - Create `public.respondent_feedback(p_token text, p_scores jsonb, p_min_n integer)`: `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names, owned by `postgres`; EXECUTE revoked from `public`, `anon`, `authenticated`, granted to `service_role`.
    - Follow the design's validation order: null `p_min_n` raises naming `p_min_n`; non-object `p_scores`, unknown dimension key or non-number value raises naming the key or parameter; unknown token or unpublished scale returns no result; `active`, `expires_at`, `max_uses` are not checked for returning a result; total count from `human_responses` only; one Own_Response_Row removed by row id, else raise naming `p_scores`; percentiles `floor(100 × strictly-lower ÷ comparison_count)` only when `comparison_count >= p_min_n` and `>= 1`; Usable_Link flag; catalog token when usable, else null. Return the JSON object from the design. No `sim_*` table read.
    - `CREATE OR REPLACE FUNCTION public.validate_and_normalize_scale_insert()` copied from `20261130031306_trigger_functions.sql` with every existing check unchanged, plus one rule: each option needs a non-empty string `label`, else `check_violation` naming `label`. Keep `SECURITY INVOKER` and `search_path = ''`; leave the trigger binding alone. No backfill, no stored-row update.
    - _Requirements: 14.1–14.17, 15.1, 15.2, 15.3, 15.6_

  - [x] 3.2 Add a `label` to every option in the existing pgTAP fixtures
    - Edit fixture `response_format` values only (for example `{"value":1,"label":"TEST ONLY 1"}`) in `catalog_link`, `catalog_visibility`, `count_and_use`, `creator_write_protection`, `external_scales`, `hide_results`, `max_uses_boundary`, `resolve_share_link`, `share_links`, `sim_isolation`, `submit_bad_link`, `submit_policy_copy`, `submit_validation`, and the `generate_series`-built formats in `scoring.test.sql` (label built from the series index). Grep `supabase/tests/database/` for any other `response_format` and fix it the same way.
    - Change no assertion and no plan count. Run `npx supabase db reset` then `npx supabase test db`; the whole existing suite passes.
    - _Requirements: 15.4_

  - [x] 3.3 Write the `respondent_feedback.test.sql` pgTAP file
    - Assert: `anon` and `authenticated` are denied EXECUTE; Comparison_Count below `p_min_n` returns null percentiles; Comparison_Count = total − 1; a known percentile value on a fixture with ties and strictly-lower scores (expected value taken from a real run, not hand-typed); `sim_*` rows leave counts and percentiles unchanged; unknown token returns no result; unpublished scale returns no result; inactive, expired and used-up links of a published scale return a result with `share_token_usable = false`; null `p_min_n` raises naming `p_min_n`; Comparison_Count 0 returns null percentiles; no Own_Response_Row raises naming `p_scores`; bad `p_scores` raises naming the key.
    - Confirm `security_hardening.test.sql` still passes without edits.
    - _Requirements: 14.18, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 14.13, 14.16_

  - [x] 3.4 Write the `option_labels.test.sql` pgTAP file
    - Assert rejection (`check_violation`, message names `label`) of a missing, non-string and empty-string label, on insert and on update, and acceptance of a fully labeled format.
    - _Requirements: 15.2, 15.3, 15.5_

  - [x] 3.5 Write pgTAP property test for the percentile formula
    - File `supabase/tests/database/respondent_feedback_percentile.test.sql`; `setseed()` with a fixed documented seed, random comparison groups and scores, `diag()` counterexample on failure.
    - **Property 6: Percentile formula**
    - **Validates: Requirements 14.12, 14.14, 14.15, 9.12**

  - [x] 3.6 Write pgTAP property test for own-response exclusion
    - File `supabase/tests/database/respondent_feedback_own_row.test.sql`.
    - **Property 7: Own response excluded from comparison**
    - **Validates: Requirements 14.7, 14.10**

  - [x] 3.7 Write pgTAP property test for simulated-row isolation
    - File `supabase/tests/database/respondent_feedback_sim.test.sql`.
    - **Property 8: Simulated rows never change the counts**
    - **Validates: Requirements 14.16, 14.17, 9.16**

- [x] 4. Checkpoint: foundation, copy and database
  - Run `npm test`, `npm run typecheck` and `npx supabase test db` (local stack running). Ensure all tests pass, ask the user if questions arise.

- [x] 5. Pure respondent helpers in `src/lib/respondent/`
  - [x] 5.1 Implement tier selection and the result-text builder
    - `selectFeedbackTier(comparisonCount, tier2Min, tier3Min)` returning exactly one of 1, 2, 3 by the Glossary boundaries.
    - `buildResultTexts(feedback, tier2Min, tier3Min, templates)` returning `{ tier, tierText, normsLabel }`: tier-2/3 `{count}` = Comparison_Count; `feedback.tier1` unfilled; norms `{count}` = Total_Response_Count, `{target}` = `tier3Min`. Uses `fillPlaceholders`, takes raw template strings so it stays pure.
    - `chooseShareToken(feedback, ownToken)`: own token when usable, else catalog token, else null.
    - _Requirements: 9.6, 9.7, 9.8, 9.10, 9.11, 9.15, 9.17, 9.18, 9.19_

  - [x] 5.2 Write property test for tier selection
    - **Property 3: Exactly one feedback tier**
    - **Validates: Requirements 9.6, 9.7**

  - [x] 5.3 Write property test for result texts
    - **Property 10: Result texts use the right count**
    - **Validates: Requirements 9.8, 9.10, 9.11, 9.15**

  - [x] 5.4 Implement the answers builder and the submit-argument builder
    - `buildAnswers(items, selections, options)` returning one numeric answer per item id, throwing when an item has no selection or a value is not an option value.
    - `buildSubmitArgs(token, answers, startedAt, endedAt)` returning `p_user_agent: null` and `p_completion_time = Math.floor((endedAt - startedAt) / 1000)`, throwing when `endedAt < startedAt`.
    - _Requirements: 8.7, 8.8_

  - [x] 5.5 Write property test for the answers object
    - **Property 4: Answers object covers exactly the items with valid values**
    - **Validates: Requirements 8.8**

  - [x] 5.6 Write property test for submit arguments
    - **Property 11: Submit arguments never carry a user agent**
    - **Validates: Requirements 8.7**

  - [x] 5.7 Write unit tests for the share-token fallback
    - Usable own token → own; not usable with catalog token → catalog; neither → null.
    - _Requirements: 9.17, 9.18, 9.19_

- [x] 6. Atoms in `src/components/atoms/`
  - [x] 6.1 Implement the atoms
    - `MonoNumber`, `TierBadge`, `StatusLabel`, `DisclaimerText`, `IconLabel`, `FieldError` (server, presentational) and `SubmitButton` (`"use client"`, disabled while `pending`), with the props from the design. Text arrives only through props; no `copy()`, config loader or Supabase import. Semantic color classes (`text-kept`, `bg-dropped`, …), no hard-coded hex. Icons from `lucide-react` only.
    - _Requirements: 2.2, 2.3, 3.8, 13.1, 13.2, 13.3, 13.5_

  - [x] 6.2 Write unit tests for the atoms
    - jsdom + React Testing Library: `MonoNumber` renders the value with the mono font class; `SubmitButton` is disabled while pending.
    - _Requirements: 2.2, 8.12_

- [x] 7. Molecules in `src/components/molecules/`
  - [x] 7.1 Implement the validity ladder molecules
    - `ValidityBadge({ tier, label, template })`: `label` = resolved rung label, `template` = raw `badge.rung_template`; visible text equals the filled template, the rung number rendered once through `MonoNumber`; throws an `Error` naming the received value for anything outside integers 0–5. Helpers in `validity-tier.ts`: `assertValidityTier`, `splitBadgeTemplate`.
    - `ValidityLadderFull({ tier, rungLabels, humanGate, disclaimer })`: rungs 5 down to 1, `aria-current="step"` on the current rung, `humanGate` text between rung 4 and rung 3, the disclaimer shown; same tier validation; at tier 0 no listed rung is marked.
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10_

  - [x] 7.2 Write property test for validity tier bounds
    - **Property 5: Validity tier bounds**
    - **Validates: Requirements 3.9, 3.10**

  - [x] 7.3 Implement the remaining molecules
    - `RoleToggle` and `LikertScale` (`"use client"`, wrap `ui/radio-group`; `LikertScale` shows each option `label` and reports its numeric `value`), `TemplateText` with pure `splitTemplate(templateName, template, allowed)` in `template-segments.ts`, `ProgressBar` (raw template, `templateName`, `placeholders`; throws if `total <= 0` or `current < 0`; bar stops at 100%), `CatalogCard` (badge for `app_built`, `externalLabel` for `external`, count template with both numbers via `MonoNumber`, link to `/s/{token}` URI-encoded when a token is given), `ShareLinkRow`, `DimensionFeedback`. Props are the final shapes in the design's molecule table (raw templates plus numbers); every metric number renders through `MonoNumber`.
    - _Requirements: 3.11, 4.1, 4.2, 5.2, 5.3, 5.4, 5.5, 5.7, 8.1, 8.2, 8.3, 9.1, 9.9, 9.10, 9.11, 9.14, 9.15, 11.4, 13.2, 13.5_

  - [x] 7.4 Write unit tests for the molecules
    - `ValidityLadderFull` order and human-gate position; `CatalogCard` external variant shows no ladder; `LikertScale` submits the value, not the label.
    - _Requirements: 3.5, 3.6, 3.11, 5.4, 8.2_

- [x] 8. Session_Client and proxy
  - [x] 8.1 Implement the `@supabase/ssr` Session_Client
    - `src/lib/supabase/server.ts` `createClient()` as in the design: awaited `cookies()`, `checkPublicEnv()` (publishable key only), `setAll` wrapped in try/catch. Imports no `admin.ts`.
    - _Requirements: 6.1, 6.7, 6.8_

  - [x] 8.2 Implement the session-refresh proxy and route guard
    - `src/lib/supabase/proxy.ts` helper with a request-scoped `createServerClient`, calling `auth.getClaims()` and writing cookies on the response; redirects signed-out requests for `/dashboard/**` and `/generate` to `/sign-in?next=<path and query>`. It exports `isProtectedPath`, `signInRedirectUrl`, `SIGN_IN_PATH` and `RETURN_PATH_PARAM` (`"next"`), and copies the second `headers` argument of `setAll` (`@supabase/ssr` 0.12.7) onto its response.
    - `src/proxy.ts` (Next 16 convention; in `src/`, not the repository root, because Next.js reads it only next to the `app` folder, which is `src/app`) with the `matcher` excluding `_next/static`, `_next/image`, `favicon.ico` and static images. Check the `proxy.ts` API with Context7.
    - _Requirements: 4.3, 6.1, 6.6_

  - [x] 8.3 Write unit tests for the route guard
    - Signed-out `/dashboard`, `/dashboard/scales/x` and `/generate` redirect to `/sign-in?next=<path and query>`; `/`, `/s/x`, `/sign-in` pass through (mocked Supabase client).
    - _Requirements: 6.6_

- [x] 9. Organisms and templates
  - [x] 9.1 Implement the form and respondent organisms
    - `MeasureBox` (`"use client"`; validation message on empty text or no role, stays on `/`), `AuthForm` (`"use client"`, `useActionState`, shows the returned error, optional `presetRole`), `ConsentScreen` (`"use client"`; decline shows `declineClosing` and submits nothing; agree calls `onAgree`), `ItemRunner` (`"use client"`; one item per screen in stored order, progress template, Back restores the previous answer, Next/Submit disabled until answered and while pending, records start/end time, keeps answers after an `invalid submission:` error, shows the unavailable text for an unavailable error). Every text and action arrives through props.
    - _Requirements: 4.1, 4.2, 4.6, 4.7, 6.2, 6.3, 6.5, 6.10, 7.3, 7.6, 7.7, 8.1, 8.3, 8.4, 8.5, 8.6, 8.9, 8.10, 8.12, 13.2, 13.3_

  - [x] 9.2 Write unit tests for the form and respondent organisms
    - `ConsentScreen` decline makes no submit call; `ItemRunner` Back restores the answer, Next disabled with no selection, answers kept after `invalid submission:`; `MeasureBox` validation message.
    - _Requirements: 4.6, 7.6, 8.4, 8.6, 8.10_

  - [x] 9.3 Implement the result, catalog, dashboard and share organisms
    - Follow the design's "Scale-controlled keys" rule for every map built from scale data. `ShareLinkRow` shows `expiresAt` as a medium UTC date (`new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })`) inside `<time dateTime>` with the stored ISO string; `null` shows `share.label_not_set`; its labels come from `share.label_*`. `ShareLinkManager` passes those labels and the molecule props in the design's final shapes.
    - `ResultView` with the `ResultViewProps` union from the design (`normsProgress` carries `count`, `target` and the raw `respondent.norms_progress_template`, rendered by `ProgressBar` with placeholders `{current:"count", total:"target"}`); `DisclaimerText` is always the first block for `scores`, `hidden` and `feedback_error`; `feedback_error` shows no score, count, bar or share control. `ShareButton` (`"use client"`; copies the full `/s/{token}` URL, shows `confirmText`). `CatalogSection` (cards, empty text, error text). `DashboardList`, `ScaleDetail` (read-only; ladder in Full size, screening-draft disclaimer, business disclaimer when `creator_role = 'business'`), `ShareLinkManager` (create control only when published, else the needs-published text; no `expires_at`/`max_uses` input; error text on failure).
    - _Requirements: 5.1, 5.8, 5.9, 9.1, 9.2, 9.13, 9.17, 9.18, 9.19, 9.20, 9.21, 9.22, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 11.1, 11.3, 11.4, 11.5, 11.7_

  - [x] 9.4 Write unit tests for the result and dashboard organisms
    - `ResultView`: the first rendered block equals the disclaimer text for each of the three variants; `feedback_error` renders no number and no share control. `DashboardList` empty text. `ShareLinkManager` shows no create control for an unpublished scale.
    - _Requirements: 9.21, 9.22, 10.3, 11.3_

  - [x] 9.5 Implement the templates
    - `PageShell` and `CenteredCard` in `src/components/templates/`, no horizontal scroll at 360 CSS px.
    - _Requirements: 2.5, 13.1_

- [x] 10. Checkpoint: components
  - Run `npm test` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Pages, routes and server actions
  - [x] 11.1 Implement ConfigError surfacing for pages
    - A server helper that catches `ConfigError` and rethrows a plain `Error` built from the loader's own `ConfigError.message` (names the key; never built from copy text), and a shared client error view used by each segment's `error.tsx` (props `{ error, reset }`).
    - _Requirements: 1.12_

  - [x] 11.2 Implement the Landing_Page and the Pipeline_Pending_Page
    - `src/app/page.tsx`: reads Measure_Box and catalog copy through `copy()`, reads `feedback_tiers.tier3_min` through `get()` before the cards (ConfigError stops the page), calls `catalog_list` through the Session_Client in a try/catch that renders `catalog.error` while the Measure_Box stays usable. Generate: signed-in → `/generate`; signed-out → `/sign-up?role=<role>&next=/generate` (the return path `next=/generate` uses `RETURN_PATH_PARAM` from `src/lib/supabase/proxy.ts`; the chosen role is carried as `role`). Catalog cards use the final `CatalogCard` props from the design.
    - `src/app/generate/page.tsx` showing `pipeline_pending.body`; guarded by the proxy.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 5.1, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 1.6_

  - [x] 11.3 Implement auth server actions and pages
    - `src/app/actions/auth.ts`: `signUp` (role `scientist`/`business` required, stored in `options.data.role`; failure returns `copy("auth.sign_up_error")`), `signIn` (failure returns `copy("auth.error_generic")`), `signOut` (`redirect("/")`). Redirect after success to the `next` parameter, accepted only if it is a same-site relative path (starts with `/` but not `//`), otherwise to `/dashboard`. The proxy sends signed-out protected requests to `/sign-in?next=<path and query>`.
    - `src/app/(auth)/sign-in/page.tsx` and `src/app/(auth)/sign-up/page.tsx` using `AuthForm`; sign-up preselects the role passed from the Measure_Box. Check the `@supabase/ssr` and `supabase-js` auth APIs with Context7.
    - _Requirements: 4.3, 4.7, 6.2, 6.3, 6.4, 6.5, 6.10_

  - [x] 11.4 Write unit tests for the auth actions
    - Mocked auth client: failed `signInWithPassword` returns `auth.error_generic`; failed `signUp` returns `auth.sign_up_error`; neither redirects; `signUp` passes `role` in user metadata.
    - _Requirements: 6.2, 6.5, 6.10_

  - [x] 11.5 Implement the respondent submit action
    - `src/app/actions/submit.ts`: builds arguments with `buildSubmitArgs` (never reads the `user-agent` header), calls `submit_response` through the Session_Client as `anon`, maps `share link is not available` to an unavailable state and `invalid submission:` to `respondent.submit_error`, returns `dimension_scores` (or none for hidden results) on `ok`. Follows the "Scale-controlled keys" rule (`Object.fromEntries`/`Map`, `Object.hasOwn`) for answers and scores.
    - _Requirements: 8.7, 8.9, 8.10, 8.11_

  - [x] 11.6 Write unit tests for the submit action
    - Mocked Session_Client: the RPC receives `p_user_agent: null` even when the request carries a `user-agent` header; error-prefix mapping for both errors.
    - _Requirements: 8.7, 8.9, 8.10_

  - [x] 11.7 Implement the Respondent_Flow pages and the Result_Page
    - `src/app/s/[token]/`: await `params`; `resolve_share_link` through the Session_Client; no row → `respondent.unavailable`; consent body filled through `consentPolicyKey`; `ItemRunner` bound to the submit action.
    - Result server code: resolve `respondent.result_disclaimer` first; read `tier2_min` and `tier3_min` through `get()` (ConfigError stops the page, naming the key); call `respondent_feedback` once through `src/lib/supabase/admin.ts` (the only import of it in this spec) with the token, the returned scores (empty object when hidden) and `p_min_n = tier2_min`; on error or no result render `feedback_error`; otherwise build `ResultView` props with `buildResultTexts` (used for `tier`, and `tierText` for tier 1 only) and `chooseShareToken`, sections in `dimension_names` order. Read the raw `feedback.tier2`, `feedback.tier3`, `respondent.norms_progress_template` and `result_phrasing.allowed[0]` with `get("copy", …)`, not `copy()`. Tier 1: `DimensionFeedback { tier: 1, ownMean, tierText }`. Tiers 2/3: `DimensionFeedback { tier, percentile (the integer as returned), percentileTemplate, comparisonCount, tierTemplate }`. `normsProgress` = `{ count: total_response_count, target: tier3_min, template: raw norms template }`. Maps built from `dimension_scores`, `percentiles` and `dimension_names` follow the "Scale-controlled keys" rule. No simulated or pipeline data shown.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 8.11, 9.1–9.22, 6.9_

  - [x] 11.8 Implement the Dashboard, the Scale_Detail_Page and the share-link action
    - `src/app/dashboard/page.tsx` reading `scales` through the Session_Client (RLS-scoped) with status labels and badge; `src/app/dashboard/scales/[id]/page.tsx` read-only detail with `notFound`-style `dashboard.not_found` text when the select returns no row; no `sim_*` read.
    - `src/app/actions/share-links.ts` inserting `{ scale_id, purpose: 'share' }` only (no token, no `expires_at`, no `max_uses`) through the Session_Client, revalidating the detail page; failure returns `share.create_error`.
    - _Requirements: 10.1–10.9, 11.1–11.7, 6.7_

  - [x] 11.9 Implement the Component_Gallery
    - `src/app/dev/components/page.tsx`: in production (`process.env.NODE_ENV === "production"`) calls `notFound()`; in development renders every atom, molecule and organism with sample props marked "TEST ONLY", viewable at 360 px width.
    - _Requirements: 13.6, 13.7_

  - [x] 11.10 Write unit tests for the gallery
    - Production branch calls `notFound()`; every sample prop string carries "TEST ONLY".
    - _Requirements: 13.6, 13.7_

- [x] 12. Boundary and MonoNumber tests
  - [x] 12.1 Extend the client-boundary forbidden set
    - Add `src/lib/copy/copy.ts` to the `CLIENT_FORBIDDEN` set used with `src/agents/__tests__/import-graph.ts`; add a vitest test over the whole `src` tree (including `.tsx`) with the forbidden set `src/lib/copy/copy.ts`, every `src/agents/**` module, `src/lib/supabase/admin.ts`, `src/lib/supabase/service-role.ts`. Keep the existing agents-boundary test passing unchanged. Also assert `admin.ts` is imported only by the Result_Page server code.
    - _Requirements: 13.4, 6.9_

  - [x] 12.2 Write property test for the client boundary
    - Generated file maps with `"use client"` modules and random import chains through the pure graph functions.
    - **Property 9: Client components never reach privileged modules**
    - **Validates: Requirements 13.4**

  - [x] 12.3 Write the MonoNumber coverage test
    - `ProgressBar`, `CatalogCard`, `DimensionFeedback`, `ResultView` and dashboard views import `MonoNumber` and render every metric number inside it (jsdom render check).
    - _Requirements: 2.2, 13.5, 9.14_

- [x] 13. Local demo data
  - [x] 13.1 Write the Demo_Fixture SQL
    - `supabase/dev-fixtures/demo-data.sql`, outside `seed.sql` and `migrations/`, not listed in `supabase/config.jsonc`. Top-level `\if :{?creator_email}` guard, `set_config('app.creator_email', :'creator_email', true)`, a `DO` block reading `current_setting` and raising naming the email when no `auth.users` row matches.
    - Insert with fixed TEST ONLY ids and `on conflict (id) do nothing`: one published app-built scale (`scientist`, `research`, items, dimensions, every option labeled), `validity_tier = 3` set after `set local role service_role` then `reset role`, one `share`-purpose link; one published external scale (citation fields only, `license_status = 'unknown'`, no items, no catalog link). Every text marked "TEST ONLY"; no real DOI, citation, license claim or item text; no password or key. Final `select` printing the share token.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.12_

  - [x] 13.2 Write the Demo_Load_Command wrapper and document it
    - `supabase/dev-fixtures/load-demo-data.sh`: usage check (exit 1), `docker inspect -f '{{.State.Running}}' supabase_db_the-constructors` preflight with the design's message naming the container, then `docker exec -i supabase_db_the-constructors psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -v creator_email="$1" < supabase/dev-fixtures/demo-data.sql`, adding `Load failed against container supabase_db_the-constructors.` on a non-zero psql exit. Quote `$1`. No new npm dependency, no host `psql`.
    - Add the "Local demo data" section to `supabase/README.md` with the content listed in the design.
    - _Requirements: 12.11, 12.13, 12.14, 12.15_

  - [x] 13.3 Run the demo loader checks by hand and record them
    - First confirm `docker exec supabase_db_the-constructors psql -U postgres -d postgres -c "select 1"` connects with no password prompt; if it asks for a password, stop and ask the owner.
    - With the local stack running and the migration applied, from Git Bash: unknown email exits non-zero, names the email, and `scales`/`share_links` row counts are unchanged; a valid local Creator email inserts the TEST ONLY rows and prints the share token; a second run inserts no duplicate; with the container stopped, the command exits non-zero with the message naming `supabase_db_the-constructors`. Restart the stack afterwards.
    - Record each command, exit code and relevant output in the task report.
    - _Requirements: 12.9, 12.10, 12.13, 12.14, 12.15_

- [x] 14. Check the UI_Steering_File against the built components
  - `.kiro/steering/ui-components.md` already exists with `fileMatch` for `src/components/**` and `src/app/**`. Compare it with the built layers, file paths, `MonoNumber` rule, client/server rule, copy-on-server rule and gallery; fix only statements that no longer match the code. No file-reference syntax for planned files.
  - _Requirements: 13.8_

- [x] 15. Final checkpoint
  - Run `npm test`, `npm run typecheck` and `npx supabase test db` (local stack running). Ensure all tests pass, ask the user if questions arise. The task report lists every file to commit.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Requirement-mandated pgTAP files (3.3, 3.4) are not optional.
- Task 2.4 (copy-text allowance) runs in an earlier wave than 2.5 (owner texts with "not a diagnosis"), so the Copy_Text_Test never fails between tasks.
- Until the owner sets `feedback_tiers.tier2_min`, the Result_Page stops with the ConfigError naming that key after the submission is saved. This is expected behavior, not a bug.
- Properties 6–8 are pgTAP property tests in separate files so they can run in parallel waves; Properties 1–5, 9–11 are fast-check tests.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.4", "3.1"] },
    { "id": 2, "tasks": ["1.3", "2.2", "2.3", "2.5", "3.2"] },
    { "id": 3, "tasks": ["2.6", "3.3", "3.4", "3.5", "3.6", "3.7"] },
    { "id": 4, "tasks": ["4"] },
    { "id": 5, "tasks": ["5.1", "5.4", "6.1", "8.1"] },
    { "id": 6, "tasks": ["5.2", "5.3", "5.5", "5.6", "5.7", "6.2", "7.1", "7.3", "8.2"] },
    { "id": 7, "tasks": ["7.2", "7.4", "8.3", "9.1", "9.3", "9.5"] },
    { "id": 8, "tasks": ["9.2", "9.4"] },
    { "id": 9, "tasks": ["10"] },
    { "id": 10, "tasks": ["11.1", "11.3", "11.5", "13.1"] },
    { "id": 11, "tasks": ["11.2", "11.4", "11.6", "11.7", "11.8", "13.2"] },
    { "id": 12, "tasks": ["11.9", "12.1", "13.3"] },
    { "id": 13, "tasks": ["11.10", "12.2", "12.3", "14"] },
    { "id": 14, "tasks": ["15"] }
  ]
}
```
