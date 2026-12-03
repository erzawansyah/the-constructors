-- SC-SIM1 (structural-and-rehearsal, task 14.1, FR-SIM-32): idempotency keys
-- for the simulated-data tables, so a retried simulation attempt cannot insert
-- the same persona, response or rehearsal twice.
--
-- Additive and nullable: rows and inserts that omit the new columns stay valid
-- (a unique constraint treats nulls as distinct), so sim_isolation.test.sql is
-- unaffected. No grant, policy, trigger or view changes. The sim_* tables still
-- have no link to human_responses, response_count, aggregates or the catalog.

alter table public.sim_personas add column persona_index integer;
alter table public.sim_personas
  add constraint sim_personas_run_index_unique unique (run_id, persona_index);

alter table public.sim_responses
  add constraint sim_responses_persona_unique unique (persona_id);

alter table public.sim_cfa_rehearsals add column round integer;
alter table public.sim_cfa_rehearsals
  add constraint sim_cfa_rehearsals_run_round_unique unique (run_id, round);
