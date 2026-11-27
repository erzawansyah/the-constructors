# Requirements Document

## Introduction

This feature defines the database layer of The Constructors on **Supabase Cloud (free plan)**: tables, Row-Level Security (RLS), RPC functions, triggers, a seed mechanism, pgTAP tests, local development with the Supabase CLI, and documentation. It supersedes the draft `.kiro/specs/02-setup-supabase-schema.md` and corrects these problems of that draft and of `.kiro/steering/04-database-schema.md`: direct anonymous INSERT on responses, publicly readable share links, a `respondent` profile role, a `response_count` trigger that fails for anonymous submitters, no separation of simulated data, no pipeline traceability tables, `validity_tier` 5 used for external scales, seed content written into the spec, and self-hosted deployment.

The source of truth is `notes/PRD.md`: FR-CAT, FR-RESP-1 to FR-RESP-7, FR-SIM, FR-REP, FR-REV, FR-ASK, NFR-1, NFR-2, NFR-6, the validity ladder (§8) and the open questions (§14).

**Dependency:** The tasks of this spec run only after the Next.js scaffold from the `config-structure` spec (its Requirement 1) exists in the repository. The requirements below do not depend on the scaffold, but the connection requirements (Requirement 14) and the tasks do.

**Owner decisions recorded for this spec:**

- Hosting is Supabase Cloud (free plan). Local development uses `supabase start`. Migrations in `supabase/migrations/` are applied to the cloud project with the Supabase CLI.
- Respondents are anonymous and no respondent identity is stored on any scale, including Business scales (resolves PRD §14 #8 for this schema).
- Only the scale creator reads raw response rows. Pooled data is read only through the aggregate RPC, which Next.js server code calls as the Service_Role.
- No duplicate-submission prevention is built. Share links carry `active`, `expires_at`, `max_uses` and `use_count`.
- A Dimension_Score is the mean of the answers to the Items of that dimension, after reverse-scoring each Reverse_Keyed_Item as `min_option + max_option - answer`. Every Item must be answered; partial submissions are rejected.
- Items carry a `reverse_keyed` flag that defaults to `false`. App_Built_Scales have no reverse-keyed Items, following the steering rule "All items keyed in one direction. No reverse-worded items." (`.kiro/steering/01-psychometric-standards.md`). External_Scales with license status `open` may have reverse-keyed Items.

- The project uses the Supabase API key format with publishable and secret keys. The variables are `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (value format `sb_publishable_...`) and `SUPABASE_SECRET_KEY` (value format `sb_secret_...`). These replace the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` everywhere. The project URL and the publishable key are public values, as Supabase intends. RLS, privileges and `SECURITY DEFINER` RPCs are the protection. The browser client uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for Creator authentication. The secret key is read only on the server and by the pipeline worker, never carries the `NEXT_PUBLIC_` prefix, and is never committed.
- Scale lifecycle: status moves only forward, `draft` → `published` → `archived`, and `draft` → `archived` is also allowed as a forward move. No transition returns to `draft`, and `archived` is final. Once a Scale is `published` (and while it is `archived`), a Creator cannot change its items, dimensions, response format or the field that hides results from Respondents. A changed scale is a new draft, stored as a new Scale row; the published Scale stays unchanged, and the new draft stores no reference to the Scale it replaces. Creators cannot delete Scales and archive them instead; the Service_Role may delete a Scale that has no Human_Responses. The Database enforces these rules. A Creator inserts Scales only with status `draft`.
- Scale deletion: Human_Responses block the deletion of their Scale for every role, so research data is never deleted as a side effect of a Scale delete. When a Scale without Human_Responses is deleted, its Share_Links are deleted with it, and the Scale reference of every Pipeline_Run of that Scale is cleared while the Pipeline_Run row and its traceability rows stay.
- Source type: the source type of a Scale cannot change after insert, for every role. A Creator cannot insert an External_Scale, because a Creator insert must carry the Creator id of that Creator and an External_Scale must have a null Creator id. An External_Scale has a null Creator id, a null Creator_Role and a null Validity_Tier, enforced on insert and update.
- Role rule for database checks: a write counts as a Creator_Write only when the current database user is the Authenticated_Role, and as an Anonymous_Write only when the current database user is the Anon_Role. A write made inside `SECURITY DEFINER` code, where the current database user is the function owner, is neither a Creator_Write nor an Anonymous_Write. Every criterion phrased "a Creator, through the Authenticated_Role" or "the Anon_Role" applies this rule (Requirement 15.7).
- The response count of a Scale is maintained only by the response-count trigger on Human_Responses insert and delete. Submit_Response_RPC increments only `use_count` of the Share_Link.
- The Anon_Role has no SELECT privilege on the scales table and reads the Catalog only through the Catalog_RPCs. A Creator reads full Scale rows only of owned Scales; catalog Scales of other Creators and External_Scales reach a Creator only through the Catalog_RPCs.
- Profiles: a profile row is created automatically when an auth user is created. The profile role is taken from the signup metadata when that value is `scientist` or `business`; when the value is missing or anything else, the profile role is stored as null and the signup still succeeds. The landing role selector supplies the Creator_Role per request.
- Data_Policy follows the Creator_Role of the Scale (FR-RESP-2): `business` → `private`, `scientist` → `research`. The role is chosen per request on the landing view (FR-ENTRY-1), so each App_Built_Scale stores its own Creator_Role. The profile role is only a default for new requests, may change, and a change of it never changes existing Scales. A draft may have a null Data_Policy; whenever the Data_Policy of an App_Built_Scale is non-null, it must match the Creator_Role; at publish both are non-null and match. At publish the Creator confirms the Data_Policy (FR-REV-3) but cannot choose the other value. The Creator_Role of a published Scale cannot change.
- Aggregate statistics over pooled responses are computed only by an RPC that the Service_Role alone may execute. Next.js server code calls it with `feedback_tiers.tier2_min` read from `app-config/psychometric-procedure.yaml`.
- Every External_Scale stores Data_Policy `research`, enforced in the data by a table constraint. An External_Scale inserted without a Data_Policy, or with an explicit null Data_Policy, receives `research`. An update of an External_Scale to a null Data_Policy is rejected. App_Built_Scales receive no `research` default. SQL functions apply no special case and no fallback value for External_Scales; they read the stored Data_Policy of every Scale the same way.
- The External_Scale Data_Policy constraint is null-safe: a null Data_Policy on an External_Scale is rejected. Note for design: a plain `CHECK (data_policy = 'research')` passes when `data_policy` is null, so the constraint needs a null-safe form (for example `source_type <> 'external' OR data_policy IS NOT DISTINCT FROM 'research'`). The exact SQL is decided in the design.
- A Respondent who finds a Scale in the Catalog starts it through a standing Catalog_Link. Every published, catalog-visible Scale that has items holds exactly one Catalog_Link, which is active and has no expiry and no use limit. Only the Service_Role and `SECURITY DEFINER` code of the Database (for example at publish) create, change or delete Catalog_Links; Creators do not. The Catalog exposes the Catalog_Link token, because that token is not secret. Resolve_Share_Link_RPC and Submit_Response_RPC treat Catalog_Links and Creator_Share_Links the same way, and `use_count` increments for both.

**Open items that this spec does not decide** (see the final section): the minimum respondent count for feedback tier 2, and the psychometric thresholds still `null` in config. Values come from `app-config/psychometric-procedure.yaml`. The SQL contains no threshold.

## Glossary

- **Database**: The PostgreSQL database of the Supabase Cloud project, and its local equivalent started by the Supabase CLI.
- **Migration**: A SQL file in `supabase/migrations/` named `YYYYMMDDHHMMSS_description.sql`.
- **Scale**: A row of the scales table. A Scale is either an App_Built_Scale or an External_Scale.
- **App_Built_Scale**: A Scale created by the pipeline in this app for a creator.
- **External_Scale**: A Scale found in the literature or seeded into the catalog, described by citation fields. Its evidence is not gathered in this app.
- **Item**: One entry of the items list of a Scale, with an item id, item text, the dimension it belongs to, and the `reverse_keyed` flag.
- **Reverse_Keyed_Item**: An Item whose `reverse_keyed` flag is `true`. A higher answer to a Reverse_Keyed_Item indicates a lower level of its dimension.
- **Response_Option_Range**: For an Item, the minimum numeric value (`min_option`) and the maximum numeric value (`max_option`) among the answer options of the response format that applies to that Item.
- **Dimension_Score**: The score of one dimension in one Human_Response, computed by Submit_Response_RPC as defined in Requirement 7.
- **Creator**: An authenticated user with a profile. The profile role is `scientist`, `business` or null.
- **Respondent**: A person who submits answers to a Scale. A Respondent has no account and no stored identity.
- **Anon_Role**: The Supabase `anon` database role, used by unauthenticated requests.
- **Authenticated_Role**: The Supabase `authenticated` database role, used by signed-in Creators.
- **Service_Role**: The Supabase `service_role` database role, used only by server-side code and the pipeline worker.
- **Publishable_Key**: The value of `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, in the format `sb_publishable_...`. A public value. Requests made with the Publishable_Key and no signed-in user run as the Anon_Role; requests made with the Publishable_Key and a signed-in Creator session run as the Authenticated_Role.
- **Secret_Key**: The value of `SUPABASE_SECRET_KEY`, in the format `sb_secret_...`. Requests made with the Secret_Key run as the Service_Role. The Secret_Key is used only by server-side code and the pipeline worker. Database criteria in this document name the roles (Anon_Role, Authenticated_Role, Service_Role), not the keys.
- **Creator_Role**: The `creator_role` field of an App_Built_Scale, with the values `scientist` or `business`. The Creator chooses the role per request on the landing view (FR-ENTRY-1), so the Creator_Role belongs to the Scale and is independent of later changes to the profile role.
- **Data_Policy**: The Scale field with the values `research` or `private`. `research` feeds the anonymous research dataset. `private` keeps data private to the Business Creator (FR-RESP-2). Every published Scale has a Data_Policy; the Data_Policy of an External_Scale is always `research`. For an App_Built_Scale, a non-null Data_Policy matches the Creator_Role: `scientist` → `research`, `business` → `private`.
- **Frozen_Fields**: The items, the dimensions, the response format and the field that hides results from Respondents of a Scale.
- **Status_Transition**: A change of the status of an existing Scale. The allowed Status_Transitions are `draft` → `published`, `published` → `archived` and `draft` → `archived`.
- **Catalog**: The list of Scales visible to the public.
- **Catalog_Visible**: The state of a Scale with status `published` and Data_Policy `research`.
- **Share_Link**: A row holding a token that grants access to one Scale. Every Share_Link has a Share_Link_Purpose.
- **Share_Link_Purpose**: The `purpose` field of a Share_Link, with exactly two allowed values: `catalog` and `share`.
- **Catalog_Link**: A Share_Link with Share_Link_Purpose `catalog`. A Catalog_Link is the standing link through which a Respondent starts a Scale found in the Catalog. Only the Service_Role writes Catalog_Links.
- **Creator_Share_Link**: A Share_Link with Share_Link_Purpose `share`. A Creator creates and manages Creator_Share_Links for owned Scales.
- **Publishing_Process**: The code path that sets an App_Built_Scale to status `published`: server-side code running as the Service_Role, or an update by the owning Creator through the Authenticated_Role. Its mechanism is decided in the design.
- **Catalog_RPC**: A `SECURITY DEFINER` function, executable by the Anon_Role and the Authenticated_Role, that lists, searches or returns Catalog Scales. The Catalog_RPCs are the only read path of the Anon_Role to Scales.
- **Creator_Write**: A write whose current database user is the Authenticated_Role (Requirement 15.7).
- **Anonymous_Write**: A write whose current database user is the Anon_Role (Requirement 15.7).
- **Seed_Process**: The separate seed catalog task, running as the Service_Role, that adds External_Scale rows to the Catalog.
- **Takeable_Scale**: A Scale with a non-empty items list. Every App_Built_Scale with items and every External_Scale with license status `open` and items is a Takeable_Scale. An External_Scale with license status `closed` or `unknown` has no items and is not a Takeable_Scale.
- **Submit_Response_RPC**: The `SECURITY DEFINER` function `submit_response` that accepts a Respondent submission.
- **Resolve_Share_Link_RPC**: The function that resolves a Share_Link token to the data needed by the respondent page.
- **Human_Response**: A row in the human responses table, created only by Submit_Response_RPC.
- **Simulated_Data**: Personas, simulated answers and CFA rehearsal results of the simulation smoke test (FR-SIM).
- **Pipeline_Run**: One execution of the Graph pipeline for one creator request.
- **Stage_Result**: The stored outcome of one pipeline stage within a Pipeline_Run.
- **Interrupt_Record**: A stored pending question to a Creator, with its answer once given (FR-ASK).
- **Dropped_Item_Record**: A stored item removal with stage, reason, metric values, threshold and config version (FR-REP-1).
- **Config_Snapshot**: A stored copy of the config values and file hashes used by a Pipeline_Run.
- **Validity_Tier**: The integer on an App_Built_Scale that states how many rungs of the validity ladder the evidence gathered in this app supports.
- **Ping_RPC**: The `ping` function used by the keep-alive call.
- **Test_Suite**: The pgTAP tests in `supabase/tests/`, run with `supabase test db`.
- **Supabase_CLI**: The command-line tool that starts the local stack, applies Migrations and runs the Test_Suite.
- **Synthetic_Fixture**: Test data created inside a Test_Suite file with obviously artificial values, containing no real citation, DOI, license claim or scale item text.

## Requirements

### Requirement 1: Hosting, migrations and local development

**User Story:** As the owner, I want the schema defined in migration files that run locally and on Supabase Cloud, so that every environment has the same schema.

#### Acceptance Criteria

1. THE Database SHALL be defined only by Migrations in `supabase/migrations/`.
2. WHEN `supabase start` and `supabase db reset` run on a clean checkout, THE Supabase_CLI SHALL apply all Migrations without error.
3. WHEN a Migration is applied to the cloud project, THE Supabase_CLI SHALL apply it through the linked project command documented in `supabase/README.md`.
4. THE `supabase/README.md` SHALL document linking the cloud project, applying Migrations to it, and the rule that a Migration already applied to the cloud project is never edited, with schema changes made in a new Migration.
5. THE Migrations SHALL contain no secret, password, API key or project reference.
6. THE Migrations SHALL reference no self-hosted Docker Compose service.
7. THE Migrations SHALL contain no numeric psychometric threshold, loop bound or feedback-tier threshold.

### Requirement 2: Scales table

**User Story:** As a developer, I want one table for app-built and external scales, so that the catalog, the respondent page and the report share one source.

#### Acceptance Criteria

1. THE Database SHALL store each Scale with a name, construct name, source type (`app_built` or `external`), status (`draft`, `published` or `archived`), items, dimensions, response format, construct framework, creation and update timestamps, and a full-text search vector over name and construct name.
   1a. IF an update changes the source type of a Scale, THEN THE Database SHALL reject the update, for every database role.
2. THE Database SHALL store for each App_Built_Scale the Creator id, the Creator_Role (`scientist` or `business`), the Validity_Tier and the field that hides results from Respondents (FR-RESP-6).
   2a. THE Database SHALL store a Data_Policy and a response count for every Scale, for both source types.
   2b. THE Database SHALL store the Creator_Role on each App_Built_Scale as the role chosen for that request, and SHALL derive no Creator_Role of a Scale from the current profile role at read time.
   2c. IF a Creator, through the Authenticated_Role, inserts a Scale with a Creator id other than the auth user id of that Creator, including a null Creator id, THEN THE Database SHALL reject the insert.
3. THE Database SHALL store for each External_Scale a citation, a DOI, a license status (`open`, `closed` or `unknown`) and a verification note.
4. IF a Scale has source type `external`, THEN THE Database SHALL reject a non-empty items list unless the license status is `open`.
5. THE Database SHALL set the license status of a newly inserted External_Scale to `unknown` when the inserter supplies no value (FR-LIT-6).
6. IF a Scale has source type `app_built`, THEN THE Database SHALL reject a row with a null Creator id, a null Creator_Role or a null Data_Policy once the status is `published`.
   6a. IF an insert or update of an App_Built_Scale results in Creator_Role `business` and Data_Policy `research`, THEN THE Database SHALL reject the row through a table constraint.
   6b. IF an insert or update of an App_Built_Scale results in Creator_Role `scientist` and Data_Policy `private`, THEN THE Database SHALL reject the row through a table constraint.
   6c. IF an insert or update of an App_Built_Scale results in a non-null Data_Policy and a null Creator_Role, THEN THE Database SHALL reject the row, so that every non-null Data_Policy of an App_Built_Scale matches a stored Creator_Role.
   6d. WHILE an App_Built_Scale has status `draft`, THE Database SHALL accept a null Data_Policy, in line with 2.7e.
   6e. WHEN an App_Built_Scale reaches status `published`, THE Database SHALL hold a non-null Creator_Role and a non-null Data_Policy that matches that Creator_Role under 2.6a and 2.6b.
   6f. IF an update changes the Creator_Role of a Scale with status `published` or `archived`, THEN THE Database SHALL reject the update, for every database role.
   6g. WHEN an App_Built_Scale is published, THE Publishing_Process SHALL require the Creator to confirm the Data_Policy that matches the Creator_Role (FR-REV-3), and THE Publishing_Process SHALL offer the Creator no choice of the other Data_Policy value.
7. IF a Scale has source type `external`, THEN THE Database SHALL store a null Validity_Tier, a null Creator id and a null Creator_Role for that Scale.
   7a. IF an insert or update of a Scale with source type `external` results in a Data_Policy other than `research`, including `private` and null, THEN THE Database SHALL reject the row through a table constraint.
   7b. WHEN a Scale with source type `external` is inserted without a Data_Policy value, THE Database SHALL store the Data_Policy `research`.
   7c. WHEN a Scale with source type `external` is inserted with an explicit null Data_Policy, THE Database SHALL store the Data_Policy `research`, the same as for an insert without a value.
   7d. IF an update of a Scale with source type `external` sets the Data_Policy to null, THEN THE Database SHALL reject the update, so that the table constraint of 2.7a rejects a null Data_Policy on an External_Scale and does not pass it as unknown.
   7e. WHEN a Scale with source type `app_built` is inserted without a Data_Policy value, THE Database SHALL store a null Data_Policy, so that the `research` value of 2.7b and 2.7c applies to External_Scales only.
   7f. IF an insert or update of a Scale with source type `external` results in a non-null Creator id, a non-null Creator_Role or a non-null Validity_Tier, THEN THE Database SHALL reject the row through a table constraint, for every database role.
   7g. IF a Creator, through the Authenticated_Role, inserts a Scale with source type `external`, THEN THE Database SHALL reject the insert, as a consequence of 2.2c and 2.7f.
8. THE field that hides results from Respondents SHALL default to `false`.
9. WHERE the Data_Policy of a Scale is `research`, THE Database SHALL reject the value `true` in the field that hides results from Respondents.
10. THE Database SHALL store the response format of an App_Built_Scale as the list of allowed answer options, with the number of options read from the pipeline output and not fixed by a SQL constant.
11. WHEN a Scale row is updated, THE Database SHALL set its update timestamp to the current time.
    11a. WHEN an update changes the status of a Scale, THE Database SHALL accept only the Status_Transitions `draft` → `published`, `published` → `archived` and `draft` → `archived`, for every database role.
    11b. IF an update changes the status of a Scale from `published` to `draft`, THEN THE Database SHALL reject the update.
    11c. IF an update changes the status of a Scale with status `archived` to any other status, THEN THE Database SHALL reject the update.
    11d. IF a Creator, through the Authenticated_Role, updates a Scale with status `published` or `archived` in a way that changes any of the Frozen_Fields, THEN THE Database SHALL reject the update.
    11e. WHEN a changed version of a Scale with status `published` or `archived` is created, THE Database SHALL store the changed version as a new Scale row with status `draft`, and SHALL leave the existing Scale row and its Frozen_Fields unchanged.
    11f. IF a Creator, through the Authenticated_Role, deletes a Scale in any status, including a Scale owned by that Creator, THEN THE Database SHALL reject the delete.
    11g. WHEN the Service_Role deletes a Scale that has no Human_Responses, THE Database SHALL accept the delete.
    11h. WHEN a Creator, through the Authenticated_Role, updates an owned Scale with status `draft` or `published` to status `archived`, THE Database SHALL accept the update, as the replacement for a delete.
    11i. IF a Creator, through the Authenticated_Role, inserts a Scale with a status other than `draft`, THEN THE Database SHALL reject the insert.
    11j. IF a delete targets a Scale that has one or more Human_Responses, THEN THE Database SHALL reject the delete, for every database role, so that no Human_Response is deleted as a side effect of a Scale delete.
    11k. WHEN a Scale delete is accepted, THE Database SHALL delete the Share_Links of that Scale in the same transaction.
    11l. WHEN a Scale delete is accepted, THE Database SHALL set the Scale id of every Pipeline_Run that references that Scale to null, and SHALL keep the Pipeline_Run rows and their traceability rows.
12. THE Database SHALL store each Item with an item id that is unique within the Scale, the item text, the dimension name, and the `reverse_keyed` boolean flag.
13. WHEN an Item is stored without a `reverse_keyed` value, THE Database SHALL store `reverse_keyed` as `false`.
14. IF an Item has a `reverse_keyed` value that is not a boolean, THEN THE Database SHALL reject the Scale row.
15. IF an Item names a dimension that is not in the dimensions of the Scale, THEN THE Database SHALL reject the Scale row.
16. THE Database SHALL store a numeric value for each answer option of a response format, so that the Response_Option_Range of every Item is defined.
17. IF a Scale has source type `app_built`, THEN THE Database SHALL reject the Scale row when any Item has `reverse_keyed` set to `true` (steering rule: all items keyed in one direction).
18. WHERE a Scale has source type `external` and license status `open`, THE Database SHALL accept Items with `reverse_keyed` set to `true`.

### Requirement 3: Validity tier semantics

**User Story:** As the owner, I want the validity tier to describe only evidence gathered in this app, so that an external scale is never shown as having norms.

#### Acceptance Criteria

1. THE Validity_Tier SHALL take integer values from 0 to 5, where 0 is draft, 1 is LLM content screening, 2 is structural semantic screening, 3 is technical rehearsal (smoke test), 4 is human data and 5 is norms, matching the validity ladder of PRD §8.
2. THE Database SHALL store a Validity_Tier only for App_Built_Scales.
3. THE Database SHALL describe the evidence of an External_Scale only through its citation, DOI, license status and verification note.
4. IF a Creator, through the Authenticated_Role, updates the Validity_Tier or the response count of a Scale in any status, including `draft`, THEN THE Database SHALL reject the update.
   4a. IF a Creator, through the Authenticated_Role, inserts a Scale with a Validity_Tier or a response count that differs from the column default, THEN THE Database SHALL reject the insert.
   4b. IF a Creator, through the Authenticated_Role, changes the Data_Policy of a published Scale, THEN THE Database SHALL reject the change through a check of its own, which holds independently of the Frozen_Fields, Creator_Role and Catalog_Link rules.
   4c. WHEN the response-count trigger of Requirement 8 updates the response count, THE Database SHALL accept the update, because that update runs inside `SECURITY DEFINER` code and is neither a Creator_Write nor an Anonymous_Write (Requirement 15.7).
5. WHEN the Service_Role inserts or updates the Validity_Tier of an App_Built_Scale, THE Database SHALL accept values from 0 to 5.
6. THE Database SHALL contain no rule that derives tier 4 or tier 5 from Simulated_Data.
7. THE Database SHALL read the respondent count that defines tier 5 from `app-config/psychometric-procedure.yaml` through application code, and the Database SHALL NOT hardcode that count.

### Requirement 4: Creator profiles

**User Story:** As a creator, I want a profile with my role, so that the pipeline and the Row-Level Security use the right rules.

#### Acceptance Criteria

1. THE Database SHALL store one profile per Creator, keyed by the auth user id, with the role values `scientist`, `business` or null only.
   1a. WHEN an auth user is created, THE Database SHALL create the profile row of that user in the same transaction.
   1b. WHEN an auth user is created with the signup metadata role `scientist` or `business`, THE Database SHALL store that value as the profile role.
   1c. IF an auth user is created with no signup metadata role or with any signup metadata role other than `scientist` or `business`, THEN THE Database SHALL store a null profile role and SHALL complete the creation of the auth user.
2. THE Database SHALL contain no `respondent` role value.
3. THE Database SHALL contain no account, profile or identity row for a Respondent.
4. WHEN a Creator reads profiles, THE Database SHALL return only the profile of that Creator.
5. WHEN a Creator updates the profile, THE Database SHALL accept changes only to the profile of that Creator.
6. WHEN a profile row is updated, THE Database SHALL set its update timestamp to the current time.
   6a. THE Database SHALL treat a non-null profile role only as the default Creator_Role for a new request, which the Creator may replace on the landing view (FR-ENTRY-1); the landing role selector supplies the Creator_Role of each request.
   6b. WHEN a Creator changes the profile role, THE Database SHALL leave the Creator_Role and the Data_Policy of every existing Scale of that Creator unchanged.
7. WHEN an auth user is deleted, THE Database SHALL delete the profile of that user.

### Requirement 5: Public catalog visibility

**User Story:** As a respondent, I want to browse published research scales and find them by search, so that I can take a scale without an account.

#### Acceptance Criteria

1. WHEN the Anon_Role or the Authenticated_Role lists Scales through a Catalog_RPC, THE Catalog_RPC SHALL return only Scales with status `published` and Data_Policy `research`, which includes every published External_Scale (Requirement 2.7a).
   1a. THE Database SHALL grant the Anon_Role no SELECT privilege on the scales table, so that the Anon_Role reads Scales only through the Catalog_RPCs and Resolve_Share_Link_RPC.
2. THE Database SHALL NOT return a Scale with Data_Policy `private` to the Anon_Role through any catalog list or search.
3. THE Catalog_RPCs SHALL return to the Anon_Role and the Authenticated_Role, in a catalog list or search, only these catalog columns: id, name, construct name, source type, citation fields, license status, dimensions, Validity_Tier, response count, the search vector and the Catalog_Link token of the Scale (null when the Scale has no Catalog_Link), and SHALL expose no pipeline log, dropped items, Creator id or construct framework.
   3a. THE Database SHALL expose no token of a Creator_Share_Link through any catalog list or search.
4. WHEN a search term is supplied to a Catalog_RPC, THE Catalog_RPC SHALL return catalog Scales whose search vector matches the term, using the search index.
5. WHEN the Anon_Role requests the items of a Scale, THE Database SHALL return the items only for catalog-visible Scales through a Catalog_RPC, or through Resolve_Share_Link_RPC.
6. WHEN a Creator selects from the scales table through the Authenticated_Role, THE Database SHALL return every Scale whose Creator id equals the auth user id of that Creator, in every status, and no other Scale.
   6a. WHEN a Creator needs a catalog Scale owned by another Creator or an External_Scale, THE Database SHALL return that Scale to the Creator only through the Catalog_RPCs, with the columns of 5.3.
7. WHEN a Creator requests a Scale owned by another Creator that is a draft, archived or private, THE Database SHALL return no row.

### Requirement 6: Share links and token resolution

**User Story:** As a creator, I want share links that work only through a controlled lookup, so that tokens cannot be listed or guessed from the database.

#### Acceptance Criteria

1. THE Database SHALL store each Share_Link with the Scale id, a unique token, the Share_Link_Purpose, `active`, `expires_at`, `max_uses`, `use_count` and a creation timestamp.
   1a. IF a Share_Link has a Share_Link_Purpose other than `catalog` or `share`, including null, THEN THE Database SHALL reject the row.
   1b. WHEN a Share_Link is inserted without a Share_Link_Purpose value, THE Database SHALL store the Share_Link_Purpose `share`.
   1c. WHERE a Share_Link has a null `expires_at`, THE Database SHALL treat the Share_Link as unexpired.
   1d. WHERE a Share_Link has a null `max_uses`, THE Database SHALL apply no use limit to the Share_Link.
   1e. IF an insert or update results in a second Catalog_Link for the same Scale, THEN THE Database SHALL reject the row.
   1f. IF an insert or update results in a Catalog_Link with a non-null `expires_at`, a non-null `max_uses` or `active` set to `false`, THEN THE Database SHALL reject the row.
   1g. IF an insert or update results in a Catalog_Link for a Scale that is not Catalog_Visible, including a Scale with Data_Policy `private`, THEN THE Database SHALL reject the row.
   1h. IF an insert or update results in a Catalog_Link for a Scale that is not a Takeable_Scale, which includes every External_Scale with license status `closed` or `unknown`, THEN THE Database SHALL reject the row.
   1i. IF a Scale that has a Catalog_Link is updated to Data_Policy `private`, THEN THE Database SHALL reject the update.
   1j. WHEN an App_Built_Scale with Data_Policy `research` and a non-empty items list reaches status `published` through the Publishing_Process, THE Database SHALL hold exactly one Catalog_Link for that Scale after the status change, created through the Service_Role or through `SECURITY DEFINER` code of the Database.
   1k. WHEN the Seed_Process, through the Service_Role, inserts or updates an External_Scale so that the External_Scale has status `published`, license status `open` and a non-empty items list, THE Database SHALL hold exactly one Catalog_Link for that Scale after the write, created through `SECURITY DEFINER` code of the Database, and THE Seed_Process SHALL insert no Catalog_Link itself.
   1l. WHEN a Creator, through the Authenticated_Role, publishes an owned App_Built_Scale with Data_Policy `research` and a non-empty items list, THE Database SHALL create exactly one Catalog_Link for that Scale.
2. THE Database SHALL grant no SELECT, INSERT, UPDATE or DELETE privilege on Share_Links to the Anon_Role.
3. WHEN a Creator reads Share_Links, THE Database SHALL return only the Share_Links of Scales owned by that Creator.
4. WHEN a Creator inserts, updates or deletes a Share_Link, THE Database SHALL accept the change only for a Scale owned by that Creator.
   4a. IF a Creator, through the Authenticated_Role, inserts, updates or deletes a Catalog_Link, including a Catalog_Link of an owned Scale, THEN THE Database SHALL reject the change.
   4b. IF a Creator, through the Authenticated_Role, changes the Share_Link_Purpose of a Share_Link, THEN THE Database SHALL reject the change.
   4c. THE Database SHALL accept inserts, updates and deletes of Catalog_Links only from the Service_Role and from `SECURITY DEFINER` code of the Database, which under Requirement 15.7a is not a Creator_Write.
5. THE Database SHALL reject a Share_Link update by a Creator that changes `use_count` or the token.
6. WHEN Resolve_Share_Link_RPC receives a token of an active, unexpired Share_Link whose use limit is not reached and whose Scale has status `published`, THE Resolve_Share_Link_RPC SHALL return the scale id, name, construct name, items, dimension names, response format, Data_Policy, the field that hides results from Respondents, and `validity_tier`.
   6a. THE Resolve_Share_Link_RPC SHALL apply the same checks and return the same columns for a Catalog_Link as for a Creator_Share_Link.
7. THE Resolve_Share_Link_RPC SHALL return no Creator id, no pipeline log, no dropped items, no construct framework and no other Share_Link row.
8. IF the token is unknown, inactive, expired, at its use limit, or points to a Scale that is not published, THEN THE Resolve_Share_Link_RPC SHALL return the same empty result for each of these cases.
9. THE Resolve_Share_Link_RPC SHALL be a `SECURITY DEFINER` function with a fixed `search_path`, executable by the Anon_Role and the Authenticated_Role.
10. THE Resolve_Share_Link_RPC SHALL NOT increment `use_count`.
11. THE Database SHALL index the token column.

### Requirement 7: Response submission by RPC

**User Story:** As a respondent, I want to submit answers without an account, so that the server validates and stores them safely.

#### Acceptance Criteria

1. THE Database SHALL grant no INSERT, UPDATE or DELETE privilege on Human_Responses to the Anon_Role or the Authenticated_Role.
2. THE Submit_Response_RPC SHALL be a `SECURITY DEFINER` function with a fixed `search_path`, executable by the Anon_Role and the Authenticated_Role, and not executable by the public role.
3. WHEN Submit_Response_RPC receives a share token and an answers object, THE Submit_Response_RPC SHALL look up the Share_Link and the Scale on the server.
   3a. THE Submit_Response_RPC SHALL apply the same checks, scoring and storage to a submission through a Catalog_Link as to a submission through a Creator_Share_Link.
4. IF the Share_Link is unknown, inactive, expired or at its `max_uses` limit, or the Scale status is not `published`, THEN THE Submit_Response_RPC SHALL reject the submission with an error that does not reveal which condition failed.
5. IF the answers object lacks an answer for an item of the Scale, contains an item id that does not belong to the Scale, or contains a value outside the response format of the Scale, THEN THE Submit_Response_RPC SHALL reject the submission and store no row.
   5a. THE Submit_Response_RPC SHALL accept a submission only when the answers object contains exactly one non-null answer for every Item of the Scale.
   5b. IF the answers object contains a null answer for an Item, THEN THE Submit_Response_RPC SHALL treat that Item as unanswered, reject the submission and store no row.
   5c. IF a submission is rejected for a missing or null answer, THEN THE Submit_Response_RPC SHALL leave `use_count` of the Share_Link and the response count of the Scale unchanged.
6. WHEN a submission is accepted, THE Submit_Response_RPC SHALL copy the Data_Policy from the Scale to the Human_Response, and SHALL accept no Data_Policy parameter from the caller.
   6a. THE Submit_Response_RPC SHALL copy the stored Data_Policy unchanged for every source type, with no special case and no fallback value for External_Scales.
7. WHEN a submission is accepted, THE Submit_Response_RPC SHALL compute the dimension scores on the server from the stored answers and the dimension assignment of items in the Scale, and SHALL accept no dimension score from the caller.
   7a. WHEN a submission is accepted, THE Submit_Response_RPC SHALL compute the scored value of each Reverse_Keyed_Item as `min_option + max_option - answer`, using the Response_Option_Range of that Item.
   7b. WHEN a submission is accepted, THE Submit_Response_RPC SHALL use the answer unchanged as the scored value of each Item whose `reverse_keyed` flag is `false`.
   7c. WHEN a submission is accepted, THE Submit_Response_RPC SHALL compute each Dimension_Score as the arithmetic mean of the scored values of all Items of that dimension.
   7d. WHEN a submission is accepted, THE Submit_Response_RPC SHALL store each Dimension_Score as a numeric value without rounding.
   7e. THE Submit_Response_RPC SHALL store the answers as given by the Respondent, before reverse-scoring.
8. WHEN a submission is accepted, THE Submit_Response_RPC SHALL increment `use_count` of the Share_Link and insert the Human_Response in one transaction.
   8a. WHEN a submission through a Catalog_Link is accepted, THE Submit_Response_RPC SHALL increment `use_count` of that Catalog_Link by 1.
   8b. THE Submit_Response_RPC SHALL write no response count, and the response count SHALL change only through the response-count trigger of Requirement 8.
9. WHEN two submissions race for the last remaining use of a Share_Link, THE Submit_Response_RPC SHALL accept at most the number of submissions allowed by `max_uses`.
10. THE Human_Response SHALL contain the Scale id, the answers, the dimension scores, the Data_Policy, the creation timestamp, and optionally the completion time and user agent supplied by the caller.
11. THE Human_Response SHALL contain no respondent identity column, for every Data_Policy.
12. WHEN a submission is accepted AND the Scale does not hide results from Respondents, THE Submit_Response_RPC SHALL return the dimension scores of that submission.
13. WHEN a submission is accepted AND the Scale hides results from Respondents, THE Submit_Response_RPC SHALL return a confirmation without dimension scores (FR-RESP-6).
14. THE Submit_Response_RPC SHALL NOT trust or use any Data_Policy, scale id, score or user id passed inside the answers object.
15. THE Database SHALL limit the size of the answers object and of the completion-time and user-agent values to bounds documented in `supabase/README.md`.

### Requirement 8: Response counting

**User Story:** As a respondent, I want to see progress toward norms, so that I am motivated to share the scale.

#### Acceptance Criteria

1. WHEN a Human_Response is inserted by Submit_Response_RPC, THE Database SHALL update the response count of the Scale, with the update running with privileges that do not depend on the submitter role.
   1a. THE Database SHALL maintain the response count only through the response-count trigger on Human_Responses insert and delete.
2. WHEN the submitter is the Anon_Role, THE Database SHALL still update the response count of the Scale.
   2a. WHEN a Creator, through the Authenticated_Role, submits a response through Submit_Response_RPC and the submission is accepted, THE Database SHALL increase the response count of the Scale by exactly 1.
3. THE response count SHALL equal the number of Human_Responses of the Scale.
4. THE Database SHALL exclude Simulated_Data from the response count.
5. WHEN a Human_Response is deleted by the Service_Role, THE Database SHALL keep the response count equal to the number of remaining Human_Responses of that Scale.
6. THE Database SHALL expose the response count of catalog Scales to the Anon_Role through the Catalog_RPCs without exposing any Human_Response row.

### Requirement 9: Row-Level Security on human responses

**User Story:** As a business creator, I want my respondents' data to stay private, so that it never enters the research dataset (FR-RESP-2).

#### Acceptance Criteria

1. THE Database SHALL enable RLS on the Human_Responses table.
2. WHEN a Creator reads Human_Responses, THE Database SHALL return only rows of Scales owned by that Creator.
   2a. WHEN a Creator reads Human_Responses of an External_Scale, THE Database SHALL return no row, because an External_Scale has no Creator; only the Service_Role reads raw Human_Responses of an External_Scale.
3. THE Anon_Role SHALL receive no Human_Response row for any Scale.
4. WHEN a Creator requests Human_Responses of a Scale owned by another Creator, THE Database SHALL return no row, for both Data_Policy values.
5. THE Database SHALL provide an aggregate RPC that returns, for a catalog-visible Scale with Data_Policy `research`, the response count and per-dimension score summaries without any individual row.
   5a. THE Database SHALL grant EXECUTE on the aggregate RPC to the Service_Role only, and SHALL revoke EXECUTE on the aggregate RPC from the public role, the Anon_Role and the Authenticated_Role.
   5b. WHEN a respondent page or a Creator page needs comparison summaries, THE Next.js server code SHALL call the aggregate RPC through the Service_Role client, and THE browser SHALL receive only the summaries returned by that server code.
   5c. THE aggregate RPC SHALL select Scales by catalog visibility and the stored Data_Policy only, with no special case for External_Scales, so that a catalog-visible External_Scale is summarized in the same way as a catalog-visible App_Built_Scale with Data_Policy `research`.
6. IF the aggregate RPC receives the id of a Scale that is not catalog-visible or whose Data_Policy is `private`, THEN THE aggregate RPC SHALL return no summary data.
7. THE aggregate RPC SHALL take the minimum respondent count for returning comparison summaries as a parameter, which the Next.js server code reads from `feedback_tiers.tier2_min` in `app-config/psychometric-procedure.yaml`, and THE aggregate RPC SHALL contain no threshold number.
   7a. IF the minimum respondent count parameter is null, THEN THE aggregate RPC SHALL return an error that names the missing parameter.
   7b. IF the response count of the Scale is below the minimum respondent count parameter, THEN THE aggregate RPC SHALL return the response count and no per-dimension score summaries.
8. WHEN the Data_Policy of a published Scale is changed, THE Database SHALL reject the change.

### Requirement 10: Simulated data stored apart from human data

**User Story:** As the owner, I want simulated data kept in separate tables, so that it can never be counted, scored or shown as human data (FR-RESP-4).

#### Acceptance Criteria

1. THE Database SHALL store personas, simulated answers and CFA rehearsal results in tables that are separate from the Human_Responses table.
2. THE Database SHALL define no foreign key, view, union or trigger that joins Simulated_Data tables to the Human_Responses table or to the response count.
3. THE Database SHALL grant the Anon_Role no privilege on Simulated_Data tables.
4. WHEN a Creator reads Simulated_Data, THE Database SHALL return only rows linked to a Pipeline_Run owned by that Creator.
5. THE Database SHALL accept writes to Simulated_Data tables only from the Service_Role.
6. THE Database SHALL store on each CFA rehearsal result the label text "technical rehearsal (smoke test) — not validation", read from `app-config/copy-text.yaml` by application code, and the config hash of the run.
7. THE Database SHALL store the latent-trait parameters and sampling seed used for each persona set, so that the planted structure is known (FR-SIM-2).
8. THE Submit_Response_RPC and the aggregate RPC SHALL read no Simulated_Data table.
9. THE Database SHALL contain no column that stores a simulated response as a Human_Response, a norm, or a comparison value.

### Requirement 11: Pipeline traceability tables

**User Story:** As the owner, I want every pipeline decision persisted, so that reports can cite models, prompts, thresholds and dropped items (NFR-1, FR-REP-2), and so that interrupted runs can resume.

#### Acceptance Criteria

1. THE Database SHALL store each Pipeline_Run with the owning Creator id, the Scale id once created, the status, the current stage, the Creator_Role chosen for the request, the creation, start and finish timestamps, and a resume state value.
2. THE Pipeline_Run status SHALL take the values `queued`, `running`, `awaiting_input`, `succeeded`, `failed` and `cancelled`.
3. THE Database SHALL store each Pipeline_Run with its Config_Snapshot: the SHA-256 hash of each config file and the config values used.
4. THE Database SHALL store each Stage_Result with the Pipeline_Run id, the stage name, the status, the attempt number, the start and finish timestamps, the prompt version identifier, the model id and version, temperature and sampling parameters, the metrics, the output reference and an error message when the stage failed.
5. THE Database SHALL store each decision made by an agent without asking, with the Pipeline_Run id, the stage, the rationale, and the timestamp (FR-ASK-3).
6. THE Database SHALL store each Dropped_Item_Record with the Pipeline_Run id, the item text or id, the stage, the reason, the metric values, the threshold value and the config hash (FR-REP-1).
7. THE Database SHALL store each Interrupt_Record with the Pipeline_Run id, the stage, the target Creator role, the question, the options, the answer, the creation timestamp and the answer timestamp (FR-ASK).
8. WHEN a Pipeline_Run has a pending Interrupt_Record, THE Database SHALL hold the Pipeline_Run status `awaiting_input` and the resume state needed to continue after the Creator answers.
9. WHEN a Creator reads Pipeline_Runs, Stage_Results, decisions, Dropped_Item_Records and Interrupt_Records, THE Database SHALL return only rows of Pipeline_Runs owned by that Creator.
10. WHEN a Creator answers an Interrupt_Record of an owned Pipeline_Run, THE Database SHALL accept only the answer fields, and only while the Interrupt_Record is unanswered.
11. THE Database SHALL accept all other writes to the traceability tables only from the Service_Role.
12. THE Database SHALL store the human edits of items made by a Creator, with the item id, the edit type, the previous text, the new text and a timestamp, and SHALL label each item of a Scale as AI-written or human-edited (FR-REV-2, FR-REP-3).
13. THE traceability tables SHALL use general column sets and a JSON column for stage-specific metrics, so that later agent specs extend the tables through new Migrations without changing existing columns.
14. THE Database SHALL store the Pipeline_Run reference on the Scale so that the full pipeline log is available for the report.

### Requirement 12: Seed mechanism

**User Story:** As the owner, I want a defined way to load catalog scales later, so that the schema is ready without any scale content invented in this spec.

#### Acceptance Criteria

1. THE repository SHALL contain `supabase/seed.sql`, which `supabase db reset` runs after the Migrations.
2. THE `supabase/seed.sql` SHALL contain no Scale row, no item text, no DOI, no citation and no license claim.
3. THE `supabase/README.md` SHALL document how the separate seed catalog task adds External_Scale rows, including the rule that each row needs a verified source and a verification note.
4. THE `supabase/README.md` SHALL state that an External_Scale with license status `closed` or `unknown` is stored with citation fields only and with no items.
5. THE specification, the Migrations and the Test_Suite SHALL contain no DOI, citation, license claim or scale item text that refers to a real published scale.
6. THE Test_Suite SHALL use only Synthetic_Fixtures and SHALL create them inside a transaction that rolls back.

### Requirement 13: Keep-alive RPC

**User Story:** As the owner, I want a trivial RPC for a scheduled call, so that the free cloud project does not pause after a week of inactivity.

#### Acceptance Criteria

1. THE Database SHALL provide Ping_RPC that executes no write and returns a fixed small value.
2. THE Ping_RPC SHALL be executable by the Anon_Role and the Authenticated_Role.
3. THE Ping_RPC SHALL read no row of any application table and SHALL return no application data.
4. THE `supabase/README.md` SHALL document the exact HTTP call to Ping_RPC using `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as environment variables, with the Publishable_Key sent in the `apikey` header, and the recommended call interval of less than 7 days.
5. THE `supabase/README.md` SHALL state that the scheduled call runs on the owner's VPS and that this spec creates no scheduler.

### Requirement 14: Environment variables and application connection

**User Story:** As a developer, I want the Supabase connection configured through environment variables, so that no key is committed and the Secret_Key stays on the server.

#### Acceptance Criteria

1. THE `.env.example` file SHALL list exactly the Supabase variables `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`, each with a placeholder value only.
   1a. THE `.env.example` placeholders SHALL show the value formats `sb_publishable_...` for `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `sb_secret_...` for `SUPABASE_SECRET_KEY` without a real key.
   1b. THE repository SHALL reference no legacy key variable `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in code, configuration or documentation, except in a statement that these variables are replaced.
2. THE repository SHALL contain no real value of `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_SECRET_KEY`, and SHALL contain no public-prefixed variable (name starting with `NEXT_PUBLIC`) that holds the Secret_Key.
   2a. THE repository SHALL contain no committed Secret_Key value, detected as a string that starts with the Secret_Key prefix of 1a followed by key characters.
3. THE `SUPABASE_SECRET_KEY` SHALL be read only by server-side code and by the pipeline worker.
4. THE browser client, the server-side client factories and the pipeline worker SHALL read the project URL from `NEXT_PUBLIC_SUPABASE_URL`, the Publishable_Key from `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and, for server-side code and the pipeline worker only, the Secret_Key from `SUPABASE_SECRET_KEY`, so that one variable name holds each value; the Publishable_Key is a public value and RLS, privileges and `SECURITY DEFINER` RPCs protect the data.
   4a. THE browser client SHALL use the Publishable_Key only, for Creator authentication and for reads permitted by RLS to the Anon_Role and the Authenticated_Role.
   4b. THE Service_Role client SHALL authenticate with the Secret_Key, so that its requests run as the Service_Role.
5. THE `supabase/README.md` SHALL document where the local values of the Publishable_Key and the Secret_Key appear (the `supabase start` output) and where the cloud values appear (the API keys page of the project settings), without containing any value.
6. IF `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or, for a Service_Role client factory, `SUPABASE_SECRET_KEY` is missing at startup of a server-side client factory, THEN THE client factory SHALL throw an error naming the missing variable.
7. THE tasks of this spec that create the client factory SHALL start only after the Next.js scaffold from the `config-structure` spec exists.

### Requirement 15: Privileges and function safety

**User Story:** As the owner, I want least privilege on every table and function, so that RLS cannot be bypassed by default grants.

#### Acceptance Criteria

1. THE Database SHALL enable RLS on every table in the `public` schema.
2. THE Database SHALL revoke default privileges on tables, sequences and functions in the `public` schema from the public, Anon_Role and Authenticated_Role, and grant back only the privileges required by Requirements 4 to 13.
3. THE Database SHALL define every `SECURITY DEFINER` function with a fixed `search_path` that excludes writable schemas, with schema-qualified object references.
4. THE Database SHALL use parameterized values in every function and SHALL build no SQL by string concatenation of caller input.
5. THE Database SHALL grant EXECUTE on each function only to the roles named in Requirements 5, 6, 7, 9 and 13: the Catalog_RPCs, Resolve_Share_Link_RPC, Submit_Response_RPC and Ping_RPC to the Anon_Role and the Authenticated_Role, and the aggregate RPC to the Service_Role only, with EXECUTE revoked from the public role on every function.
6. THE Database SHALL expose no Service_Role-only table to the Anon_Role or Authenticated_Role beyond the policies stated in Requirements 10 and 11.
7. THE Database SHALL classify a write in every check and policy as a Creator_Write only when the current database user is the Authenticated_Role, and as an Anonymous_Write only when the current database user is the Anon_Role.
   7a. WHEN a write runs inside a `SECURITY DEFINER` function or trigger function, where the current database user is the function owner, THE Database SHALL treat the write as neither a Creator_Write nor an Anonymous_Write.

### Requirement 16: Tests

**User Story:** As a developer, I want automated database tests as each role, so that every privacy rule is proven.

#### Acceptance Criteria

1. THE Test_Suite SHALL use pgTAP and SHALL run with `supabase test db`, with test files in `supabase/tests/database/`.
2. THE Test_Suite SHALL run on the local stack only and SHALL NOT connect to the cloud project.
3. THE Test_Suite SHALL run each case as the Anon_Role, as Creator A, as Creator B who owns a different Scale, or as the Service_Role, as stated in each criterion below.
4. THE Test_Suite SHALL verify that a Migration run on an empty Database succeeds and that the expected tables, indexes, triggers, functions and RLS flags exist.
5. THE Test_Suite SHALL verify as the Anon_Role that a direct INSERT into Human_Responses fails, that a direct SELECT on Share_Links fails, and that a direct SELECT on the scales table fails with a permission error, so that no Scale with Data_Policy `private` is returned.
6. THE Test_Suite SHALL verify that Submit_Response_RPC rejects an unknown, inactive, expired and exhausted token, and a draft Scale, with the same error.
7. THE Test_Suite SHALL verify that Submit_Response_RPC rejects missing answers, an unknown item id and an out-of-range value, and stores no row in each case.
   7a. THE Test_Suite SHALL verify that Submit_Response_RPC rejects a submission that omits the answer to one Item, a submission that gives a null answer to one Item, and an empty answers object, and that each rejection stores no Human_Response and leaves `use_count` and the response count unchanged.
8. THE Test_Suite SHALL verify that the stored Data_Policy equals the Scale Data_Policy when the caller passes a conflicting value inside the answers object.
9. THE Test_Suite SHALL verify that the stored dimension scores equal scores computed independently in the test from the same answers.
   9a. THE Test_Suite SHALL verify, on a Synthetic_Fixture Scale with at least two dimensions and an unequal number of Items per dimension, that each stored Dimension_Score equals the arithmetic mean of the answers to the Items of that dimension.
   9b. THE Test_Suite SHALL verify, on a Synthetic_Fixture External_Scale with license status `open` and at least one Reverse_Keyed_Item, that the scored value of each Reverse_Keyed_Item equals `min_option + max_option - answer` within the stored Dimension_Score, for answers at `min_option`, at `max_option` and between them.
   9c. THE Test_Suite SHALL verify, on a Synthetic_Fixture Scale whose response format does not start at 1, that reverse-scoring uses the Response_Option_Range of the Item and not a fixed constant.
   9d. THE Test_Suite SHALL verify that the stored answers equal the submitted answers before reverse-scoring.
   9e. THE Test_Suite SHALL verify that an Item inserted without a `reverse_keyed` value is stored with `reverse_keyed` equal to `false`.
   9f. THE Test_Suite SHALL verify that the Database rejects an App_Built_Scale with an Item whose `reverse_keyed` is `true`, and accepts an External_Scale with license status `open` with such an Item.
10. THE Test_Suite SHALL verify as the Anon_Role that a successful submission increases the response count by exactly 1, and that `use_count` increases by exactly 1.
    10a. THE Test_Suite SHALL verify as Creator A that a successful submission through Submit_Response_RPC increases the response count of the Scale by exactly 1 (Requirement 8.2a).
11. THE Test_Suite SHALL verify that `max_uses` is never exceeded across sequential submissions at the boundary.
12. THE Test_Suite SHALL verify that Resolve_Share_Link_RPC returns the columns of Requirement 6 for a valid token and the same empty result for each invalid case.
13. THE Test_Suite SHALL verify as the Anon_Role that the catalog lists a published research Scale and a published External_Scale, and does not list a published private Scale, a draft Scale or an archived Scale.
    13a. THE Test_Suite SHALL verify as the Anon_Role that the catalog listing returns the Catalog_Link token of a catalog Scale and returns no token of a Creator_Share_Link.
    13b. THE Test_Suite SHALL verify as the Anon_Role that a direct SELECT of the Creator id column and a direct SELECT of the construct framework column from the scales table each fail with a permission error.
    13c. THE Test_Suite SHALL verify as Creator A that a direct SELECT on the scales table returns no published research Scale of Creator B and no External_Scale, and that a Catalog_RPC returns both.
14. THE Test_Suite SHALL verify that a private Scale is reachable through its Share_Link only.
    14a. THE Test_Suite SHALL verify as Creator A that an insert, an update and a delete of a Catalog_Link are each rejected, including for a Catalog_Link of a Scale owned by Creator A, and that a change of the Share_Link_Purpose of an owned Creator_Share_Link is rejected.
    14b. THE Test_Suite SHALL verify as Creator A that a Share_Link inserted on an owned Scale without a Share_Link_Purpose is stored with Share_Link_Purpose `share`.
    14c. THE Test_Suite SHALL verify as the Service_Role that an insert of a second Catalog_Link for a Scale that already has one is rejected.
    14d. THE Test_Suite SHALL verify as the Service_Role that an insert of a Catalog_Link with a non-null `expires_at`, with a non-null `max_uses`, or with `active` set to `false` is rejected in each case.
    14e. THE Test_Suite SHALL verify as the Service_Role that an insert of a Catalog_Link for a Scale with Data_Policy `private` is rejected, and that an insert of a Catalog_Link for an External_Scale with license status `unknown` and no items is rejected.
    14f. THE Test_Suite SHALL verify as the Service_Role that an update of a Scale that has a Catalog_Link to Data_Policy `private` is rejected.
    14g. THE Test_Suite SHALL verify as the Anon_Role that Resolve_Share_Link_RPC returns the columns of Requirement 6 and Submit_Response_RPC accepts a complete submission through the Catalog_Link of a published External_Scale with license status `open`, and through the Catalog_Link of a published App_Built_Scale with Data_Policy `research`.
    14h. THE Test_Suite SHALL verify as the Anon_Role that each accepted submission of 14g stores a Human_Response with Data_Policy `research`, increases the response count of the Scale by exactly 1 and increases `use_count` of the Catalog_Link by exactly 1.
    14i. THE Test_Suite SHALL verify as Creator A that publishing an owned App_Built_Scale with Data_Policy `research` and a non-empty items list results in exactly one Catalog_Link for that Scale (Requirement 6.1l).
15. THE Test_Suite SHALL verify that a Scale with the field that hides results from Respondents set to `true` returns no dimension scores from Submit_Response_RPC, and that the Database rejects `true` for a `research` Scale.
16. THE Test_Suite SHALL verify as Creator A that Human_Responses, Share_Links, Pipeline_Runs and Simulated_Data of Creator B return no row, and that Creator A cannot update the Validity_Tier, the response count or the Data_Policy of a published Scale.
    16a. THE Test_Suite SHALL verify as Creator A that an update of the Validity_Tier of an owned draft Scale is rejected, and that an insert of a Scale with a non-default Validity_Tier is rejected.
    16b. THE Test_Suite SHALL verify as Creator A that an update of the response count of an owned draft Scale is rejected, and that an insert of a Scale with a non-default response count is rejected.
    16c. THE Test_Suite SHALL verify as the Service_Role that an update of the Validity_Tier of an App_Built_Scale to a value from 0 to 5 succeeds.
    16d. THE Test_Suite SHALL verify as Creator A that an update of the items, an update of the dimensions and an update of the response format of an owned published Scale are each rejected.
    16e. THE Test_Suite SHALL verify as Creator A that an update of the field that hides results from Respondents of an owned published Scale with Data_Policy `private` is rejected.
    16f. THE Test_Suite SHALL verify as Creator A that a Status_Transition of an owned Scale from `published` to `draft`, from `archived` to `published` and from `archived` to `draft` is rejected in each case.
    16g. THE Test_Suite SHALL verify as Creator A that a Status_Transition of an owned Scale from `published` to `archived` and from `draft` to `archived` is accepted.
    16h. THE Test_Suite SHALL verify as Creator A that a delete of an owned draft Scale and a delete of an owned published Scale are each rejected, and that both Scale rows remain.
    16i. THE Test_Suite SHALL verify as the Service_Role that a delete of a Scale with no Human_Responses is accepted, that the Share_Links of that Scale are removed, and that a Pipeline_Run that referenced that Scale remains with a null Scale id.
    16j. THE Test_Suite SHALL verify that an insert or update of an App_Built_Scale with Creator_Role `business` and Data_Policy `research` is rejected.
    16k. THE Test_Suite SHALL verify that an insert or update of an App_Built_Scale with Creator_Role `scientist` and Data_Policy `private` is rejected.
    16l. THE Test_Suite SHALL verify as Creator A that a change of the profile role of Creator A leaves the Creator_Role and the Data_Policy of every existing Scale of Creator A unchanged.
    16m. THE Test_Suite SHALL verify that an update of the Creator_Role of a published App_Built_Scale is rejected, as Creator A and as the Service_Role.
    16n. THE Test_Suite SHALL verify that an App_Built_Scale with a non-null Data_Policy and a null Creator_Role is rejected, and that a draft App_Built_Scale with a null Data_Policy is accepted.
    16o. THE Test_Suite SHALL verify as the Service_Role that a delete of a Scale that has one Human_Response is rejected, and that the Scale row and the Human_Response remain.
    16p. THE Test_Suite SHALL verify as Creator A that an insert of a Scale with status `published` and an insert of a Scale with status `archived` are each rejected, and that an insert with status `draft` is accepted.
17. THE Test_Suite SHALL verify as Creator A that the owned Pipeline_Run, Stage_Results, Dropped_Item_Records and Interrupt_Records are readable, that an unanswered Interrupt_Record accepts an answer, and that an answered one rejects a second answer.
18. THE Test_Suite SHALL verify that Simulated_Data inserted by the Service_Role changes no response count and appears in no Human_Response query, no aggregate RPC result and no catalog result.
    18a. THE Test_Suite SHALL verify that a call to the aggregate RPC as the Anon_Role fails with a permission error.
    18b. THE Test_Suite SHALL verify that a call to the aggregate RPC as Creator A and as Creator B fails with a permission error, including for a Scale owned by the caller.
    18c. THE Test_Suite SHALL verify that a call to the aggregate RPC as the Service_Role succeeds for a catalog-visible research Scale, returns no summary data for a private Scale, and returns an error when the minimum respondent count parameter is null.
19. THE Test_Suite SHALL verify that an External_Scale with license status other than `open` rejects a non-empty items list, and that a new External_Scale defaults to license status `unknown`.
    19a. THE Test_Suite SHALL verify as the Service_Role that an insert of an External_Scale with Data_Policy `private` is rejected, and that an update of an existing External_Scale to Data_Policy `private` is rejected.
    19b. THE Test_Suite SHALL verify as the Service_Role that an update of an existing External_Scale to a null Data_Policy is rejected, and that an insert of an External_Scale with an explicit null Data_Policy stores `research` (Requirement 2.7c).
    19c. THE Test_Suite SHALL verify that an External_Scale inserted without a Data_Policy value is stored with Data_Policy `research`.
    19d. THE Test_Suite SHALL verify as the Anon_Role that an accepted submission to a published External_Scale with license status `open` stores a Human_Response with Data_Policy `research`.
    19e. THE Test_Suite SHALL verify as Creator A that Human_Responses of an External_Scale return no row.
    19f. THE Test_Suite SHALL verify that an App_Built_Scale inserted without a Data_Policy value is stored with a null Data_Policy.
    19g. THE Test_Suite SHALL verify as Creator A that an insert of a Scale with source type `external` is rejected.
    19h. THE Test_Suite SHALL verify, as Creator A on an owned draft Scale and as the Service_Role on an App_Built_Scale and on an External_Scale, that an update of the source type is rejected in each case.
    19i. THE Test_Suite SHALL verify as the Service_Role that an insert and an update of an External_Scale with a non-null Creator id, with a non-null Creator_Role or with a non-null Validity_Tier are rejected in each case.
20. THE Test_Suite SHALL verify that a direct insert or update of a profile with role `respondent` is rejected.
    20a. THE Test_Suite SHALL verify that creating an auth user with signup metadata role `scientist` creates a profile with role `scientist`.
    20b. THE Test_Suite SHALL verify that creating an auth user with no signup metadata role creates a profile with a null role.
    20c. THE Test_Suite SHALL verify that creating an auth user with signup metadata role `respondent`, and with another value outside `scientist` and `business`, succeeds and creates a profile with a null role in each case.
21. THE Test_Suite SHALL verify as the Anon_Role that Ping_RPC succeeds and returns no application data.
22. THE Test_Suite SHALL verify that every table in the `public` schema has RLS enabled, and that every `SECURITY DEFINER` function has a fixed `search_path`.
23. THE Test_Suite SHALL verify that `supabase/seed.sql` inserts no Scale row after `supabase db reset`.

### Requirement 17: Documentation

**User Story:** As the owner, I want a README for the database layer, so that I can set up, apply and test it without help.

#### Acceptance Criteria

1. THE `supabase/README.md` SHALL document the local setup with `supabase start`, resetting the Database, running `supabase test db`, and linking and applying Migrations to the cloud project.
2. THE `supabase/README.md` SHALL document each RPC (Submit_Response_RPC, Resolve_Share_Link_RPC, the aggregate RPC, the Catalog_RPCs, Ping_RPC), its caller roles, its inputs and its error behavior.
3. THE `supabase/README.md` SHALL document the privacy model: which role reads which table, and why Business data stays private.
4. THE `supabase/README.md` SHALL document the free-plan limits relevant to the project, with a link to the official Supabase documentation, and the pause-after-inactivity behavior.
5. THE `supabase/README.md` SHALL document the environment variables of Requirement 14.

### Requirement 18: Steering file update after design approval

**User Story:** As the owner, I want the database steering file to match the approved design, so that later specs follow the corrected schema.

#### Acceptance Criteria

1. WHEN the owner approves the design document of this spec, THE steering file `.kiro/steering/04-database-schema.md` SHALL be updated to the cloud hosting model, the RPC-based submission, the share-link resolution, the RLS policies and privileges, and the traceability and simulation tables of the approved design, before any implementation task runs.
2. THE updated steering file SHALL reference `supabase/migrations/` and SHALL NOT duplicate full SQL bodies that exist in the Migrations.
3. THE updated steering file SHALL contain no DOI, citation, license claim or scale item text.
4. THE requirements phase and the design phase of this spec SHALL leave the steering file `.kiro/steering/04-database-schema.md` unchanged until the owner approves the design.
5. WHEN a later implementation task changes the schema in a way that contradicts the steering file `.kiro/steering/04-database-schema.md`, THE same task SHALL update the steering file.

## Owner Decisions Still Open

- **Decided values in `app-config/psychometric-procedure.yaml`:** `target_items_per_dimension = 5`, `content_panel.min_items_per_dimension = 3` and `feedback_tiers.tier3_min = 1000` (norms minimum). The SQL reads none of them.
- **Feedback tier 2 minimum (`feedback_tiers.tier2_min`)**, **panel thresholds**, **loop bounds** and **simulation parameters:** these remain `null` in `app-config/psychometric-procedure.yaml`, and the SQL reads none of them.
- **PRD §14 #6 (consent text), #8 (respondent identification):** #8 is resolved for this schema as "no identity stored". Consent text is stored in `app-config/copy-text.yaml`, not in the Database.
- **Seed catalog content:** a separate task with verified sources.
- **Resolved in the design:** the items formerly listed here as "for design" are decided in `design.md`: Catalog_Link creation by a `SECURITY DEFINER` trigger (Requirements 6.1j, 6.1k, 6.1l), a partial unique index for at most one Catalog_Link per Scale (6.1e), the `catalog_list` and `catalog_scale` `SECURITY DEFINER` functions as Catalog_RPCs (5.1a, 5.3, 6.2), null-safe CHECK forms (2.6a to 2.6c, 2.7a), and a Validity_Tier column default of null with a BEFORE INSERT coercion to 0 for App_Built_Scales (2.7f, 3.4a).
- **Flagged judgment calls (owner may override):** `draft` → `archived` is allowed as a forward move (the PRD is silent); Frozen_Fields stay frozen while a Scale is `archived`, not only while `published`; the Frozen_Fields freeze binds Creators only, while the Status_Transition rule and the Creator_Role freeze bind every database role, including the Service_Role; a non-null Data_Policy with a null Creator_Role is rejected (Requirement 2.6c).
