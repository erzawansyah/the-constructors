# Requirements Document

> Note: the accent colour (indigo-600, static `--color-accent` in `@theme`) and the Geist UI font are superseded by the visual-committee spec. The current values are described in `.kiro/steering/ui-components.md`.

## Introduction

The UI shell is the first set of user-facing screens of The Constructors. The screens are built on what exists today: the config loader in `src/lib/config/` (`get`, `isSet`, `ConfigError`), the Supabase schema and RPCs in `supabase/migrations/`, and `app-config/copy-text.yaml`. The shell adds one database migration of its own (Requirements 14 and 15) and one change to the copy-text test (Requirement 16). No pipeline agent is involved. The creator run screen (committee, item funnel, interrupts), item editing and the publish form belong to later specs.

The shell covers these areas: a foundation (styling, a server-side copy helper, the validity ladder component, the UI component architecture), the landing page with the catalog, Creator authentication, the anonymous respondent flow at `/s/[token]` with its result page, the Creator dashboard with share links, the respondent feedback function and option-label rule in a new migration, and a local-only demo data fixture.

Visual direction (owner-specified): clean SaaS with no Halloween styling; neutral white and grey base; indigo-600 accent; green for kept or passed; muted red for dropped; amber for waiting on the user; color tokens as oklch shades; Geist for UI text and Geist Mono for every metric number; lucide icons; Tailwind and shadcn/ui on the Radix base; mobile-friendly at 360 CSS pixels. Next.js 16, Tailwind, shadcn/ui and `@supabase/ssr` are named here at requirements level only. Their APIs are verified with Context7 in the design phase.

### Existing facts this spec relies on

- **Config loader:** `get(file, keyPath)` with file ids `procedure`, `model`, `copy`. A `null`, absent or `""` value throws `ConfigError` with reason `unset` naming the key. There is no default-value parameter.
- **`copy-text.yaml` keys that exist today:** `informed_consent.{title, body, agree_button, decline_button, placeholders}` (`title` is "Informed consent" and `body` is `null` today; both get owner-written text in this spec, see "Owner-written copy texts"); `validity_ladder.{content_screening, structural_screening, technical_rehearsal, human_data, norms}` (labels for rungs 1 to 5; no rung 0 key); `labels.*`; `statements.*`; `result_phrasing.allowed` (one template with `{dimension}` and `{percentile}`); `business_disclaimer`; `errors.{config_null, config_invalid}`.
- **`copy-text.yaml` is validated by a strict schema** (`src/lib/config/schemas/copy.ts`, `z.strictObject`). Every new copy key in this spec needs a matching schema change in that file and passes the forbidden-phrase and diagnostic-term checks in `src/lib/config/__tests__/copy-text.test.ts`. The literal strings "What do you want to measure?", "only real people can move a scale past here", the badge template "Rung N of 5 · <label>" and the screening-draft disclaimer do not exist in the file today and need new keys.
- **Copy-text checks today:** `DIAGNOSTIC_TERMS` in `copy-text.test.ts` blocks `diagnosis`, `diagnosed` and `you have` (among others) with a case-insensitive word-boundary match; `diagnostic`, `norm` and `health` are not in the list. `VALIDATION_PATTERN` allows `validation` only as `not validation`; the word `validated` does not match it.
- **Feedback tier keys** in `app-config/psychometric-procedure.yaml`: `feedback_tiers.tier2_min` (`null`) and `feedback_tiers.tier3_min` (1000, "norms tier at 1000 respondents"). No per-tier feedback text key exists. The file is owner-edited only (`config-guard` hook).
- **RPCs:** `catalog_list(search_term)` returns `id, name, construct_name, source_type, citation, doi, license_status, verification_note, dimensions, validity_tier, response_count, search_rank, catalog_link_token` for published scales with `data_policy = 'research'`. `resolve_share_link(p_token)` returns `scale_id, name, construct_name, items, dimension_names, response_format, data_policy, hide_results, validity_tier`, or no row for every failure. `submit_response(p_token, p_answers, p_completion_time, p_user_agent)` returns `{"status":"ok","dimension_scores":{...}}`, or `{"status":"ok"}` when the scale hides results; a bad link raises `share link is not available` and a bad payload raises an error starting with `invalid submission:`. `dimension_scores` holds the mean answer per dimension, with reverse-keyed items recoded as `min_option + max_option − answer`. `response_summary(p_scale_id, p_min_n)` is executable by `service_role` only and returns `null` for private scales.
- **Columns:** `scales.status` (`draft`, `published`, `archived`), `scales.source_type` (`app_built`, `external`), `scales.validity_tier` (0 to 5, null for external), `scales.response_count`, `scales.response_format` (`min_option`, `max_option`, `options` array whose entries carry a numeric `value`; Requirement 15 adds a required `label`), `scales.hide_results`, `scales.data_policy` (`research`, `private`). `share_links.token` is generated by the database (`gen_random_uuid()::text`) and is not in the Creator insert grant; a Creator inserts `scale_id, purpose, active, expires_at, max_uses`.
- **Scale validation trigger:** `public.validate_and_normalize_scale_insert()` in `supabase/migrations/20261130031306_trigger_functions.sql`, bound by trigger `scales_00_validate_and_normalize` `before insert or update on public.scales`, validates `response_format` (numeric `min_option`, `max_option`, an options array of objects with numeric `value`, at least two options).
- **Existing pgTAP fixtures:** the files in `supabase/tests/database/` insert scales whose options carry `value` only (for example `{"value":1}`), with no `label`. `supabase/seed.sql` contains no `response_format`.
- **Profile creation:** the `handle_new_user` trigger on `auth.users` reads `raw_user_meta_data ->> 'role'` and stores it on `user_profiles.role` when the value is `scientist` or `business`, otherwise null.
- **Owner's local machine (verified):** Windows; no `psql` client is installed; Docker is available and the local Supabase database container is named `supabase_db_the-constructors`; `tsx` is installed.
- **Existing clients:** `src/lib/supabase/client.ts` (browser, publishable key, `@supabase/supabase-js`), `src/lib/supabase/admin.ts` (service role, `server-only`), `src/lib/supabase/env.ts`. `@supabase/ssr`, Tailwind, shadcn/ui, lucide and the Geist fonts are not installed yet.

## Glossary

- **Web_App**: The Next.js App Router application in `src/app/`, with its components in `src/components/`.
- **Copy_Helper**: The server-side function `copy(key, values?)` that reads a text from `app-config/copy-text.yaml` through the config loader and fills its placeholders.
- **Copy_Key**: A dotted key path in `app-config/copy-text.yaml`.
- **New_Copy_Key**: A Copy_Key this spec needs that does not exist in `app-config/copy-text.yaml` today.
- **Owner_Wording_Key**: A Copy_Key that carries an honesty-bearing text (consent, data policy, tier feedback, ladder labels, disclaimers, external-scale label, pipeline-pending, norms progress, share invitation). The owner writes its text. Every Owner_Wording_Key of this spec is owner-written, with its exact text in "Owner-written copy texts". An Owner_Wording_Key the owner has not written is stored as `null`.
- **Drafted_Chrome_Key**: A New_Copy_Key for neutral UI chrome (buttons, form labels, empty states, technical errors, item progress templates, status labels) whose text Kiro drafts. The owner approved every drafted chrome text in the design table as written (see "Owner decisions recorded").
- **ConfigError**: The error class exported by `src/lib/config/`; reason `unset` names the undecided key.
- **Validity_Ladder**: The UI component that shows a scale's validity tier, in a Badge size and a Full size.
- **Validity_Tier**: The integer 0 to 5 in `scales.validity_tier`: (0) draft, (1) LLM content screening, (2) structural semantic screening, (3) technical rehearsal (smoke test), (4) human data, (5) norms.
- **Screening_Draft_Disclaimer**: The creator-facing text of the New_Copy_Key `screening_draft_disclaimer`, with the owner-given wording "This is a screening draft, not a validated or diagnostic instrument."
- **Landing_Page**: The page at `/`.
- **Measure_Box**: The input on the Landing_Page where a visitor types what they want to measure, with a Scientist or Business role choice and a Generate button.
- **Pipeline_Pending_Page**: The page at `/generate` that a signed-in Creator reaches from Generate, stating that the pipeline is not connected yet.
- **Catalog_Section**: The list of Catalog_Cards on the Landing_Page, filled from `catalog_list`.
- **Catalog_Card**: One scale returned by `catalog_list`, shown as a card.
- **Norms_Target**: The value of `feedback_tiers.tier3_min` in `app-config/psychometric-procedure.yaml`, confirmed by the owner as the configured norm sample size for rung 5.
- **Creator**: A signed-in user with role `scientist` or `business` (or a null profile role).
- **Auth_Module**: Sign-up, sign-in, sign-out and session handling based on Supabase Auth with email and password. The sign-in page is at `/sign-in` and the sign-up page at `/sign-up`.
- **Session_Client**: The cookie-based server Supabase client (`@supabase/ssr`) that runs as `anon` or as `authenticated` with the Creator's session.
- **Service_Role_Client**: The client from `src/lib/supabase/admin.ts`.
- **Respondent**: An anonymous person who fills in a scale through a share link. A Respondent has no account.
- **Respondent_Flow**: The pages under `/s/[token]`: consent, items, submit and result.
- **Share_Token**: The `token` of a `share_links` row, of purpose `catalog` or `share`.
- **Unavailable_Message**: The single neutral message shown for any share link that cannot be used.
- **Total_Response_Count**: N, the number of `human_responses` rows of the scale at the time of the Feedback_Function call, including the Respondent's own just-submitted response.
- **Own_Response_Row**: The one `human_responses` row that the Feedback_Function removes from the comparison: one row of the scale whose `dimension_scores` value equals the submitted score for every dimension key in `p_scores` (any one row of the scale when `p_scores` is the empty object).
- **Comparison_Group**: Every `human_responses` row of the scale except the Own_Response_Row.
- **Comparison_Count**: N − 1, the number of rows in the Comparison_Group.
- **Percentile_Rank**: For one dimension, floor(100 × the number of Comparison_Group rows whose score on that dimension is strictly lower than the submitted score ÷ Comparison_Count). A tied score counts as not lower.
- **Feedback_Tier**: Tier 1 when the Comparison_Count is below `feedback_tiers.tier2_min`; tier 2 when the Comparison_Count is at least `feedback_tiers.tier2_min` and below `feedback_tiers.tier3_min`; tier 3 when the Comparison_Count is at least `feedback_tiers.tier3_min`.
- **Result_Page**: The page shown after a successful submission.
- **Norms_Progress_Bar**: The progress bar on the Result_Page that shows the Total_Response_Count against the Norms_Target.
- **Usable_Link**: A Share_Token that passes every condition under which `resolve_share_link` returns a row (known token, link active, not expired, use limit not reached, scale published).
- **Share_Scale_Control**: The control on the Result_Page that copies a full `/s/{token}` URL to the clipboard: the current Share_Token when that token is a Usable_Link, otherwise the scale's catalog link token.
- **Feedback_Function**: The database function `public.respondent_feedback(p_token text, p_scores jsonb, p_min_n integer)` added by the Feedback_Migration.
- **Feedback_Migration**: The one new file in `supabase/migrations/` added by this spec, holding the Feedback_Function and the option-label rule.
- **Scale_Validation_Function**: The function `public.validate_and_normalize_scale_insert()` that the trigger `scales_00_validate_and_normalize` runs on insert and update of `public.scales`.
- **Copy_Text_Test**: The test file `src/lib/config/__tests__/copy-text.test.ts`.
- **Dashboard**: The pages under `/dashboard` for the signed-in Creator.
- **Scale_Detail_Page**: The read-only page at `/dashboard/scales/[id]` for one of the Creator's own scales.
- **Share_Link_Manager**: The part of the Scale_Detail_Page that lists and creates `share`-purpose links.
- **Demo_Fixture**: A development-only SQL file, outside `supabase/seed.sql` and `supabase/migrations/`, that inserts TEST ONLY demo rows into the local Supabase stack.
- **Demo_Load_Command**: The documented local command that loads the Demo_Fixture into the local database. The design chooses between running SQL through `docker exec` in the container `supabase_db_the-constructors` and a `tsx` loader script.
- **Theme**: The shared styling tokens of the Web_App (colors, fonts, icon set).
- **Component_Layer**: One of the Atomic Design layers of the Web_App: tokens, atoms, molecules, organisms, templates, pages.
- **Client_Component**: A component file that starts with the `"use client"` directive.
- **MonoNumber**: The atom that renders one metric number in Geist Mono.
- **Component_Gallery**: The development-only page at `/dev/components` that renders the atoms, molecules and organisms with TEST ONLY sample props.
- **UI_Steering_File**: The steering file `.kiro/steering/ui-components.md`.

## Requirements

### Requirement 1: Copy helper

**User Story:** As the owner, I want every visible string to come from `copy-text.yaml`, so that one reviewed file carries all honesty claims and no screen invents wording.

#### Acceptance Criteria

1. THE Copy_Helper SHALL read texts from `app-config/copy-text.yaml` only through the config loader (`get("copy", ...)`).
2. THE Copy_Helper SHALL run only in server code.
3. WHEN a requested Copy_Key holds a null, absent or empty value, THE Copy_Helper SHALL throw the ConfigError with reason `unset` that names the Copy_Key, without returning a fallback string.
4. WHEN a text contains placeholders and values are supplied for all of them, THE Copy_Helper SHALL return the text with each placeholder replaced by its value.
5. IF a text contains a placeholder for which no value is supplied, THEN THE Copy_Helper SHALL throw an error that names the Copy_Key and the missing placeholder.
6. THE Web_App SHALL take every user-visible string (labels, headings, buttons, disclaimers, messages, empty states, errors) from a Copy_Key through the Copy_Helper, except data read from the database (scale names, construct names, item texts, response option labels, citations) and the TEST ONLY sample props of the Component_Gallery.
7. THE Web_App SHALL hold the owner-given strings "What do you want to measure?", "only real people can move a scale past here", the badge template "Rung N of 5 · <label>" and the Screening_Draft_Disclaimer as New_Copy_Keys in `app-config/copy-text.yaml`, with the badge template expressed through placeholders for the rung number and the label.
8. WHEN a New_Copy_Key is added to `app-config/copy-text.yaml`, THE Web_App SHALL add the matching field to the copy schema in `src/lib/config/schemas/copy.ts` in the same change.
9. THE Web_App SHALL store every Owner_Wording_Key that the owner has not written as `null` in `app-config/copy-text.yaml`.
10. WHERE a Drafted_Chrome_Key is added, THE Web_App SHALL list the key and its drafted text in the task report for owner approval.
11. THE Web_App SHALL keep every text in `app-config/copy-text.yaml` free of the forbidden phrases and diagnostic terms checked by the Copy_Text_Test.
12. IF rendering a page raises a ConfigError, THEN THE Web_App SHALL stop rendering that page and show an error view that names the Copy_Key or config key reported by the ConfigError.
13. WHEN the Owner_Wording_Keys are added to `app-config/copy-text.yaml`, THE Web_App SHALL write each key with exactly the text given for that key in "Owner-written copy texts", character for character.
14. THE copy schema in `src/lib/config/schemas/copy.ts` SHALL require the placeholders that each owner-written text carries: `{data_policy}` in `informed_consent.body`, `{count}` in `feedback.tier2` and `feedback.tier3`, and `{count}` and `{target}` in `respondent.norms_progress_template`.

### Requirement 2: Theme and layout

**User Story:** As a visitor, I want a clean, consistent interface that works on a phone, so that the screens are easy to read and use anywhere.

#### Acceptance Criteria

1. THE Theme SHALL use a neutral white and grey base, an indigo-600 accent, green for kept or passed states, muted red for dropped states and amber for states that wait on the user.
2. THE Theme SHALL render UI text in Geist and every metric number (rung numbers, response counts, Norms_Target, progress counts, scores, percentages) in Geist Mono.
3. THE Web_App SHALL use lucide icons for every icon.
4. THE Web_App SHALL build its components with Tailwind and shadcn/ui on the Radix base.
5. THE Web_App SHALL render every page in this spec without horizontal scrolling at a viewport width of 360 CSS pixels.
6. THE Theme SHALL contain no Halloween styling (no seasonal colors, fonts, imagery or icons).
7. THE Theme SHALL define its color tokens as oklch values.

### Requirement 3: Validity ladder component

**User Story:** As a Creator or visitor, I want to see how far a scale's evidence goes, so that I do not mistake a screening draft for a validated instrument.

#### Acceptance Criteria

1. THE Validity_Ladder SHALL offer a Badge size and a Full size.
2. WHEN the Badge size is rendered for a Validity_Tier N, THE Validity_Ladder SHALL show the badge template New_Copy_Key filled with N and the label of rung N.
3. THE Validity_Ladder SHALL take the labels of rungs 1 to 5 from `validity_ladder.content_screening`, `validity_ladder.structural_screening`, `validity_ladder.technical_rehearsal`, `validity_ladder.human_data` and `validity_ladder.norms` respectively.
4. THE Validity_Ladder SHALL take the label of rung 0 from the Owner_Wording_Key `validity_ladder.draft`.
5. WHEN the Full size is rendered, THE Validity_Ladder SHALL list rungs 5 down to 1 in that order and mark the rung equal to the scale's Validity_Tier.
6. WHEN the Full size is rendered, THE Validity_Ladder SHALL show the New_Copy_Key text "only real people can move a scale past here" between rung 4 and rung 3.
7. WHEN the Full size is rendered, THE Validity_Ladder SHALL show the Screening_Draft_Disclaimer.
8. THE Validity_Ladder SHALL render the rung number through the MonoNumber atom.
9. FOR ALL Validity_Tier values from 0 to 5, THE Validity_Ladder SHALL render a Badge whose label equals the text of the Copy_Key mapped to that rung.
10. IF the Validity_Ladder receives a value outside the integers 0 to 5, THEN THE Validity_Ladder SHALL throw an error that names the received value.
11. WHEN a scale has `source_type = 'external'`, THE Web_App SHALL show the external-scale label (Requirement 5.4) in place of the Validity_Ladder.

### Requirement 4: Landing page and Measure_Box

**User Story:** As a visitor, I want to say what I want to measure and choose my role, so that I can start building a scale once the pipeline exists.

#### Acceptance Criteria

1. THE Landing_Page SHALL show the Measure_Box with the New_Copy_Key heading "What do you want to measure?", a text input, a Scientist or Business role choice and a Generate button.
2. THE Measure_Box SHALL take the role option labels and the Generate button label from Drafted_Chrome_Keys.
3. WHEN a signed-out visitor activates Generate, THE Web_App SHALL send the visitor to the sign-up page (`/sign-up?role=<role>&next=/generate`) and, after a successful sign-up or sign-in, to the Pipeline_Pending_Page.
4. WHEN a signed-in Creator activates Generate, THE Web_App SHALL send the Creator to the Pipeline_Pending_Page.
5. THE Pipeline_Pending_Page SHALL state that the pipeline is not connected yet, using the Owner_Wording_Key `pipeline_pending.body`.
6. IF Generate is activated with an empty text input or no role chosen, THEN THE Measure_Box SHALL show a validation message from a Drafted_Chrome_Key and stay on the Landing_Page.
7. WHEN a signed-out visitor reaches sign-up from Generate, THE Auth_Module SHALL preselect the role chosen in the Measure_Box.

### Requirement 5: Catalog section

**User Story:** As a visitor, I want to browse the published scales, so that I can see what exists and how much real evidence each has.

#### Acceptance Criteria

1. THE Catalog_Section SHALL list the scales returned by the `catalog_list` RPC, called through the Session_Client.
2. THE Catalog_Card SHALL show the scale `name`.
3. WHEN a Catalog_Card shows a scale with `source_type = 'app_built'`, THE Catalog_Card SHALL show the Validity_Ladder in Badge size for the scale's `validity_tier`.
4. WHEN a Catalog_Card shows a scale with `source_type = 'external'`, THE Catalog_Card SHALL show the external-scale label from the Owner_Wording_Key `catalog.external_label`, and no Validity_Ladder.
5. THE Catalog_Card SHALL show the scale's `response_count` against the Norms_Target, using a Drafted_Chrome_Key template with placeholders for both numbers, each rendered through the MonoNumber atom.
6. THE Catalog_Card SHALL count only real human responses, as given by `catalog_list.response_count`.
7. WHEN `catalog_list` returns a `catalog_link_token` for a scale, THE Catalog_Card SHALL link to `/s/{catalog_link_token}`.
8. WHEN `catalog_list` returns no rows, THE Catalog_Section SHALL show an empty-state text from a Drafted_Chrome_Key.
9. IF the `catalog_list` call fails, THEN THE Catalog_Section SHALL show an error text from a Drafted_Chrome_Key and the rest of the Landing_Page SHALL stay usable.
10. IF `feedback_tiers.tier3_min` is unset, THEN THE Catalog_Section SHALL stop with the ConfigError naming `feedback_tiers.tier3_min`.

### Requirement 6: Creator authentication

**User Story:** As a Scientist or Business user, I want to create an account, sign in and sign out, so that my scales and share links belong to me.

#### Acceptance Criteria

1. THE Auth_Module SHALL use Supabase Auth with the Session_Client, which keeps the Creator session in cookies and runs requests as `authenticated` for a signed-in Creator and as `anon` otherwise.
2. WHEN a visitor signs up, THE Auth_Module SHALL require a role choice of `scientist` or `business` and store the choice in the user metadata key `role`, so that the `handle_new_user` trigger writes it to `user_profiles.role`.
3. THE Auth_Module SHALL sign up and sign in Creators with email and password.
4. WHEN a Creator signs out, THE Auth_Module SHALL end the session and send the visitor to the Landing_Page.
5. IF sign-in fails, THEN THE Auth_Module SHALL show the sign-in error text from the Drafted_Chrome_Key `auth.error_generic` and keep the visitor on the sign-in page.
6. WHEN a signed-out visitor requests a page under `/dashboard` or the Pipeline_Pending_Page, THE Web_App SHALL send the visitor to the sign-in page.
7. THE Web_App SHALL read and write Creator data only through the Session_Client and SHALL use the Service_Role_Client for no Creator read or write.
8. THE Web_App SHALL use only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the Session_Client.
9. THE Web_App SHALL import the Service_Role_Client only from server code, and only to call the Feedback_Function (Requirement 9.3).
10. IF sign-up fails, THEN THE Auth_Module SHALL show the text of the Drafted_Chrome_Key `auth.sign_up_error`, "Account creation failed. Check your email and password and try again.", and keep the visitor on the sign-up page.

### Requirement 7: Respondent flow: link resolution and consent

**User Story:** As a Respondent, I want to know what happens with my answers before I start, so that I can decide whether to take part.

#### Acceptance Criteria

1. WHEN a Respondent opens `/s/[token]`, THE Respondent_Flow SHALL call `resolve_share_link` with the token through the Session_Client running as `anon`.
2. IF `resolve_share_link` returns no row, THEN THE Respondent_Flow SHALL show the Unavailable_Message (a Drafted_Chrome_Key), the same text for an unknown, inactive, expired or used-up link and for an unpublished scale.
3. WHEN `resolve_share_link` returns a row, THE Respondent_Flow SHALL show a consent screen with `informed_consent.title`, `informed_consent.body` filled with the scale's data-policy description through the `{data_policy}` placeholder, `informed_consent.agree_button` and `informed_consent.decline_button`.
4. THE Respondent_Flow SHALL fill the `{data_policy}` placeholder of `informed_consent.body` with `consent.data_policy_research` when the scale's `data_policy` is `research`, and with `consent.data_policy_private` when the scale's `data_policy` is `private`.
5. IF `informed_consent.body` or the data-policy description key of the scale's policy is unset, THEN THE Respondent_Flow SHALL stop with the ConfigError naming that key.
6. WHEN the Respondent activates the decline button, THE Respondent_Flow SHALL show the closing text of the Owner_Wording_Key `consent.decline_closing` and submit nothing.
7. WHEN the Respondent activates the agree button, THE Respondent_Flow SHALL show the first item.
8. THE Respondent_Flow SHALL show the Respondent no simulated data, no pipeline data and no Validity_Tier wording that claims more than the scale's rung.

### Requirement 8: Respondent flow: items and submission

**User Story:** As a Respondent, I want to answer one item at a time and go back if I change my mind, so that filling in the scale is easy on any device.

#### Acceptance Criteria

1. THE Respondent_Flow SHALL show one item per screen, with the item `text` and one choice per entry of the scale's `response_format.options`.
2. THE Respondent_Flow SHALL show each response option with its `label` as the display text and submit its numeric `value` as the answer.
3. THE Respondent_Flow SHALL show progress as the current item number and the total item count, using a Drafted_Chrome_Key template with both numbers rendered through the MonoNumber atom.
4. WHEN the Respondent activates the back button on item K greater than 1, THE Respondent_Flow SHALL show item K − 1 with its previous answer selected.
5. THE Respondent_Flow SHALL present items in the order in which they are stored in the scale's `items` array.
6. WHILE the current item has no selected answer, THE Respondent_Flow SHALL keep the next button and the submit button disabled.
7. WHEN the Respondent answers the last item and activates submit, THE Respondent_Flow SHALL call `submit_response` with the token, an answers object holding one numeric answer per item id, the completion time in whole seconds, and `null` for `p_user_agent`, so that the browser user agent is not stored and the consent text, which does not mention a user agent, stays accurate.
8. FOR ALL answer sequences that select an option for every item, THE Respondent_Flow SHALL build an answers object whose keys equal the set of item ids and whose values each equal one of the `response_format.options` values.
9. IF `submit_response` raises `share link is not available`, THEN THE Respondent_Flow SHALL show the Unavailable_Message.
10. IF `submit_response` raises an error that starts with `invalid submission:`, THEN THE Respondent_Flow SHALL show an error text from a Drafted_Chrome_Key and keep the Respondent's answers.
11. WHEN `submit_response` returns `status` `ok`, THE Respondent_Flow SHALL show the Result_Page.
12. WHILE a submission is in progress, THE Respondent_Flow SHALL disable the submit button.

### Requirement 9: Respondent result page

**User Story:** As a Respondent, I want feedback on my answers that compares me with other people without labeling me, and I want to see how close the scale is to norms and share it, so that I gain self-insight without a diagnosis and can help the scale reach real evidence.

#### Acceptance Criteria

1. WHEN `submit_response` returns `dimension_scores`, THE Result_Page SHALL show one section per dimension, in the order of `dimension_names` from `resolve_share_link`.
2. WHEN `submit_response` returns no `dimension_scores` (the scale has `hide_results = true`), THE Result_Page SHALL show a thank-you text from a Drafted_Chrome_Key and no score.
3. WHEN `submit_response` returns `status` `ok`, THE Web_App SHALL call the Feedback_Function once, from server code through the Service_Role_Client, with the Share_Token, the returned `dimension_scores` (an empty object when the scale hides results) and `p_min_n` equal to `feedback_tiers.tier2_min` read through the config loader.
4. IF `feedback_tiers.tier2_min` is unset, THEN THE Result_Page SHALL stop with the ConfigError naming `feedback_tiers.tier2_min`.
5. IF `feedback_tiers.tier3_min` is unset, THEN THE Result_Page SHALL stop with the ConfigError naming `feedback_tiers.tier3_min`.
6. THE Result_Page SHALL determine the Feedback_Tier from the Comparison_Count returned by the Feedback_Function.
7. FOR ALL Comparison_Count values and decided values of `feedback_tiers.tier2_min` and `feedback_tiers.tier3_min`, THE Result_Page SHALL select exactly one Feedback_Tier, following the Glossary definition.
8. THE Result_Page SHALL choose each dimension's feedback text by the Feedback_Tier: `feedback.tier1` for tier 1, `feedback.tier2` for tier 2 and `feedback.tier3` for tier 3.
9. WHILE the Feedback_Tier is 1, THE Result_Page SHALL show the Respondent's own mean score per dimension from `dimension_scores` as self-reflection, with no comparison with other respondents.
10. WHILE the Feedback_Tier is 2, THE Result_Page SHALL show the Percentile_Rank per dimension returned by the Feedback_Function through the `result_phrasing.allowed` template "Your score on {dimension} is higher than {percentile}% of respondents so far", together with the `feedback.tier2` text, which states that the comparison is provisional and is not a norm, with its `{count}` placeholder filled with the Comparison_Count.
11. WHILE the Feedback_Tier is 3, THE Result_Page SHALL show the Percentile_Rank per dimension returned by the Feedback_Function through the `result_phrasing.allowed` template "Your score on {dimension} is higher than {percentile}% of respondents so far", together with the `feedback.tier3` text, with its `{count}` placeholder filled with the Comparison_Count.
12. THE Result_Page SHALL fill the `{percentile}` placeholder with the integer Percentile_Rank returned by the Feedback_Function, without further rounding or rescaling.
13. THE Result_Page SHALL express a score only relative to other respondents or as self-reflection text, with no condition name, risk level or statement that the Respondent has a trait.
14. THE Result_Page SHALL render every score, percentile, response count and Norms_Target through the MonoNumber atom.
15. THE Result_Page SHALL show the Norms_Progress_Bar with the Total_Response_Count returned by the Feedback_Function against the Norms_Target, labeled by the Owner_Wording_Key `respondent.norms_progress_template` with `{count}` filled with the Total_Response_Count and `{target}` filled with the Norms_Target.
16. THE Norms_Progress_Bar SHALL count only rows of `human_responses`, so that simulated data adds nothing to the count.
17. WHEN the Feedback_Function reports the Share_Token as a Usable_Link, THE Result_Page SHALL show the Share_Scale_Control for the Share_Token, labeled by the Owner_Wording_Key `respondent.share_label`.
18. WHEN the Feedback_Function reports the Share_Token as not a Usable_Link and returns a catalog link token, THE Result_Page SHALL show the Share_Scale_Control for the catalog link token, labeled by the Owner_Wording_Key `respondent.share_label`.
19. WHEN the Feedback_Function reports the Share_Token as not a Usable_Link and returns no catalog link token, THE Result_Page SHALL hide the Share_Scale_Control.
20. WHEN the Respondent activates the Share_Scale_Control, THE Share_Scale_Control SHALL copy the full `/s/{token}` URL of the token chosen by criteria 17 and 18 to the clipboard and show a confirmation text from a Drafted_Chrome_Key.
21. IF the Feedback_Function returns no result or raises an error after a successful submission, THEN THE Result_Page SHALL show an error text from a Drafted_Chrome_Key that states the answers were saved, and no score, count, progress bar or share control.
22. WHEN the Result_Page is shown, THE Result_Page SHALL show the text of the Owner_Wording_Key `respondent.result_disclaimer` at the top of the page, above every other Result_Page content, including the thank-you text of criterion 2 and the error text of criterion 21.

### Requirement 10: Creator dashboard

**User Story:** As a Creator, I want to see my own scales with their status and rung, so that I know where each scale stands.

#### Acceptance Criteria

1. WHEN a signed-in Creator opens `/dashboard`, THE Dashboard SHALL list the scales returned by a `scales` select through the Session_Client, which RLS limits to rows with `creator_id` equal to the Creator's id.
2. THE Dashboard SHALL show for each scale its `name`, its `status` with a label from a Drafted_Chrome_Key per status, and the Validity_Ladder in Badge size.
3. WHEN the Creator has no scales, THE Dashboard SHALL show the empty-state text of the Drafted_Chrome_Key `dashboard.empty`, "No scales yet.".
4. WHEN the Creator opens one scale, THE Scale_Detail_Page SHALL show its name, construct name, dimensions, items, response format, status, data policy, `hide_results`, `response_count` and the Validity_Ladder in Full size.
5. THE Scale_Detail_Page SHALL offer no control that changes the scale.
6. THE Scale_Detail_Page SHALL show the Screening_Draft_Disclaimer.
7. WHERE the scale's `creator_role` is `business`, THE Scale_Detail_Page SHALL show `business_disclaimer`.
8. IF a Creator requests a Scale_Detail_Page for a scale id that the Session_Client select does not return, THEN THE Dashboard SHALL show a not-found text from a Drafted_Chrome_Key.
9. THE Dashboard SHALL read no `sim_*` table.

### Requirement 11: Share links

**User Story:** As a Creator, I want to create and list share links for a published scale, so that I can send the scale to respondents.

#### Acceptance Criteria

1. WHILE a scale has `status = 'published'`, THE Share_Link_Manager SHALL offer a control that inserts a `share_links` row with `purpose = 'share'` for that scale through the Session_Client.
2. THE Share_Link_Manager SHALL send no `token` on insert, so that the database generates the token.
3. WHILE a scale has `status` other than `published`, THE Share_Link_Manager SHALL show a text from a Drafted_Chrome_Key that share links need a published scale, and no create control.
4. THE Share_Link_Manager SHALL list the scale's `share`-purpose links with the full `/s/{token}` URL, `active`, `use_count`, `expires_at` and `max_uses`.
5. THE Share_Link_Manager SHALL create links with only `scale_id` and `purpose` set, and SHALL offer no `expires_at` or `max_uses` input.
6. WHEN a share link insert succeeds, THE Share_Link_Manager SHALL show the new link in the list.
7. IF a share link insert fails, THEN THE Share_Link_Manager SHALL show an error text from a Drafted_Chrome_Key.

### Requirement 12: Local demo data

**User Story:** As the owner, I want TEST ONLY demo data in my local stack, so that I can click through the catalog, the respondent flow and the dashboard before any real scale exists.

#### Acceptance Criteria

1. THE Demo_Fixture SHALL live outside `supabase/seed.sql` and outside `supabase/migrations/`, and SHALL not be listed as a seed file in `supabase/config.jsonc`.
2. THE Demo_Fixture SHALL insert one published app-built scale with `creator_role = 'scientist'`, `data_policy = 'research'`, items, dimensions and a `response_format` whose every option carries a `label`, owned by an existing local Creator account.
3. THE Demo_Fixture SHALL set the app-built scale's `validity_tier` to 3, running that write as `service_role`.
4. THE Demo_Fixture SHALL insert one `share`-purpose link for the app-built scale.
5. THE Demo_Fixture SHALL insert one published external scale with citation fields only: `license_status = 'unknown'`, no items and no catalog link.
6. THE Demo_Fixture SHALL mark every inserted name, construct name, item text, option label, dimension text and citation field with the text "TEST ONLY".
7. THE Demo_Fixture SHALL contain no real DOI, real citation, real license claim or real item text.
8. THE Demo_Fixture SHALL identify the owning local Creator by an email passed as a parameter, and SHALL contain no password or key.
9. IF no local Creator account matches the passed email, THEN THE Demo_Fixture SHALL abort with a message that names the email and inserts nothing.
10. WHEN the Demo_Fixture runs a second time against the same database, THE Demo_Fixture SHALL insert no duplicate TEST ONLY rows.
11. THE Web_App SHALL document in `supabase/README.md` the Demo_Load_Command, the email parameter it needs and how to read the generated share token.
12. THE Demo_Fixture SHALL be loaded only by the Demo_Load_Command and SHALL take part in no migration and no `supabase db push`.
13. THE Demo_Load_Command SHALL run on the owner's Windows machine with Docker and `tsx` available and no `psql` client installed on the host.
14. THE Demo_Load_Command SHALL pass the owner-supplied email to the Demo_Fixture as the parameter of criterion 8, so that criterion 9 aborts the load when no local Creator account matches the email.
15. IF the Demo_Load_Command cannot reach the local database, THEN THE Demo_Load_Command SHALL stop with a message that names the database target it tried (the container `supabase_db_the-constructors` or the connection host and port) and insert nothing.

### Requirement 13: UI component architecture

**User Story:** As the owner, I want the screens built from small, layered, presentational components with a clear client/server boundary, so that honesty-bearing text and privileged code stay on the server and components are easy to review.

#### Acceptance Criteria

1. THE Web_App SHALL place every component in exactly one Component_Layer (tokens, atoms, molecules, organisms, templates, pages).
2. THE Web_App SHALL build atoms and molecules as presentational components that receive every displayed text through props and call neither the Copy_Helper nor any data client.
3. THE Web_App SHALL mark a component as a Client_Component only when the component uses state, event handlers or browser APIs.
4. THE Web_App SHALL keep every Client_Component free of imports from `src/agents/`, from `src/lib/supabase/admin.ts` and from the Copy_Helper, checked by an automated test over the import graph of every Client_Component.
5. THE Web_App SHALL render every metric number through the MonoNumber atom.
6. WHILE the Web_App runs in development mode, THE Component_Gallery SHALL render the atoms, molecules and organisms at `/dev/components` with sample props labeled "TEST ONLY".
7. WHILE the Web_App runs in production mode, THE Web_App SHALL answer requests for `/dev/components` with the not-found response.
8. THE Web_App SHALL provide the UI_Steering_File with `fileMatch` inclusion for `src/components/**` and `src/app/**`, describing the Component_Layer rules of this requirement.

### Requirement 14: Respondent feedback function

**User Story:** As a Respondent, I want my scores compared only with real people's answers and only when enough people have answered, so that the comparison is honest and no data is exposed to the browser.

#### Acceptance Criteria

1. THE Feedback_Migration SHALL be one new file in `supabase/migrations/` whose timestamp is later than every existing migration, and THE Web_App SHALL change no existing migration file.
2. THE Feedback_Migration SHALL create the Feedback_Function as `SECURITY DEFINER` with `search_path` set to `''`.
3. THE Feedback_Migration SHALL grant EXECUTE on the Feedback_Function to `service_role` only, with EXECUTE revoked from `public`, `anon` and `authenticated`.
4. IF `p_min_n` is null, THEN THE Feedback_Function SHALL raise an error whose message names `p_min_n`.
5. IF the Share_Token matches no `share_links` row, or the linked scale has a `status` other than `published`, THEN THE Feedback_Function SHALL return no result, the same for both failures.
6. WHEN the Share_Token matches a `share_links` row of a published scale, THE Feedback_Function SHALL return a result regardless of the link's `active` flag, `expires_at` and `max_uses`, so that a link closed or used up by the Respondent's own submission still yields feedback.
7. WHEN the Feedback_Function returns a result, THE Feedback_Function SHALL include the Total_Response_Count and the Comparison_Count.
8. WHEN the Feedback_Function returns a result, THE Feedback_Function SHALL include whether the Share_Token is a Usable_Link.
9. WHEN the Feedback_Function returns a result, THE Feedback_Function SHALL include the token of the scale's `catalog`-purpose link when that token is a Usable_Link, and null otherwise.
10. IF no `human_responses` row of the scale qualifies as the Own_Response_Row, THEN THE Feedback_Function SHALL raise an error that names `p_scores`.
11. WHEN the Comparison_Count is below `p_min_n`, THE Feedback_Function SHALL return no Percentile_Rank.
12. WHEN the Comparison_Count is at least `p_min_n` and at least 1, THE Feedback_Function SHALL return one Percentile_Rank per dimension key in `p_scores`, computed over the Comparison_Group by the Glossary formula.
13. WHEN the Comparison_Count is 0, THE Feedback_Function SHALL return no Percentile_Rank.
14. FOR ALL Comparison_Groups and submitted scores, THE Feedback_Function SHALL return each Percentile_Rank as an integer from 0 to 100 that equals floor(100 × strictly-lower count ÷ Comparison_Count).
15. FOR ALL Comparison_Groups, THE Feedback_Function SHALL count a Comparison_Group row whose score ties the submitted score in the Comparison_Count and leave the row out of the strictly-lower count.
16. IF `p_scores` is not a JSON object, or holds a key that is not a dimension name of the scale or a value that is not a number, THEN THE Feedback_Function SHALL raise an error that names the offending key or the parameter.
17. THE Feedback_Function SHALL read no `sim_*` table.
18. THE Web_App SHALL add a pgTAP file in `supabase/tests/database/` that asserts: `anon` and `authenticated` are denied EXECUTE; a Comparison_Count below `p_min_n` returns no Percentile_Rank; the Own_Response_Row is excluded, so the Comparison_Count equals the Total_Response_Count minus 1; a known Percentile_Rank value for a fixture with ties and strictly lower scores; rows in `sim_*` tables leave the returned counts and Percentile_Ranks unchanged; an unknown token returns no result; a token of an unpublished scale returns no result; an inactive, expired or used-up link of a published scale returns a result reported as not a Usable_Link; a null `p_min_n` raises the error naming `p_min_n`.

### Requirement 15: Required response option labels

**User Story:** As a Respondent, I want every answer option to have readable text, so that I know what each choice means.

#### Acceptance Criteria

1. THE Feedback_Migration SHALL replace the Scale_Validation_Function with `CREATE OR REPLACE FUNCTION`, keeping every existing check of the function unchanged.
2. IF a `response_format.options` entry has no `label`, a `label` that is not a string, or an empty-string `label`, THEN THE Scale_Validation_Function SHALL reject the insert or update with a `check_violation` error whose message names the `label` field.
3. WHEN every `response_format.options` entry carries a non-empty string `label` and passes the existing checks, THE Scale_Validation_Function SHALL accept the row.
4. WHEN the Feedback_Migration is applied, THE Web_App SHALL keep every existing pgTAP test passing, changing only the fixture `response_format` values of those tests to add a `label` to each option and no assertion.
5. THE Web_App SHALL add pgTAP cases that assert rejection of a missing, non-string and empty-string `label` and acceptance of a labeled format.
6. THE Feedback_Migration SHALL contain no data backfill and SHALL modify no stored `scales` row, because the only stored scales are test fixtures and the Demo_Fixture, which carry labels (criterion 4 and Requirement 12.2).

### Requirement 16: Negated diagnostic phrases in copy text

**User Story:** As the owner, I want disclaimers that say what the scale is not, so that "not a diagnosis" can appear in copy without weakening the diagnostic-language check.

#### Acceptance Criteria

1. THE Copy_Text_Test SHALL allow the word "diagnosis" only inside the phrase "not a diagnosis", in the same way `VALIDATION_PATTERN` allows "validation" only as "not validation".
2. THE Copy_Text_Test SHALL accept the phrase "not a validated or diagnostic instrument".
3. THE Copy_Text_Test SHALL keep every other forbidden phrase and diagnostic term with its current matching rule.
4. THE Copy_Text_Test SHALL include scanner self-checks that flag "diagnosis" outside the phrase "not a diagnosis" and accept "not a diagnosis" and "not a validated or diagnostic instrument".
5. WHEN the owner-written texts of "Owner-written copy texts" are in `app-config/copy-text.yaml`, THE Copy_Text_Test SHALL pass with every forbidden phrase and diagnostic term check of criterion 3 unchanged.

## Owner-written copy texts

The owner wrote these texts. The task that adds the keys writes each text exactly as given (Requirement 1.13). Every key name below matches the key name in the design; no mapping is needed. `informed_consent.title` and `informed_consent.body` already exist in `app-config/copy-text.yaml` and get these values; the other keys are New_Copy_Keys.

| Key | Category | Text |
| --- | --- | --- |
| `informed_consent.title` | Owner_Wording_Key (existing key, replaces "Informed consent") | Before you start |
| `informed_consent.body` | Owner_Wording_Key (existing key, replaces `null`) | This questionnaire takes a few minutes. Taking part is voluntary, and you can stop at any time before you submit. Nothing is saved until you press Submit. We do not ask for your name or email. We store your answers, your scores and how long you took. {data_policy} Your result is for self-reflection only. It is not a diagnosis and says nothing about your health. Once you submit, we cannot find or delete your answers, because nothing links them to you. By continuing, you confirm that you are 18 or older and agree to take part. |
| `consent.data_policy_research` | Owner_Wording_Key | Your anonymous answers become part of a research dataset and may be used to study and improve the questionnaire. If a scientist built this scale in this app, they can see them too. |
| `consent.data_policy_private` | Owner_Wording_Key | Your anonymous answers are visible only to the organisation that created this questionnaire. They are not added to any research dataset. |
| `consent.decline_closing` | Owner_Wording_Key | No problem. Nothing was saved. You can close this page. |
| `respondent.result_disclaimer` | Owner_Wording_Key | Screening draft, not a diagnosis. |
| `feedback.tier1` | Owner_Wording_Key | These are your own answers. Not enough people have taken this scale yet to compare, so no comparison is shown. |
| `feedback.tier2` | Owner_Wording_Key | Compared with {count} people who took this scale so far. This comparison is provisional, not a norm: the group is small and is not a representative sample. |
| `feedback.tier3` | Owner_Wording_Key | Compared with {count} people who took this scale. This norm describes the people who chose to take it online, not the population as a whole. |
| `respondent.norms_progress_template` | Owner_Wording_Key | This scale is building its norm: {count} / {target} people so far. |
| `respondent.share_label` | Owner_Wording_Key | Share the scale. Every new person brings the comparison closer. |
| `validity_ladder.draft` | Owner_Wording_Key | Draft |
| `catalog.external_label` | Owner_Wording_Key | Published scale |
| `pipeline_pending.body` | Owner_Wording_Key | The committee is not connected yet. Building a new scale will be available soon. |

Placeholders:

- `{data_policy}` in `informed_consent.body` is filled with `consent.data_policy_research` when the scale's `data_policy` is `research` and with `consent.data_policy_private` when it is `private` (Requirement 7.4).
- `{count}` in `feedback.tier2` and `feedback.tier3` is filled with the Comparison_Count (Requirements 9.10, 9.11).
- `{count}` in `respondent.norms_progress_template` is filled with the Total_Response_Count and `{target}` with the Norms_Target (Requirement 9.15).

Keys that the design drafted as Drafted_Chrome_Keys and that the owner has now written: `respondent.norms_progress_template` (drafted "{count} of {target} responses toward norms") and `respondent.share_label` (drafted "Copy a link to share this scale"). Both move to the Owner_Wording_Key category with the owner text above.

Drafted_Chrome_Key changes from the owner:

- `dashboard.empty`: "No scales yet." The drafted "You have no scales yet." fails the `you have` diagnostic-term check in the Copy_Text_Test (Requirement 10.3).
- `auth.sign_up_error` (new): "Account creation failed. Check your email and password and try again." It is shown for a failed sign-up; `auth.error_generic` stays the sign-in error (Requirements 6.5, 6.10).

Check of the owner texts against the Copy_Text_Test lists and the `user-facing-copy` steering (no text reworded):

- `informed_consent.body` and `respondent.result_disclaimer` contain "not a diagnosis". The current test blocks `diagnosis` everywhere, so both texts fail the current test; the Requirement 16 allowance makes them pass. The copy-text change and the Copy_Text_Test change land together.
- "norm" (`feedback.tier2`, `feedback.tier3`, `respondent.norms_progress_template`) and "health" (`informed_consent.body`) are in no blocked list. `feedback.tier2` states that the provisional comparison is not a norm, as the steering requires below the norms tier.
- No owner text contains a forbidden phrase, "validation", "you have", a risk level or a condition name.
- `informed_consent.body` lists what is stored (answers, scores, completion time) and does not mention a browser user agent; Requirement 8.7 sends `null` for `p_user_agent`, so the text stays accurate.

## Owner wording pending

No Owner_Wording_Key of this spec is pending.

`feedback_tiers.tier2_min` in `app-config/psychometric-procedure.yaml` (numeric) stays `null` until the owner decides it; the Result_Page stops with a ConfigError naming the key until then (Requirement 9.4).

## Owner decisions recorded

- Owner-written copy: every Owner_Wording_Key of this spec has owner text, recorded in "Owner-written copy texts".
- Drafted chrome: every drafted chrome text in the design table is approved as written, with the two owner changes recorded in "Owner-written copy texts" (`dashboard.empty`, `auth.sign_up_error`) and the two keys the owner rewrote (`respondent.norms_progress_template`, `respondent.share_label`).
- `tier2_min` stays `null`. Tier 1 shows the Respondent's own mean per dimension with no comparison; tiers 2 and 3 use the Feedback_Function.
- `screening_draft_disclaimer`: "This is a screening draft, not a validated or diagnostic instrument."
- Item order: fixed, as stored in the scale.
- Sign-in: email and password.
- Routes: sign-in at `/sign-in`, sign-up at `/sign-up`, Pipeline_Pending_Page at `/generate`, Scale_Detail_Page at `/dashboard/scales/[id]`.
- Theme color tokens are oklch shades; shadcn/ui uses the Radix base (Requirements 2.4, 2.7).
- Every response option has a required string field `label`.
- Share links are created without `expires_at` or `max_uses` inputs.
- `feedback_tiers.tier3_min` is the Norms_Target.
- Mobile-friendly means no horizontal scrolling at 360 CSS pixels.
- Demo app-built scale: `validity_tier` 3, set as `service_role`. Demo external scale: citation fields only, license `unknown`, no items, no catalog link.
- Demo_Load_Command: works without `psql` on the owner's Windows machine, through Docker (`docker exec` into `supabase_db_the-constructors`) or a `tsx` loader script; the design picks one. The email parameter and the abort when no Creator matches stay (Requirements 12.8, 12.9, 12.13 to 12.15).
- `submit_response` receives `null` for `p_user_agent`; the browser user agent is not sent (Requirement 8.7).
- Percentile rank: matches the allowed phrase "higher than {percentile}% of respondents so far". The comparison group is every human response of the scale except the Respondent's own just-submitted response (N − 1 others; one row whose dimension score equals the submitted score is removed). Percentile = floor(100 × others with a strictly lower score ÷ others). Ties count as not lower. Percentile ranks are returned only when others ≥ `p_min_n` (Requirement 14.11 to 14.15, Requirement 9.10 to 9.12).
- The Feedback_Function is called only by the Web_App server through the Service_Role_Client, right after a successful `submit_response`. It checks that the token exists and the scale is published; it does not check `active`, `expires_at` or `max_uses` (Requirement 14.5, 14.6).
- Share control: when the Respondent's link is no longer a Usable_Link, the control copies the scale's catalog link if the scale has one; otherwise the control is hidden (Requirement 9.17 to 9.19).
- No backfill for option labels: nothing has been pushed to Supabase Cloud, the local database is rebuilt from migrations, and only test fixtures and the Demo_Fixture hold scales (Requirement 15.6).
- Existing pgTAP fixtures get a `label` on each option value, with no assertion changed (Requirement 15.4).
- Count on the Norms_Progress_Bar: the bar shows the Total_Response_Count N, including the Respondent's own response, against the Norms_Target (Requirement 9.15). The Feedback_Tier uses the Comparison_Count N − 1 (Glossary, Requirement 9.6). At N = `feedback_tiers.tier3_min` the bar reads full while the Respondent still gets tier-2 feedback, because only N − 1 others exist.
- Tier 3 boundary uses the Comparison_Count, the same count as the `p_min_n` (tier 2) check.
- A Comparison_Count of 0 returns no Percentile_Rank, to avoid a division by zero (Requirement 14.13).
- No Own_Response_Row found: the Feedback_Function raises an error naming `p_scores` (Requirement 14.10); the Result_Page shows the saved-answers error with no score, count, progress bar or share control (Requirement 9.21).
- A Percentile_Rank of 100 is possible when every other respondent scored strictly lower (Requirement 14.14) and is shown as returned (Requirement 9.12).

## Open Questions

No open questions remain.

## Dependencies and sequencing

- The agent-foundation run is finished and committed. From the design phase on, this spec may install packages (Tailwind, shadcn/ui, `@supabase/ssr`, `lucide-react`, the Geist fonts) and edit `src/lib/config/` (copy schema, Copy_Text_Test) and `app-config/copy-text.yaml`.
- `app-config/psychometric-procedure.yaml` stays owner-edited only; this spec changes no value in it.
- The Feedback_Migration is the only database change of this spec; existing migrations stay unchanged.
- Out of scope: the creator run screen (committee, item funnel, interrupts), item editing, the publish form, clinical-construct handling in the interview, and any pipeline agent.
