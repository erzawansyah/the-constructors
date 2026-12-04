-- Task 3.7: EXECUTE grants and security attributes of the pipeline-skeleton RPCs.
-- Req 1.10, 2.7, 2.8, 6.14, 16.5. Catalog-only checks; no fixtures needed.
begin;
select plan(80);

-- Worker-side RPCs (service_role only). 11 functions x 6 assertions = 66.
create temp table worker_rpcs (sig regprocedure) on commit drop;
insert into worker_rpcs values
  ('public.start_run(uuid, text, text, integer, integer)'::regprocedure),
  ('public.claim_next_run(text)'::regprocedure),
  ('public.sweep_stale_runs(integer)'::regprocedure),
  ('public.start_attempt(uuid, text, text, integer, integer, boolean)'::regprocedure),
  ('public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure),
  ('public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure),
  ('public.abandon_run(uuid, text, uuid, jsonb)'::regprocedure),
  ('public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure),
  ('public.append_config_snapshot(uuid, text, jsonb, jsonb)'::regprocedure),
  ('public.upsert_external_scale(uuid, text, text, text, text, timestamptz)'::regprocedure),
  ('public.attach_run_scale(uuid, jsonb, integer)'::regprocedure);
grant select on worker_rpcs to public;

select ok(has_function_privilege('service_role', sig, 'EXECUTE'),
  sig::text || ': service_role has EXECUTE')
  from worker_rpcs order by sig::text;
select ok(not has_function_privilege('public', sig, 'EXECUTE'),
  sig::text || ': public has no EXECUTE')
  from worker_rpcs order by sig::text;
select ok(not has_function_privilege('anon', sig, 'EXECUTE'),
  sig::text || ': anon has no EXECUTE')
  from worker_rpcs order by sig::text;
select ok(not has_function_privilege('authenticated', sig, 'EXECUTE'),
  sig::text || ': authenticated has no EXECUTE')
  from worker_rpcs order by sig::text;
select ok((select prosecdef from pg_proc where oid = sig),
  sig::text || ': SECURITY DEFINER')
  from worker_rpcs order by sig::text;
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = sig),
  sig::text || ': search_path is empty')
  from worker_rpcs order by sig::text;

-- answer_interrupt: authenticated only. 5 assertions.
select ok(has_function_privilege('authenticated', 'public.answer_interrupt(uuid, jsonb, integer)'::regprocedure, 'EXECUTE'),
  'answer_interrupt: authenticated has EXECUTE');
select ok(not has_function_privilege('anon', 'public.answer_interrupt(uuid, jsonb, integer)'::regprocedure, 'EXECUTE'),
  'answer_interrupt: anon has no EXECUTE');
select ok(not has_function_privilege('public', 'public.answer_interrupt(uuid, jsonb, integer)'::regprocedure, 'EXECUTE'),
  'answer_interrupt: public has no EXECUTE');
select ok((select prosecdef from pg_proc where oid = 'public.answer_interrupt(uuid, jsonb, integer)'::regprocedure),
  'answer_interrupt: SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""']
    from pg_proc where oid = 'public.answer_interrupt(uuid, jsonb, integer)'::regprocedure),
  'answer_interrupt: search_path is empty');

-- Only abandon_run and answer_interrupt set pipeline.transition_cause. 1 assertion.
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosrc like '%set_config(''pipeline.transition_cause''%'),
  array['abandon_run', 'answer_interrupt'],
  'only abandon_run and answer_interrupt call set_config for pipeline.transition_cause');

-- literature_research_entries (SC-L1) table grants. 4 assertions.
select is(has_table_privilege('service_role', 'public.literature_research_entries', 'SELECT')
        and has_table_privilege('service_role', 'public.literature_research_entries', 'INSERT')
        and has_table_privilege('service_role', 'public.literature_research_entries', 'UPDATE')
        and has_table_privilege('service_role', 'public.literature_research_entries', 'DELETE'),
  true, 'literature_research_entries: service_role has SELECT, INSERT, UPDATE, DELETE');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'SELECT'),
  true, 'literature_research_entries: authenticated has SELECT');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'INSERT')
       or has_table_privilege('authenticated', 'public.literature_research_entries', 'UPDATE')
       or has_table_privilege('authenticated', 'public.literature_research_entries', 'DELETE'),
  false, 'literature_research_entries: authenticated has no write privilege');
select is(has_table_privilege('anon', 'public.literature_research_entries', 'SELECT'),
  false, 'literature_research_entries: anon has no SELECT');

-- item_pool_entries (SC-IP1) table grants. 4 assertions.
select is(has_table_privilege('service_role', 'public.item_pool_entries', 'SELECT')
        and has_table_privilege('service_role', 'public.item_pool_entries', 'INSERT')
        and has_table_privilege('service_role', 'public.item_pool_entries', 'UPDATE')
        and has_table_privilege('service_role', 'public.item_pool_entries', 'DELETE'),
  true, 'item_pool_entries: service_role has SELECT, INSERT, UPDATE, DELETE');
select is(has_table_privilege('authenticated', 'public.item_pool_entries', 'SELECT'),
  true, 'item_pool_entries: authenticated has SELECT');
select is(has_table_privilege('authenticated', 'public.item_pool_entries', 'INSERT')
       or has_table_privilege('authenticated', 'public.item_pool_entries', 'UPDATE')
       or has_table_privilege('authenticated', 'public.item_pool_entries', 'DELETE'),
  false, 'item_pool_entries: authenticated has no write privilege');
select is(has_table_privilege('anon', 'public.item_pool_entries', 'SELECT'),
  false, 'item_pool_entries: anon has no SELECT');

select * from finish();
rollback;
