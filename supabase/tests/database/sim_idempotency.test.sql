-- Task 14.2 (structural-and-rehearsal, FR-SIM-32): idempotency keys of
-- supabase/migrations/20261204130000_sim_idempotency.sql.
-- Style of sim_isolation.test.sql: one rolled-back transaction, synthetic TEST ONLY fixtures.
-- sim_isolation.test.sql is not edited. Its inserts omit persona_index and round (both nullable,
-- and a unique constraint treats nulls as distinct), so they still succeed; the null-index
-- and null-round tests below exercise that same insert shape.
begin;
select plan(8);
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');
insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic one', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');
insert into public.pipeline_runs (id, creator_id, scale_id, creator_role) values
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   '11111111-1111-1111-1111-111111111111', 'scientist');

-- The checks below run as the real writer of the sim_* tables.
set local role service_role;

-- Personas: same (run_id, persona_index) fails.
insert into public.sim_personas (id, run_id, persona_index, latent_params, sampling_seed)
values ('33333333-3333-3333-3333-333333333331', '22222222-2222-2222-2222-222222222222', 0,
        '{"trait":0.1}', 1);
select throws_ok(
  $$insert into public.sim_personas (run_id, persona_index, latent_params, sampling_seed)
    values ('22222222-2222-2222-2222-222222222222', 0, '{"trait":0.2}', 2)$$,
  '23505', null, 'a second persona with the same (run_id, persona_index) is a unique violation');
select lives_ok(
  $$insert into public.sim_personas (run_id, persona_index, latent_params, sampling_seed)
    values ('22222222-2222-2222-2222-222222222222', 1, '{"trait":0.3}', 3)$$,
  'a persona with another persona_index for the same run is accepted');

-- Personas: null persona_index is allowed repeatedly (the sim_isolation insert shape).
select lives_ok(
  $$insert into public.sim_personas (run_id, latent_params, sampling_seed) values
      ('22222222-2222-2222-2222-222222222222', '{"trait":0.4}', 4),
      ('22222222-2222-2222-2222-222222222222', '{"trait":0.5}', 5)$$,
  'two personas with a null persona_index are allowed');

-- Responses: one response per persona.
insert into public.sim_responses (run_id, persona_id, answers, dimension_scores)
values ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333331',
        '{"i1":3}', '{"d1":3}');
select throws_ok(
  $$insert into public.sim_responses (run_id, persona_id, answers, dimension_scores)
    values ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333331',
            '{"i1":4}', '{"d1":4}')$$,
  '23505', null, 'a second response for one persona_id is a unique violation');
select is(
  (select count(*)::int from public.sim_responses
    where persona_id = '33333333-3333-3333-3333-333333333331'),
  1, 'one response row remains for the persona');

-- Rehearsals: same (run_id, round) fails.
insert into public.sim_cfa_rehearsals (run_id, round, label_text, results)
values ('22222222-2222-2222-2222-222222222222', 1, 'TEST ONLY label', '{"x":1}');
select throws_ok(
  $$insert into public.sim_cfa_rehearsals (run_id, round, label_text, results)
    values ('22222222-2222-2222-2222-222222222222', 1, 'TEST ONLY label', '{"x":2}')$$,
  '23505', null, 'a second rehearsal for (run_id, round) is a unique violation');
select lives_ok(
  $$insert into public.sim_cfa_rehearsals (run_id, round, label_text, results)
    values ('22222222-2222-2222-2222-222222222222', 2, 'TEST ONLY label', '{"x":3}')$$,
  'a rehearsal with another round for the same run is accepted');

-- Rehearsals: null round is allowed repeatedly (the sim_isolation insert shape).
select lives_ok(
  $$insert into public.sim_cfa_rehearsals (run_id, label_text, results) values
      ('22222222-2222-2222-2222-222222222222', 'TEST ONLY label', '{"x":4}'),
      ('22222222-2222-2222-2222-222222222222', 'TEST ONLY label', '{"x":5}')$$,
  'two rehearsals with a null round are allowed');
reset role;
select * from finish();
rollback;
