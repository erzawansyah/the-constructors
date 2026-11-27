# Design Document

## Overview

This design turns the approved requirements into a concrete PostgreSQL schema for The Constructors on **Supabase Cloud (free plan)**, with local development through the Supabase CLI. It covers tables, Row-Level Security (RLS), privileges, `SECURITY DEFINER` RPCs, triggers, a seed mechanism, environment-variable wiring for the new Supabase API keys, a pgTAP test plan, and documentation.

The design is driven by `.kiro/specs/supabase-schema/requirements.md` (the source of truth, including its Owner decisions and Owner Decisions Still Open sections) and by `notes/PRD.md` (FR-CAT, FR-RESP, FR-SIM, FR-REP, FR-REV, FR-ASK, NFR-1, NFR-6, the validity ladder §8). It supersedes the draft `.kiro/specs/02-setup-supabase-schema.md` and corrects the problems listed in the requirements Introduction.

### Design goals

1. **The database is the trust boundary.** The project URL and publishable key are public values ([Supabase: API keys](https://supabase.com/docs/guides/api/api-keys)). RLS, table privileges and `SECURITY DEFINER` RPCs — not key secrecy — protect the data. The only secret is `SUPABASE_SECRET_KEY`, used only on the server and by the pipeline worker.
2. **Respondents are anonymous.** No respondent identity is stored on any row, for any data policy.
3. **Private business data never leaks into research.** Data policy is copied from the scale by the server, never trusted from a caller.
4. **Config holds every threshold.** No numeric psychometric threshold, loop bound or feedback-tier number appears in any migration, function or policy. The minimum respondent count is passed in as a parameter by Next.js server code that reads it from `app-config/psychometric-procedure.yaml`.
5. **Simulated data is physically separate** from human data and can never be counted, scored or shown as human data.

### Binding owner design decisions recorded for this design

- **D-OWN-3** Simulated-data tables live in schema `public` with a `sim_` prefix: `sim_personas`, `sim_responses`, `sim_cfa_rehearsals`. Items are a JSONB array on `scales` (no separate items table). One response format per scale, stored as a structured JSONB column on `scales` (not per item); `min_option` / `max_option` for reverse scoring come from that scale-level format.
- **D-OWN-4** Creators write through RLS (plain `authenticated` INSERT/UPDATE on `scales`, share links, profiles and the pipeline tables the requirements allow). Triggers that write traceability rows (item-edit history) or create the Catalog_Link on publish (Req 6.1j) are `SECURITY DEFINER` with `set search_path = ''` and schema-qualified references. This resolves the requirements' flagged question 5: a Creator publishes by updating `status` `draft` → `published` through RLS; a `SECURITY DEFINER` `AFTER UPDATE` trigger creates the Catalog_Link when the scale becomes catalog-visible (see "Reconciling Publishing_Process" below).
- **D-OWN-5** `anon` has **no** SELECT privilege on `scales`; it reads the catalog only through the `SECURITY DEFINER` catalog functions, which return only the Req 5.3 columns (including the Catalog_Link token) and never touch `share_links` through a caller grant. A Creator reads its own full rows directly from `scales` through RLS (`creator_id = auth.uid()`), so the design defines no view for Creator reads.
- **D-OWN-ROLE** Every trigger and insert/update check classifies a write by `current_user`, never by `auth.role()`. `auth.role()` reads the JWT claim, which stays `authenticated` even inside `SECURITY DEFINER` code (so a definer Catalog_Link insert on a Creator publish, or the definer `response_count` update from the `human_responses` trigger, would be misread as a Creator write). With `current_user`: an `authenticated` request has `current_user = 'authenticated'`, an `anon` request `current_user = 'anon'`, a `service_role` request `current_user = 'service_role'`, and code inside a `SECURITY DEFINER` function runs as the function owner (`postgres`), which is neither a Creator write nor an anonymous write (Req 15.7, 15.7a). This is applied in `enforce_scale_lifecycle`, the `share_links` guard, and every insert/update check.
  - **Check triggers are `SECURITY INVOKER`.** The `current_user` test only works if the function that performs it runs as the caller. If a check trigger function were `SECURITY DEFINER`, `current_user` inside it would always be the function owner, so every Creator write would be misclassified as a definer write and would pass. Therefore the trigger functions that classify writes (`enforce_scale_lifecycle`, the `BEFORE INSERT` checks and normalization on `scales`, the item-integrity validation on `scales`, and the `share_links` guard) are `SECURITY INVOKER` (the Postgres default). They still set `set search_path = ''` and use schema-qualified references.
  - **Only triggers that perform privileged writes are `SECURITY DEFINER`:** `maintain_response_count`, `create_catalog_link`, `track_item_edits` (item-edit history) and `handle_new_user`. Each has `set search_path = ''` and is owned by `postgres`. None of them classifies the caller by `current_user`, because inside them `current_user` is the owner.

### What this design does not decide

It does not decide any PRD §14 open question and sets no threshold value. All previously open design-level choices (scale-delete behavior, whether a new draft records the scale it replaces, the lifecycle role-check mechanism) are now decided per the owner's review and recorded below.

## Architecture

### Deployment topology

```mermaid
flowchart TB
  subgraph Browser["Browser (public)"]
    BC["supabase-js client<br/>NEXT_PUBLIC_SUPABASE_URL<br/>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]
  end
  subgraph Next["Next.js app"]
    SRV["Server routes / Server Actions"]
    WORK["Pipeline worker (background)"]
  end
  subgraph SB["Supabase Cloud project (free plan)"]
    PG[("PostgreSQL + RLS")]
    REST["Data API (PostgREST)"]
    AUTH["Supabase Auth"]
  end
  BC -->|"anon / authenticated role"| REST
  SRV -->|"SUPABASE_SECRET_KEY → service_role"| REST
  WORK -->|"SUPABASE_SECRET_KEY → service_role"| REST
  REST --> PG
  AUTH --> PG
  VPS["Owner VPS cron"] -->|"curl ping() with publishable key"| REST
```

Three roles reach the database, each through a key:

| Caller                         | Key                                               | Postgres role   | Reaches                                                                                                                    |
| ------------------------------ | ------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Browser, no session            | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`            | `anon`          | Catalog via `catalog_list`/`catalog_scale`, `resolve_share_link`, `submit_response`, `ping` (no direct SELECT on `scales`) |
| Browser, Creator signed in     | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + user JWT | `authenticated` | Own scales/links/profile/pipeline rows per RLS, plus everything `anon` can do                                              |
| Server route / pipeline worker | `SUPABASE_SECRET_KEY`                             | `service_role`  | Everything (BYPASSRLS); only caller of the aggregate RPC                                                                   |

Key → role mapping is from the Supabase docs: a publishable key with no signed-in user resolves to `anon`, with a signed-in user to `authenticated`, and a secret key to `service_role`, which carries `BYPASSRLS` ([Supabase: API keys — Postgres roles and RLS](https://supabase.com/docs/guides/api/api-keys)). Publishable and secret keys are short opaque strings (not JWTs) and are sent on the `apikey` header. Content was rephrased for compliance with licensing restrictions.

### Supabase CLI and keys (verified against current docs)

- `supabase start` prints a local publishable key and a local secret key under **Authentication Keys**; `supabase status` prints them again while the stack runs ([Supabase: API keys — Local stack](https://supabase.com/docs/guides/api/api-keys)). The local keys are unrelated to the hosted project's keys.
- The new publishable/secret keys work with `@supabase/supabase-js` via `createClient(url, key)` — the browser client takes the publishable key, the server/admin client takes the secret key ([Supabase: API keys — Find and use your keys](https://supabase.com/docs/guides/api/api-keys)).
- The secret key is blocked in a browser (HTTP 401 on a browser `User-Agent`), which is an extra reason it is server-only.
- Legacy `anon` / `service_role` JWT keys still exist alongside the new keys and are not revoked automatically; this project standardizes on the new keys only and references the legacy variables solely to state they are replaced (Req 14.1b).

Sources above are Supabase's own documentation; content was rephrased for compliance with licensing restrictions.

### Migration and environment model

- The schema is defined only by migrations in `supabase/migrations/`, named `YYYYMMDDHHMMSS_description.sql` (Req 1.1).
- Local: `supabase start` then `supabase db reset` applies all migrations and then runs `supabase/seed.sql` (Req 1.2, 12.1).
- Cloud: `supabase link --project-ref <ref>` once, then `supabase db push` applies pending migrations to the linked project (Req 1.3). `supabase/README.md` documents linking, pushing, and the rule that an applied migration is never edited — schema changes go in a new migration (Req 1.4).
- Migrations contain no secret, password, API key, project ref (Req 1.5), no self-hosted Docker Compose service reference (Req 1.6), and no numeric threshold/loop bound/feedback-tier number (Req 1.7).

### Free-plan keep-alive

A free project pauses after about a week of too little database activity ([Supabase: Project Pausing](https://supabase.com/docs/guides/platform/free-project-pausing)). `ping()` exists so the owner's VPS cron can make a cheap daily request; this spec creates no scheduler (Req 13.5). Content was rephrased for compliance with licensing restrictions.

### Component map

```mermaid
flowchart LR
  subgraph Tables
    T1[scales]
    T2[user_profiles]
    T3[human_responses]
    T4[share_links]
    T5[pipeline_runs]
    T6[stage_results]
    T7[agent_decisions]
    T8[dropped_items]
    T9[interrupts]
    T10[item_edits]
    T11[sim_personas]
    T12[sim_responses]
    T13[sim_cfa_rehearsals]
  end
  subgraph RPCs
    R1[catalog_list / catalog_scale<br/>SECURITY DEFINER]
    R2[resolve_share_link<br/>SECURITY DEFINER]
    R3[submit_response<br/>SECURITY DEFINER]
    R4[response_summary<br/>SECURITY DEFINER, service_role only]
    R5[ping<br/>SECURITY INVOKER]
  end
  subgraph Triggers
    G1[set_updated_at<br/>SECURITY INVOKER]
    G2[enforce_scale_lifecycle BEFORE UPDATE<br/>SECURITY INVOKER check]
    G2a[scales BEFORE INSERT checks + item validation<br/>SECURITY INVOKER check]
    G2b[share_links guard BEFORE INSERT/UPDATE<br/>SECURITY INVOKER check]
    G3[create_catalog_link AFTER UPDATE/INSERT<br/>SECURITY DEFINER write]
    G4[track_item_edits<br/>SECURITY DEFINER write]
    G5[handle_new_user AFTER INSERT on auth.users<br/>SECURITY DEFINER write]
    G6[maintain_response_count AFTER INSERT/DELETE on human_responses<br/>SECURITY DEFINER write]
  end
  R3 --> T3
  R3 --> T4
  G3 --> T4
  G4 --> T10
  G5 --> T2
  G6 --> T1
```

Trigger security mode: the check triggers (G2, G2a, G2b) are `SECURITY INVOKER` so that `current_user` is the real caller role (D-OWN-ROLE); `set_updated_at` (G1) is also `SECURITY INVOKER` because it needs no privilege. Only the triggers that perform privileged writes (G3, G4, G5, G6) are `SECURITY DEFINER`. Every trigger function sets `search_path = ''`.

### Reconciling Publishing_Process (resolves flagged question 5)

The glossary defines **Publishing_Process** as "the server-side code path, running as the Service_Role, that sets an App_Built_Scale to status `published`." This design refines that without weakening any requirement:

- A Creator sets `status` from `draft` to `published` through a normal `authenticated` UPDATE allowed by RLS, having confirmed the data policy in the Next.js publish UI (Req 2.6g, FR-REV-3). The server does not need the Service_Role merely to flip the status.
- The side effect that must run with elevated privileges — creating exactly one Catalog_Link (Req 6.1j), which the Creator may not write (Req 6.4a) — is performed by a `SECURITY DEFINER` `AFTER` trigger (`create_catalog_link`) owned by a privileged role, running as its owner with `set search_path = ''`. The trigger is the mechanism; it stands in for "the Service_Role" in the glossary definition. The README states this refinement so the glossary and the implementation agree.
- The Seed_Process (Req 6.1k) is server-side Service_Role code; the same trigger fires for an External_Scale inserted/updated into a catalog-visible, takeable state, so Catalog_Link creation is uniform for both paths.

This keeps Creators on the RLS path (D-OWN-4) while guaranteeing the privileged side effect and the "at most one Catalog_Link per scale" invariant.

## Components and Interfaces

### Roles and the key→role contract

RLS policies are written for `anon` and `authenticated`. `service_role` bypasses RLS and is used only by server code and the worker. The aggregate RPC is the one function `service_role` alone may execute (Req 9.5a).

### Creator reads of own scales (D-OWN-5)

A Creator reads its own full scale rows directly from `scales` through the "Own scales read" RLS policy (`creator_id = auth.uid()`) (Req 5.6, 5.7). The design defines no view for this. A pgTAP test proves Creator A reads no row of Creator B when selecting from `scales` directly.

### Catalog exposure to `anon` (D-OWN-5, Req 5.3, 5.3a, 6.2)

`anon` must list catalog scales and receive each scale's Catalog_Link token, but must have **no** SELECT on `share_links` (Req 6.2) and must never see a Creator_Share_Link token (Req 5.3a). Two options were considered:

| Option                                                                                              | How anon gets the token                                                                              | RLS/grant on share_links                     | Verdict    |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------- |
| A security-invoker view joining `scales` and `share_links`                                          | View runs as `anon`, so `anon` would need SELECT on `share_links`                                    | Violates Req 6.2                             | Rejected   |
| **A `SECURITY DEFINER` catalog function** returning the allowed columns plus the Catalog_Link token | Function runs as its owner, reads `share_links` internally, returns only the `catalog`-purpose token | `anon` keeps zero privilege on `share_links` | **Chosen** |

Chosen: a `SECURITY DEFINER` function `catalog_list(search text default null)` (and a companion `catalog_scale(scale_id uuid)`) that returns exactly the columns of Req 5.3 — id, name, construct name, source type, citation fields, license status, dimensions, validity_tier, response_count, search vector match, and the Catalog_Link token (null when absent) — filtering to `status = 'published' AND data_policy = 'research'` and selecting only the `purpose = 'catalog'` token. It never returns a Creator_Share_Link token, pipeline log, dropped items, creator id or construct framework. It uses the full-text search index when a term is supplied (Req 5.4). `anon` and `authenticated` get EXECUTE; the public role does not. Because the function is `SECURITY DEFINER`, `anon` needs no grant on `share_links`.

### RPC interfaces

All RPCs except `ping` are `SECURITY DEFINER` with `set search_path = ''` and fully schema-qualified references (Req 15.3). EXECUTE is granted only to the named roles and revoked from `public` (Req 15.5).

#### `resolve_share_link(p_token text) returns table(...)`

- Caller roles: `anon`, `authenticated` (Req 6.9).
- Returns, for an active, unexpired, under-limit Share_Link whose scale is `published`: `scale_id`, `name`, `construct_name`, `items`, `dimension_names`, `response_format`, `data_policy`, `hide_results`, `validity_tier` (Req 6.6). Same checks and columns for a Catalog_Link and a Creator_Share_Link (Req 6.6a).
- Returns no creator id, pipeline log, dropped items, construct framework or other share-link row (Req 6.7).
- For any failing case (unknown, inactive, expired, at use limit, scale not published) returns the **same** empty result (Req 6.8).
- Does **not** increment `use_count` (Req 6.10).

```text
resolve_share_link(p_token):
  select link join scale
    where link.token = p_token
      and link.active
      and (link.expires_at is null or link.expires_at > now())
      and (link.max_uses is null or link.use_count < link.max_uses)
      and scale.status = 'published'
  if no row: return empty   -- identical for every failure reason
  return the Req 6.6 columns
```

#### `submit_response(p_token text, p_answers jsonb, p_completion_time int default null, p_user_agent text default null) returns jsonb`

- Caller roles: `anon`, `authenticated`; not `public` (Req 7.2).
- Full behavior in the Data Models "Scoring" subsection and the pseudocode below.
- Returns dimension scores when the scale does not hide results (Req 7.12); returns a confirmation without scores when it does (Req 7.13).

```text
submit_response(p_token, p_answers, p_completion_time, p_user_agent):
  -- 1. resolve + lock the link row to serialize the max_uses race (Req 7.9)
  select ... from public.share_links where token = p_token for update;
  join public.scales on scale_id;
  if link missing/inactive/expired/at max_uses OR scale.status <> 'published':
      raise generic error  -- does not reveal which condition failed (Req 7.4)

  -- 2. validate answers against the scale's items + response format
  reject if any item of the scale is missing from p_answers,
         if p_answers has an id not in the scale,
         if any value is outside the response format,
         if any answer is null (null = unanswered) (Req 7.5, 7.5a, 7.5b)
      -> on reject: store no row, leave use_count and response_count unchanged (Req 7.5c)
  ignore any data_policy / scale_id / score / user_id embedded in p_answers (Req 7.14)

  -- 3. score on the server (Req 7.7)
  for each item:
     raw = p_answers[item.id]
     scored = reverse_keyed ? (min_option + max_option - raw) : raw   (Req 7.7a, 7.7b)
  dimension_score[d] = mean(scored values of items in d)              (Req 7.7c)
  store dimension scores unrounded (Req 7.7d)

  -- 4. one transaction: insert human_response + increment use_count (Req 7.8, 8.1)
  data_policy := scale.data_policy            -- copied, never from caller (Req 7.6, 7.6a)
  insert into public.human_responses(scale_id, answers=p_answers (raw, Req 7.5e),
       dimension_scores, data_policy, completion_time, user_agent, created_at);
  update public.share_links set use_count = use_count + 1 where id = link.id;
  -- submit_response writes NO response_count; the AFTER INSERT trigger on
  -- human_responses (maintain_response_count) is the sole writer (Req 8.1a, 7.8b)

  -- 5. shaped return
  if scale.hide_results: return {status:'ok'}                         (Req 7.13)
  else: return {status:'ok', dimension_scores: ...}                   (Req 7.12)
```

Size bounds on `p_answers`, `p_completion_time` and `p_user_agent` are enforced and documented in `supabase/README.md` (Req 7.15, 15.x).

#### `response_summary(p_scale_id uuid, p_min_n int) returns jsonb` — aggregate RPC

- EXECUTE granted to `service_role` only; revoked from `public`, `anon`, `authenticated` (Req 9.5a).
- Next.js server code calls it through the Service_Role client, passing `p_min_n = feedback_tiers.tier2_min` read from `app-config/psychometric-procedure.yaml` (Req 9.5b, 9.7). The function contains no threshold number.
- Selects scales by catalog visibility and stored data policy only, no special case for External_Scales (Req 9.5c).
- If the scale is not catalog-visible or is `private`: returns no summary data (Req 9.6).
- If `p_min_n` is null: returns an error naming the missing parameter (Req 9.7a).
- If `response_count < p_min_n`: returns the response count and no per-dimension summaries (Req 9.7b).
- Reads no `sim_*` table (Req 10.8).

#### `ping() returns text` — keep-alive

- `SECURITY INVOKER` (the default), because it touches nothing that needs elevated privileges: it does no write, reads no application table, and returns a fixed small value (Req 13.1, 13.3). It is the only RPC in this design that is not `SECURITY DEFINER`. (This statement covers callable RPCs only. The check trigger functions are also `SECURITY INVOKER`, per D-OWN-ROLE.)
- EXECUTE for `anon` and `authenticated` (Req 13.2). README documents the exact `curl` using `NEXT_PUBLIC_SUPABASE_URL` and the publishable key on the `apikey` header, with a call interval under 7 days (Req 13.4).

### Supabase-js usage (informative)

```ts
// Browser client (public) — resolves to anon or authenticated
import { createClient } from "@supabase/supabase-js";
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
);

// Server/worker client (service_role) — never shipped to the browser
export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
);
```

Client factories throw at startup naming any missing variable (Req 14.6). The service-role factory additionally requires `SUPABASE_SECRET_KEY`.

## Data Models

All tables live in schema `public`, all have RLS enabled (Req 15.1), and all default table/sequence/function privileges in `public` are revoked from `public`, `anon` and `authenticated`, with only the required privileges granted back (Req 15.2). Supabase's documentation says that on existing projects new `public` objects receive default grants to `anon`, `authenticated` and `service_role`, that functions receive EXECUTE to PUBLIC through a global default that a schema-limited revoke does not remove, and that Supabase plans to make exposure opt-in, with no date given ([Supabase: Securing your API](https://supabase.com/docs/guides/api/securing-your-api)). The migrations rely on neither the current default nor the planned one. Every table and function gets an explicit `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, followed by the explicit GRANTs in the grants tables of this document, and every function gets an explicit `REVOKE EXECUTE ... FROM PUBLIC`. Content was rephrased for compliance with licensing restrictions.

### Enumerated domains

Implemented as `CHECK` constraints or named enums (implementation choice; enums preferred for stability):

- `source_type`: `app_built`, `external`
- `scale_status`: `draft`, `published`, `archived`
- `creator_role`: `scientist`, `business`
- `data_policy`: `research`, `private`
- `license_status`: `open`, `closed`, `unknown`
- `share_link_purpose`: `catalog`, `share`
- `pipeline_status`: `queued`, `running`, `awaiting_input`, `succeeded`, `failed`, `cancelled`

### `scales`

Columns (types abbreviated):

| Column                                 | Type                                          | Notes                                                                                                               |
| -------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `id`                                   | uuid PK                                       | `gen_random_uuid()`                                                                                                 |
| `created_at`, `updated_at`             | timestamptz                                   | `updated_at` maintained by trigger (Req 2.11)                                                                       |
| `name`, `construct_name`               | text not null                                 |                                                                                                                     |
| `source_type`                          | source_type not null                          | `app_built` or `external` (Req 2.1)                                                                                 |
| `status`                               | scale_status not null default `draft`         | lifecycle enforced by trigger                                                                                       |
| `items`                                | jsonb not null default `[]`                   | array of `{id, text, dimension, reverse_keyed}` (Req 2.12, D-OWN-3)                                                 |
| `dimensions`                           | jsonb not null                                | array of `{name, definition, indicators}`                                                                           |
| `response_format`                      | jsonb                                         | scale-level answer options with numeric values; defines `min_option`/`max_option` (Req 2.10, 2.16, D-OWN-3)         |
| `construct_framework`                  | jsonb                                         | full framework, never exposed to anon                                                                               |
| `creator_id`                           | uuid → `auth.users(id)`                       | null for external (Req 2.7)                                                                                         |
| `creator_role`                         | creator_role                                  | stored per request; null for external (Req 2.2b, 2.7)                                                               |
| `data_policy`                          | data_policy                                   | rules below                                                                                                         |
| `hide_results`                         | boolean not null default false                | field that hides results from respondents (Req 2.8)                                                                 |
| `validity_tier`                        | int null                                      | app_built only; null for external; column default null, BEFORE INSERT coerces null→0 for app_built (Req 3.2, below) |
| `response_count`                       | int not null default 0                        | maintained only by the `human_responses` trigger (Req 8.1a)                                                         |
| `citation`, `doi`, `verification_note` | text                                          | external only (Req 2.3)                                                                                             |
| `license_status`                       | license_status                                | external; default `unknown` (Req 2.5)                                                                               |
| `pipeline_run_id`                      | uuid → `pipeline_runs(id)` ON DELETE SET NULL | report link (Req 11.14, 2.11l)                                                                                      |
| `search_vector`                        | tsvector generated                            | generated `to_tsvector('english', …)` over `name` and `construct_name`; exact expression below (Req 2.1)            |

`search_vector` generated-column expression:

```sql
search_vector tsvector generated always as (
  to_tsvector('english', name || ' ' || construct_name)
) stored
```

Table constraints:

1. `source_type = 'external'` ⇒ non-empty `items` only if `license_status = 'open'` (Req 2.4); external defaults `license_status` to `unknown` (Req 2.5).
2. **External data policy, null-safe** (Req 2.7a, 2.7d): `CHECK (source_type <> 'external' OR data_policy IS NOT DISTINCT FROM 'research')`. `IS NOT DISTINCT FROM` treats null as unequal to `'research'`, so a null data policy on an external scale is rejected rather than passing as unknown (a bare `= 'research'` would pass on null). A `BEFORE INSERT` normalization coerces a missing or explicit-null data policy on an external scale to `'research'` (Req 2.7b, 2.7c); an UPDATE that sets it null is rejected by the CHECK (Req 2.7d).
3. **App-built role/policy match, null-safe** (Req 2.6a–2.6c): `CHECK (source_type <> 'app_built' OR data_policy IS NULL OR (creator_role = 'business' AND data_policy = 'private') OR (creator_role = 'scientist' AND data_policy = 'research'))`. This rejects business+research and scientist+private, and — because a non-null data policy forces a matching non-null creator_role — rejects a non-null data policy with a null creator_role. A draft app_built scale may hold a null data policy (Req 2.6d, 2.7e).
4. **Publish completeness** (Req 2.6, 2.6e): `CHECK (status = 'draft' OR source_type = 'external' OR (creator_id IS NOT NULL AND creator_role IS NOT NULL AND data_policy IS NOT NULL))` so a published/archived app_built scale has a creator, role and matching policy.
   4a. **External nullity** (Req 2.7, 2.7f): a single combined check guarantees an external scale carries no creator, role or tier, for every role:

```sql
CHECK (source_type <> 'external'
       OR (creator_id IS NULL AND creator_role IS NULL AND validity_tier IS NULL))
```

Combined with the `scales` INSERT policy `WITH CHECK (creator_id = auth.uid())`, a Creator (whose `auth.uid()` is non-null) cannot insert an external scale, because the external check forces `creator_id IS NULL`; this is how Req 2.7g / 2.2c are met without a separate rule. Only the Service_Role (which bypasses RLS) inserts external scales.

5. App_built may not carry a reverse-keyed item (Req 2.17); external+open may (Req 2.18). Enforced by a JSONB validation in the lifecycle/validation trigger because it ranges over the items array.
6. `hide_results = true` rejected when `data_policy = 'research'` (Req 2.9): `CHECK (NOT (hide_results AND data_policy = 'research'))`.
7. Item integrity (Req 2.12–2.15): a validation trigger checks each item has an id unique within the scale, a boolean `reverse_keyed` (defaulting false when absent, Req 2.13; non-boolean rejected, Req 2.14), and a dimension that exists in `dimensions` (Req 2.15). JSONB shape checks that range over arrays are done in a trigger function rather than a single scalar CHECK.

**Lifecycle enforcement — `enforce_scale_lifecycle` `BEFORE UPDATE` trigger** (Req 2.11a–2.11f, 2.6f, 3.4, 3.4b, 2.1a):

One `BEFORE UPDATE` trigger holds all lifecycle rules (OQ3 decided: a single trigger, not split across column privileges and policies). The trigger function is `SECURITY INVOKER` with `set search_path = ''`; it must not be `SECURITY DEFINER`, because then `current_user` inside it would always be the owner and every Creator write would pass (D-OWN-ROLE). The same applies to the `scales` `BEFORE INSERT` checks and normalization, the item-integrity validation trigger, and the `share_links` guard. It inspects `OLD`/`NEW` and classifies the write by `current_user` (D-OWN-ROLE), **never** `auth.role()`: `current_user = 'authenticated'` is a Creator write, `current_user = 'service_role'` is a Service_Role write, and a call arriving through a `SECURITY DEFINER` function runs as the owner (`postgres`) and is treated as neither. The justification for `current_user` over `auth.role()` is that `auth.role()` returns the JWT claim, which stays `authenticated` inside definer code and would misclassify definer writes. Rules:

- Source type immutable for every role (Req 2.1a): reject any update where `NEW.source_type <> OLD.source_type`.
- Status transitions: allow only `draft→published`, `published→archived`, `draft→archived`, for **every** role (Req 2.11a); reject `published→draft` (Req 2.11b) and any change out of `archived` (Req 2.11c).
- Creator_Role freeze on `published`/`archived`, for every role including `service_role` (Req 2.6f).
- **Data_Policy change on a published or archived scale rejected for every role** (Req 3.4b): reject any update where `OLD.status IN ('published','archived')` and `NEW.data_policy IS DISTINCT FROM OLD.data_policy`. This check is independent of the Frozen_Fields, Creator_Role and Catalog_Link rules, so it holds on its own (Req 9.8 as well). It is also the mechanism for Req 6.1i (see `share_links` constraints); the trigger performs no `share_links` lookup.
- Frozen_Fields (items, dimensions, response_format, hide_results) immutable on `published`/`archived` **when `current_user = 'authenticated'`** (Creators only; Req 2.11d). The Service_Role is not bound by the Frozen_Fields rule, matching the requirements' flagged judgment call.
- `validity_tier` and `response_count` are write-protected when `current_user = 'authenticated'` in every status (Req 3.4), while a definer-context update (`current_user = 'postgres'`, i.e. the `response_count` trigger) and the Service_Role may change them (Req 3.4c). **Mechanism choice:** column-level privileges alone are awkward because PostgREST issues full-row updates and the definer trigger must still bump `response_count`; the trigger is the authority (rejecting an `authenticated` change to `validity_tier`/`response_count` by comparing `OLD`/`NEW`), with `REVOKE UPDATE (validity_tier, response_count)` from `authenticated` as defense in depth.

**`validity_tier` default and Creator inserts** (Req 3.2, 3.4a): the column default is `null`. A `BEFORE INSERT` trigger coerces a null `validity_tier` to `0` for an `app_built` scale (so a Creator insert that leaves the column at its default lands at tier 0, draft), and leaves it `null` for an `external` scale (satisfying constraint 4a). A Creator insert must leave `validity_tier` and `response_count` at their defaults: the `BEFORE INSERT` check rejects an `authenticated` insert that supplies a non-default `validity_tier` or a non-zero `response_count` (Req 3.4a, 3.4b). Because "default" for an app_built tier resolves to 0, a Creator supplying an explicit `0` (or null) is accepted and anything else is rejected. The Service_Role may insert any tier 0–5 (Req 3.5).

**Status 11e — new draft from a published scale** (Req 2.11e): the application inserts a brand-new row with `status = 'draft'`; the existing published row and its Frozen_Fields are untouched. Per the owner's decision (OQ2) the schema stores **no** `replaces_scale_id` column, matching the requirements' "adds no such reference column" stance; the new draft records nothing about the scale it replaces.

RLS policies on `scales` (`anon` has **no** SELECT policy or grant — D-OWN-5; it reads the catalog only through the catalog functions):

| Policy             | Command | Role          | Using / With check                                                                                     |
| ------------------ | ------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| Own scales read    | SELECT  | authenticated | `creator_id = auth.uid()` (Req 5.6); other Creators' catalog rows reach a Creator only via catalog fns |
| Create own         | INSERT  | authenticated | `creator_id = auth.uid() AND status = 'draft'` (Req 2.11i); non-default tier/count rejected by trigger |
| Update own         | UPDATE  | authenticated | `creator_id = auth.uid()`; lifecycle/frozen/tier/policy rules by trigger                               |
| (no DELETE policy) | —       | authenticated | Creator DELETE denied by absence of policy + `REVOKE DELETE` (Req 2.11f)                               |

A Creator never reads another Creator's rows or External_Scales directly (no catalog SELECT policy); those arrive only through `catalog_list` / `catalog_scale` (Req 5.6a, 6a). The INSERT policy's `status = 'draft'` clause enforces Req 2.11i at the policy level (a Creator insert with `published`/`archived` is rejected). Service_Role bypasses RLS and may delete a scale with no Human_Responses (Req 2.11g); a `human_responses.scale_id` `ON DELETE RESTRICT` FK blocks the delete when responses exist, for every role (Req 2.11j). A Creator archives instead of deleting (Req 2.11h).

### `user_profiles`

`id` uuid PK → `auth.users(id)` ON DELETE CASCADE (Req 4.7); `role` nullable, constrained to {`scientist`,`business`, null} only — **no `respondent`** value (Req 4.1, 4.2); `organization`, `preferred_language`, `email_notifications`, timestamps. RLS: a Creator reads/updates only their own profile (Req 4.4, 4.5). No respondent identity row exists anywhere (Req 4.3). Profile role is only the default Creator_Role for a new request and a change never alters existing scales (Req 4.6a, 4.6b) — enforced by the fact that `scales.creator_role` is stored per row and never derived at read time (Req 2.2b). `set_updated_at` trigger (Req 4.6).

**Automatic profile creation — `handle_new_user` `AFTER INSERT` trigger on `auth.users`** (Req 4.1a–4.1c): a `SECURITY DEFINER` trigger with `set search_path = ''`, owned by `postgres`, fires when an auth user is created and inserts the profile row in the same transaction:

```sql
insert into public.user_profiles (id, role)
values (
  new.id,
  case
    when new.raw_user_meta_data->>'role' in ('scientist','business')
      then new.raw_user_meta_data->>'role'
    else null
  end
)
on conflict (id) do nothing;
```

The `CASE` maps a signup-metadata `role` of `scientist`/`business` to that value and anything else (including a missing role or `respondent`) to null (Req 4.1b, 4.1c). The function never raises for a missing or invalid role, so user creation always succeeds; `ON CONFLICT (id) DO NOTHING` makes it idempotent. The `respondent` value cannot land in the column because the CASE maps it to null and the column CHECK rejects a literal `respondent` on any direct write (Req 4.2, 20). Tests 16.20a–16.20c insert into `auth.users` as `postgres` and assert the resulting profile role.

### `human_responses`

`id`, `created_at`, `scale_id` → `scales(id)` **ON DELETE RESTRICT** (OQ1: Human_Responses block a scale delete for every role, so research data is never removed as a side effect — Req 2.11j), `answers` jsonb (raw, as submitted — Req 7.5e), `dimension_scores` jsonb (unrounded — Req 7.7d), `data_policy` not null (copied from scale — Req 7.6), `completion_time` int null, `user_agent` text null. **No respondent identity column**, for any data policy (Req 7.11). Created only by `submit_response` (Req 7.x).

RLS (Req 9): enable RLS (9.1); no INSERT/UPDATE/DELETE grant to `anon`/`authenticated` (Req 7.1) — writes go only through the definer RPC; SELECT policy returns only rows of scales owned by the reading Creator (Req 9.2), which yields no row for an External_Scale (no creator) so only the Service_Role reads those (Req 9.2a); `anon` gets no row (Req 9.3); cross-creator reads return nothing for both policies (Req 9.4).

**Response counting** (Req 8): the count is maintained **only** by the `maintain_response_count` `SECURITY DEFINER` trigger on `human_responses` — an `AFTER INSERT` increment and an `AFTER DELETE` decrement. `submit_response` writes no `response_count` (it bumps only the share-link `use_count`). Because the trigger is `SECURITY DEFINER` owned by `postgres`, it runs with privileges independent of the submitter role, so it works for an `anon` submission as well as an `authenticated` one (Req 8.1, 8.1a, 8.2). `response_count` therefore equals the number of human responses of the scale (Req 8.3); a Service_Role delete of a response keeps it correct via the `AFTER DELETE` decrement (Req 8.5). The simulated-data tables (`sim_personas`, `sim_responses`, `sim_cfa_rehearsals`) are excluded because they are different tables with no join to the counter (Req 8.4). The count is exposed to `anon` through the catalog function without exposing any response row (Req 8.6).

### `share_links`

`id`, `created_at`, `scale_id` → `scales(id)` ON DELETE CASCADE, `token` text unique not null (indexed — Req 6.11), `purpose` share_link_purpose not null default `share` (Req 6.1, 6.1b), `active` boolean not null default true, `expires_at` timestamptz null (null = unexpired — Req 6.1c), `max_uses` int null (null = no limit — Req 6.1d), `use_count` int not null default 0.

Constraints:

- `purpose` must be `catalog` or `share` (Req 6.1a); null rejected by not-null + default.
- **At most one Catalog_Link per scale** (Req 6.1e): partial unique index `CREATE UNIQUE INDEX one_catalog_link_per_scale ON share_links(scale_id) WHERE purpose = 'catalog'`.
- Catalog_Link shape (Req 6.1f): `CHECK (purpose <> 'catalog' OR (expires_at IS NULL AND max_uses IS NULL AND active = true))`.
- Catalog_Link only on a catalog-visible, takeable scale (Req 6.1g, 6.1h): enforced by a `BEFORE INSERT/UPDATE` trigger on `share_links` that checks the referenced scale's `status`, `data_policy` and non-empty items when the link is written (a CHECK cannot reference another table).
- A scale with a Catalog_Link cannot be changed to private (Req 6.1i): guaranteed by the Data_Policy freeze (Req 3.4b), not by a `share_links` lookup. A Catalog_Link exists only on a catalog-visible scale (`published`, `research`), which Req 6.1g checks when the link is written. `enforce_scale_lifecycle` rejects any `data_policy` change on a `published` or `archived` scale for every role (Req 3.4b), so such a scale can never become private. `enforce_scale_lifecycle` does not query `share_links` for this rule: it is `SECURITY INVOKER`, and a Creator has no access to catalog-purpose links, so a lookup run as the Creator could not see them.
- Purpose immutable (Req 6.4b), and `use_count`/`token` not changeable by a Creator (Req 6.5): enforced by a `share_links` `BEFORE UPDATE` trigger plus column revokes.

RLS / privileges:

- `anon`: **no** SELECT/INSERT/UPDATE/DELETE on `share_links` (Req 6.2). Catalog token reaches `anon` only via the catalog function (D-OWN-5).
- `authenticated` (Creator): SELECT/INSERT/UPDATE/DELETE only for `share` links of owned scales (Req 6.3, 6.4); any Catalog_Link write by a Creator is rejected (Req 6.4a) — policy restricts to `purpose = 'share'` and the trigger blocks `catalog`.
- `service_role`: the only writer of Catalog_Links (Req 6.4c), used by the publish trigger and the Seed_Process.

Catalog_Link creation at publish/seed is the `create_catalog_link` `SECURITY DEFINER AFTER` trigger (D-OWN-4, Req 6.1j, 6.1k).

### Pipeline traceability tables (Req 11)

Designed with general column sets plus a JSONB `metrics`/`details` column so later agent specs extend them through new migrations without altering existing columns (Req 11.13).

- **`pipeline_runs`**: `id`, `creator_id`, `scale_id` → `scales(id)` **ON DELETE SET NULL** null (OQ1: a scale delete clears the back-reference but keeps the run and its traceability rows — Req 2.11l), `status` pipeline_status, `current_stage` text, `creator_role`, `created_at`, `started_at`, `finished_at`, `resume_state` jsonb, `config_snapshot` jsonb (per-file SHA-256 hashes + values used — Req 11.3). Status domain per Req 11.2. A pending interrupt forces `status = 'awaiting_input'` and the stored `resume_state` lets the run continue (Req 11.8).
- **`stage_results`**: `run_id`, `stage_name`, `status`, `attempt`, `started_at`, `finished_at`, `prompt_version`, `model_id`, `model_version`, `temperature`, `sampling_params` jsonb, `metrics` jsonb, `output_ref`, `error_message` (Req 11.4).
- **`agent_decisions`**: `run_id`, `stage`, `rationale`, `created_at` (Req 11.5, FR-ASK-3).
- **`dropped_items`**: `run_id`, `item_ref`, `stage`, `reason`, `metric_values` jsonb, `threshold_value`, `config_hash` (Req 11.6, FR-REP-1).
- **`interrupts`**: `run_id`, `stage`, `target_role`, `question`, `options` jsonb, `answer` jsonb null, `created_at`, `answered_at` null (Req 11.7).
- **`item_edits`**: `scale_id`/`run_id`, `item_id`, `edit_type`, `previous_text`, `new_text`, `created_at`; plus an `authorship` label (AI-written / human-edited) on each item (Req 11.12, FR-REV-2, FR-REP-3). Written by the `track_item_edits` `SECURITY DEFINER` trigger (D-OWN-4).

RLS: a Creator reads only rows of owned runs across all five/six tables (Req 11.9); a Creator may write only the answer fields of an unanswered interrupt of an owned run (Req 11.10); all other writes are Service_Role only (Req 11.11). `scales.pipeline_run_id` links the run for the report (Req 11.14).

### Simulated-data tables (Req 10, D-OWN-3)

`sim_personas`, `sim_responses`, `sim_cfa_rehearsals` in `public`, prefixed `sim_`. Separate from `human_responses` with **no** FK, view, union or trigger joining them to human data or the response counter (Req 10.2). Each `sim_*` row references its owning `pipeline_runs(id)` with `ON DELETE CASCADE` (OQ1, judgment call): simulated data is not research data, so when a run is removed its simulated rows go with it. The `sim_*` tables have no FK to `scales` and no FK to `human_responses`, so this cascade cannot touch human data or the response counter. `anon` has no privilege (Req 10.3); Creators read only rows linked to an owned run (Req 10.4); only the `Service_Role` writes (Req 10.5). `sim_cfa_rehearsals` stores the label text "technical rehearsal (smoke test) — not validation" read from `app-config/copy-text.yaml` by application code, plus the run's config hash (Req 10.6). `sim_personas` stores the latent-trait parameters and sampling seed so planted structure is known (Req 10.7, FR-SIM-2). `submit_response` and `response_summary` read no simulated-data (`sim_` prefixed) table (Req 10.8). No column stores a simulated response as a human response, norm or comparison value (Req 10.9).

### Scoring model (Req 7.7)

Given a scale with response format `{min_option, max_option, options:[...]}` and items each `{id, dimension, reverse_keyed}`:

- scored(item) = `reverse_keyed ? (min_option + max_option − raw) : raw`
- `dimension_score(d) = arithmetic_mean({ scored(i) : i.dimension == d })`, stored unrounded.
- Raw answers are stored exactly as submitted (before reverse scoring).

This is the one piece of genuinely input-varying pure logic in the schema and is the basis for the correctness properties below.

### Seed mechanism (Req 12)

`supabase/seed.sql` exists and runs after migrations on `supabase db reset` (Req 12.1) but inserts **no** scale row, item text, DOI, citation or license claim (Req 12.2). The README documents how the separate seed catalog task adds External_Scale rows with a verified source and verification note, and that closed/unknown-license externals are stored with citation fields only and no items (Req 12.3, 12.4). No real published-scale content appears in spec, migrations or tests (Req 12.5); tests use Synthetic_Fixtures inside a rolled-back transaction (Req 12.6, 16.x).

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

This feature is mostly schema, RLS, privileges and `SECURITY DEFINER` RPCs. Most acceptance criteria are verified as access-control and constraint behavior with representative rows (see Testing Strategy), not as property-based tests. The genuinely input-varying pure logic is the response scoring in `submit_response` and the order-independence of the answers object. The four properties below cover that core; each is implemented by a single property-based test with at least 100 generated cases.

### Property 1: Reverse scoring is an involution and swaps the range endpoints

_For any_ response-option range with integer or numeric bounds `min_option < max_option` and _any_ answer `a` with `min_option ≤ a ≤ max_option`, the reverse-scoring function `rev(a) = min_option + max_option − a` satisfies `rev(rev(a)) = a`, `rev(min_option) = max_option` and `rev(max_option) = min_option`, and `min_option ≤ rev(a) ≤ max_option`. The range comes from the scale's response format, never from a fixed constant such as 1.

**Validates: Requirements 2.16, 7.7, 16.9**

### Property 2: Dimension score is the arithmetic mean of scored values and lies within the option range

_For any_ scale with at least two dimensions and an arbitrary (possibly unequal) number of items per dimension, a mix of reverse-keyed and non-reverse-keyed items, and _any_ complete set of valid answers, each stored `Dimension_Score` equals the independently computed arithmetic mean of the scored values of that dimension's items (unrounded), and every `Dimension_Score` lies in `[min_option, max_option]`.

**Validates: Requirements 7.7, 16.9**

### Property 3: Stored scores and data policy are invariant to answer-key order and to injected fields

_For any_ valid answers object and _any_ permutation of its keys, and for _any_ extra fields injected into the answers object (including `data_policy`, `scale_id`, `score`, `user_id`), `submit_response` stores the same dimension scores and stores the `data_policy` copied from the scale, never a value taken from the submitted object; and the stored raw answers equal the submitted answers for the real item keys.

**Validates: Requirements 7.6, 7.7, 7.14, 16.8, 16.9**

### Property 4: Simulated rows never change human counts or aggregates

_For any_ number and content of rows inserted into the `sim_personas`, `sim_responses` and `sim_cfa_rehearsals` tables for a given scale, the scale's `response_count`, the result of every human-response query, the aggregate RPC result, and the catalog result are unchanged from their values before the simulated rows were inserted.

**Validates: Requirements 8.4, 10.1, 10.2, 10.8, 10.9, 16.18**

## Error Handling

### Principle: fail explicitly, leak nothing

- **Uniform failure for link resolution and submission.** `resolve_share_link` returns the same empty result for every failing token state; `submit_response` raises one generic error for every bad-link reason, so a caller cannot tell unknown from inactive from expired from at-limit from not-published (Req 6.8, 7.4). Internally the function distinguishes them for logging, but the external result is uniform.
- **Validation rejects whole submissions.** A missing answer, a null answer, an unknown item id, or an out-of-range value causes the entire submission to be rejected inside the transaction, storing no `human_response` row and leaving `use_count` and `response_count` unchanged (Req 7.5, 7.5a–7.5c). The transaction boundary guarantees the all-or-nothing effect.
- **Constraint violations surface as database errors.** Role/policy mismatch, external non-research policy, illegal status transition, frozen-field edits, non-default tier/count inserts, a second Catalog_Link, or a Catalog_Link on an ineligible scale all raise constraint or trigger errors with messages that name the rule. These are caught and mapped by Next.js to user-facing copy from `app-config/copy-text.yaml`; no threshold or secret appears in any message.
- **Missing environment variables.** Each client factory throws at startup naming the missing variable; the Service_Role factory additionally requires `SUPABASE_SECRET_KEY` (Req 14.6).
- **Null threshold parameter.** `response_summary` returns an error naming the missing parameter when `p_min_n` is null, rather than guessing a default (Req 9.7a), matching `core-rules`' "stop and ask" rule for null config.
- **Size bounds.** `submit_response` rejects an answers object, completion-time, or user-agent value that exceeds the bounds documented in `supabase/README.md` (Req 7.15).

### Concurrency

`submit_response` selects the share-link row `FOR UPDATE` so concurrent submissions for the last remaining use serialize; at most `max_uses` submissions are accepted (Req 7.9). The insert of the response and the `use_count` increment occur in one transaction (Req 7.8).

## Testing Strategy

### Tooling

- **Database tests: pgTAP**, run with `supabase test db`, files in `supabase/tests/database/` (Req 16.1). Tests run on the local stack only and never connect to the cloud project (Req 16.2).
- **Roles under test:** each case runs as the Anon_Role, Creator A, Creator B (owns a different scale), or the Service_Role (Req 16.3), by issuing `set local role <role>` (so `current_user` really becomes `anon`/`authenticated`/`service_role` and the `current_user` checks in the triggers behave exactly as in production) together with `set local request.jwt.claims` (so `auth.uid()` resolves for RLS). Because the lifecycle and insert checks read `current_user`, not `auth.role()`, a test must set the real role, not only the claim. Two new cases cover the definer paths that the old `auth.role()` design would have misclassified: (a) a signed-in Creator (`set local role authenticated`) publishing an owned research scale yields exactly one Catalog_Link (the definer `create_catalog_link` trigger succeeds even though `current_user` was `authenticated` at the top of the call, because inside the definer function `current_user` is `postgres`); (b) a signed-in Creator submitting a response raises `response_count` by exactly 1 (the definer `maintain_response_count` trigger runs as `postgres`).
- **Fixtures:** only Synthetic_Fixtures with obviously artificial values, created inside a transaction that rolls back (Req 12.6, 16.6+). No real DOI, citation, license claim or scale item text anywhere (Req 12.5).
- **Property tests:** the four correctness properties run with at least 100 generated cases each. Properties 1 and 2 are pure scoring/arithmetic and run in pgTAP via a generated-case loop over the SQL scoring path (and may additionally be mirrored in TypeScript with `fast-check` if the scoring is also implemented in TS for the client preview); Properties 3 and 4 exercise `submit_response` and the sim-isolation invariant and run in pgTAP with generated inputs (shuffled keys / injected fields for 3, a generated count of sim rows for 4). Each property test is tagged `Feature: supabase-schema, Property {n}: {text}`.
- **Reproducible generation:** each pgTAP property loop calls `setseed()` with a fixed seed before generating cases, so a failing run reproduces exactly. On a failed assertion the test prints the generated inputs (the answers object, the range, the permutation or the sim-row count) via `diag()` (or a `RAISE NOTICE`) so the counterexample is visible without a rerun.

### Trigger security-mode check (D-OWN-ROLE, Req 16.22)

`security_hardening.test.sql` asserts the security mode of every trigger function from `pg_catalog.pg_proc`, so a check trigger cannot silently become `SECURITY DEFINER` and let every Creator write pass:

```sql
-- check triggers: must run as the caller so current_user is the real role
select is(
  (select bool_or(p.prosecdef) from pg_catalog.pg_proc p
     join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('enforce_scale_lifecycle',
                        '<scales BEFORE INSERT check fn>',
                        '<scales item-validation fn>',
                        '<share_links guard fn>')),
  false,
  'check trigger functions are SECURITY INVOKER');

-- privileged-write triggers: definer with a fixed, empty search_path
select ok(
  p.prosecdef and 'search_path=""' = any(p.proconfig),
  p.proname || ' is SECURITY DEFINER with search_path fixed')
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('maintain_response_count', 'create_catalog_link',
                     'track_item_edits', 'handle_new_user');
```

The placeholder names are replaced by the actual function names chosen in the migrations. The test also asserts that each listed function exists (a `has_function` check), so a renamed function fails the test instead of being skipped.

### Dual approach

- **Property tests** cover the input-varying scoring core (Properties 1–4).
- **Example / edge-case / integration / smoke tests** cover everything else: constraints, lifecycle, RLS, privileges, the uniform-failure RPCs, docs and setup. These do not vary meaningfully with input, so a few representative rows per role are more valuable than randomization, matching the decision guide (external services and fixed configuration are not property-tested).

### Why not more PBT

The schema's access control, constraints and privileges are deterministic given a role and a row; 100 random rows would not find more than 2–3 representative rows per role. Migrations, seed, environment variables, documentation and the keep-alive RPC are one-shot setup with no input variation. So PBT is scoped to scoring and the two submission/isolation invariants.

### Requirement 16 criterion → test file map

| Criterion(s)         | Test file                                                                                                                                                                                                                                                                                                                                                                                                                                | Kind                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 16.4                 | `schema_objects.test.sql` — tables, indexes, triggers, functions, RLS flags exist                                                                                                                                                                                                                                                                                                                                                        | Smoke                    |
| 16.5                 | `anon_denied.test.sql` — anon direct INSERT on human_responses, SELECT on share_links, SELECT on private scale all fail                                                                                                                                                                                                                                                                                                                  | Integration              |
| 16.6                 | `submit_bad_link.test.sql` — unknown/inactive/expired/exhausted token and draft scale, same error                                                                                                                                                                                                                                                                                                                                        | Example                  |
| 16.7, 16.7a          | `submit_validation.test.sql` — missing/null/unknown/out-of-range/empty answers reject, no row, counters unchanged                                                                                                                                                                                                                                                                                                                        | Edge case                |
| 16.8                 | `submit_policy_copy.test.sql` — conflicting data_policy in answers ignored                                                                                                                                                                                                                                                                                                                                                               | Example (+ Property 3)   |
| 16.9, 16.9a–16.9f    | `scoring.test.sql` — means, reverse scoring, range-not-constant, raw stored, default reverse_keyed, app_built rejects reverse item / external+open accepts                                                                                                                                                                                                                                                                               | Property 1 & 2 + Example |
| 16.10                | `count_and_use.test.sql` — anon submission increments response_count and use_count by 1                                                                                                                                                                                                                                                                                                                                                  | Integration              |
| 16.11                | `max_uses_boundary.test.sql` — max_uses never exceeded at the boundary                                                                                                                                                                                                                                                                                                                                                                   | Integration              |
| 16.12                | `resolve_share_link.test.sql` — valid returns Req 6 columns; each invalid case same empty result                                                                                                                                                                                                                                                                                                                                         | Example                  |
| 16.13, 16.13a        | `catalog_visibility.test.sql` — catalog lists published research + external, not private/draft/archived; returns catalog token, not share token                                                                                                                                                                                                                                                                                          | Integration              |
| 16.14, 16.14a–16.14h | `share_links.test.sql` + `catalog_link.test.sql` — private reachable via share link only; Creator Catalog_Link writes rejected; default purpose `share`; one-catalog-link; shape constraints; a scale with a Catalog_Link cannot be updated to private (asserted as rejected by the Req 3.4b `data_policy` freeze, as Creator A and as the Service_Role); anon submit via catalog link of external+open and app_built research; counters | Example / Integration    |
| 16.15                | `hide_results.test.sql` — hidden scale returns no scores; research scale rejects hide=true                                                                                                                                                                                                                                                                                                                                               | Example                  |
| 16.16, 16.16a–16.16n | `creator_write_protection.test.sql` — cross-creator isolation (Creator A selecting from `scales` directly reads no row of Creator B); tier/count/policy write protection; frozen fields; status transitions; delete denied; role/policy CHECK; profile-role change leaves scales; creator_role freeze; null-policy draft accepted                                                                                                        | Example / Integration    |
| 16.17                | `pipeline_rls.test.sql` — owned run rows readable; unanswered interrupt accepts answer; answered rejects second                                                                                                                                                                                                                                                                                                                          | Integration              |
| 16.18, 16.18a–16.18c | `sim_isolation.test.sql` + `aggregate_rpc.test.sql` — sim rows change nothing; aggregate RPC permission errors for anon/Creator; service_role success, null-min-N error, private returns nothing                                                                                                                                                                                                                                         | Property 4 + Integration |
| 16.19, 16.19a–16.19f | `external_scales.test.sql` — license/items rule, default unknown, external policy research default and null rejection, app_built null policy stored                                                                                                                                                                                                                                                                                      | Example                  |
| 16.20                | `profile_role.test.sql` — `respondent` role rejected                                                                                                                                                                                                                                                                                                                                                                                     | Example                  |
| 16.21                | `ping.test.sql` — anon ping returns no application data                                                                                                                                                                                                                                                                                                                                                                                  | Smoke                    |
| 16.22                | `security_hardening.test.sql` — every public table has RLS; every SECURITY DEFINER function has fixed search_path; check-trigger functions have `prosecdef = false`, privileged-write trigger functions have `prosecdef = true` with `search_path=""` in `proconfig` (see below)                                                                                                                                                         | Smoke                    |
| 16.23                | `seed_empty.test.sql` — seed.sql inserts no scale row after reset                                                                                                                                                                                                                                                                                                                                                                        | Smoke                    |

Environment-variable and documentation criteria (Req 1.4, 1.5–1.7, 12.2–12.5, 13.4–13.5, and all criteria of Req 14 and Req 17) are checked by repository/text assertions in the Next.js test suite and by review, outside pgTAP, because they concern files and configuration rather than database behavior.

### Grants: table per role (summary)

| Object                           | anon                              | authenticated                                                | service_role    |
| -------------------------------- | --------------------------------- | ------------------------------------------------------------ | --------------- |
| `scales`                         | none (catalog only via functions) | SELECT/INSERT (status `draft`)/UPDATE own via RLS; no DELETE | all (BYPASSRLS) |
| `human_responses`                | none                              | SELECT own-scale rows via RLS                                | all             |
| `share_links`                    | none                              | SELECT/INSERT/UPDATE/DELETE own `share` links via RLS        | all             |
| `user_profiles`                  | none                              | SELECT/UPDATE own via RLS                                    | all             |
| pipeline tables                  | none                              | SELECT own-run rows; UPDATE interrupt answer only            | all             |
| `sim_*`                          | none                              | SELECT own-run rows                                          | all             |
| `catalog_list` / `catalog_scale` | EXECUTE                           | EXECUTE                                                      | EXECUTE         |
| `resolve_share_link`             | EXECUTE                           | EXECUTE                                                      | EXECUTE         |
| `submit_response`                | EXECUTE                           | EXECUTE                                                      | EXECUTE         |
| `response_summary`               | none                              | none                                                         | EXECUTE only    |
| `ping`                           | EXECUTE                           | EXECUTE                                                      | EXECUTE         |

EXECUTE is revoked from `public` on every function (Req 15.5).

## Steering Update After Design Approval (outline only)

After the owner approves this design, an implementation task updates `.kiro/steering/supabase-database.md` (Req 18). This design phase leaves that file unchanged (Req 18.4). The update will (outline):

- Replace self-hosted hosting with Supabase Cloud (free plan) + local CLI; reference `supabase/migrations/` instead of inline full SQL bodies (Req 18.2).
- Replace direct anonymous INSERT on responses with the `submit_response` RPC; document `resolve_share_link`, the catalog function, `response_summary` (service_role only) and `ping`.
- Replace publicly readable share links with the no-anon-grant + catalog-function token model.
- Remove the `respondent` profile role; document the anonymous-respondent, no-identity model.
- Document the corrected `source_type` values (`app_built`/`external`), the validity-tier semantics (external = null, app_built default 0), the role/policy and external-policy constraints, the single `current_user`-based lifecycle/frozen-field trigger, the `handle_new_user` profile-creation trigger, the `maintain_response_count` trigger as the sole writer of `response_count`, and the traceability and simulated-data tables (`sim_personas`, `sim_responses`, `sim_cfa_rehearsals`).
- Document the scale-delete FK behavior (`human_responses` RESTRICT, `share_links` CASCADE, `pipeline_runs` SET NULL, `sim_*` CASCADE from runs).
- State the key model (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`) and remove legacy key variables except to note they are replaced.
- Contain no DOI, citation, license claim or scale item text (Req 18.3).

The project-rules self-hosted/cloud contradiction noted under "Resolved Design Decisions" was resolved by the steering restructure: `.kiro/steering/tech.md` states Supabase Cloud.

## `supabase/README.md` content outline

The implementation will create `supabase/README.md` covering (Req 17, 1.4, 12.3, 12.4, 13.4, 13.5, 14.5):

1. Local setup: `supabase start`, `supabase db reset`, `supabase test db`; where the local publishable and secret keys appear (the `supabase start` / `supabase status` output).
2. Cloud: `supabase link --project-ref <ref>`, `supabase db push`; where cloud keys appear (Settings → API Keys); the never-edit-an-applied-migration rule.
3. Each RPC: caller roles, inputs, error behavior (`submit_response`, `resolve_share_link`, `response_summary`, the catalog function, `ping`).
4. Privacy model: which role reads which table and why business data stays private.
5. Free-plan limits (with a link to the official Supabase docs) and pause-after-inactivity behavior.
6. Environment variables of Req 14, including that the publishable key and URL are public and the secret key is server-only and never `NEXT_PUBLIC_`.
7. The keep-alive `curl` call to `ping` using `NEXT_PUBLIC_SUPABASE_URL` and the publishable key on the `apikey` header, at an interval under 7 days, run by the owner's VPS cron (this spec creates no scheduler).
8. The answers-object / completion-time / user-agent size bounds enforced by `submit_response`.

Illustrative keep-alive call (no real values):

```bash
curl "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rpc/ping" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Resolved Design Decisions (owner review)

The items the requirements flagged for the design phase are now decided per the owner's review. None is a PRD §14 open question and none sets a threshold.

1. **Scale delete behavior (Req 2.11g, 2.11j–2.11l).** `human_responses.scale_id` is `ON DELETE RESTRICT`, so one or more Human_Responses block the delete for every role (research data is never removed as a side effect). `share_links.scale_id` is `ON DELETE CASCADE` (Req 2.11k). `pipeline_runs.scale_id` is `ON DELETE SET NULL`, keeping the run and its traceability rows while clearing the back-reference (Req 2.11l). The Service_Role may delete a scale only once it has no Human_Responses. The simulated-data tables (`sim_personas`, `sim_responses`, `sim_cfa_rehearsals`) reference `pipeline_runs` with `ON DELETE CASCADE` (judgment call: simulated data is not research data, and the cascade has no path to human data or the response counter).
2. **New draft from a published scale (Req 2.11e).** No `replaces_scale_id` column: the schema records nothing linking the new draft to the scale it replaces, matching the requirements' stance.
3. **Lifecycle role-check mechanism (Req 2.6f, 2.11a–2.11d, 3.4b).** One `BEFORE UPDATE` trigger (`enforce_scale_lifecycle`) classifying writes by `current_user` (D-OWN-ROLE), not `auth.role()`, separating Creator-only rules (Frozen_Fields, tier/count write-protection) from all-role rules (status transitions, source-type immutability, Creator_Role freeze, Data_Policy freeze on published/archived).

### Note on Req 2.6g (publish-time Data_Policy confirmation)

Req 2.6g ("the Publishing_Process requires the Creator to confirm the Data_Policy and offers no choice of the other value") is a duty of the Publishing_Process UI / server code, **not** a database constraint. The database enforces that a published app_built scale has a non-null Data_Policy matching its Creator_Role (constraints 3 and 4) and that the Data_Policy cannot change once published (Req 3.4b in the lifecycle trigger); it does not and cannot enforce that a human confirmed the value in the UI. The README and the later UI spec own that confirmation step.

### Note on steering self-hosted flag

The former project-rules steering file stated Supabase was self-hosted, which contradicted this spec's Supabase Cloud decision. The steering restructure resolved it: the project rules now live in `.kiro/steering/core-rules.md` and `.kiro/steering/tech.md`, and `tech.md` states Supabase Cloud.
