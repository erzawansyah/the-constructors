-- Task 10.16 / Req 16.18: Property 4: Simulated rows never affect human counts or aggregates.
-- Feature: supabase-schema, Property 4.
-- Row contents are generated after setseed(0.42). On failure the sim row count is printed with diag().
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

insert into public.share_links (scale_id, token) values ('11111111-1111-1111-1111-111111111111', 'tok-ok');

select public.submit_response('tok-ok', '{"i1":2}');
select public.submit_response('tok-ok', '{"i1":4}');

insert into public.pipeline_runs (id, creator_id, scale_id, creator_role) values
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   '11111111-1111-1111-1111-111111111111', 'scientist');

-- Baseline, before any simulated row exists.
create temp table baseline as
  select (select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111') as response_count,
         (select count(*) from public.human_responses) as human_rows,
         (select jsonb_agg(to_jsonb(h) order by h.id) from public.human_responses h) as human_json,
         public.response_summary('11111111-1111-1111-1111-111111111111', 1) as summary,
         (select to_jsonb(c) from public.catalog_scale('11111111-1111-1111-1111-111111111111') c) as catalog;

select is((select response_count from baseline), 2, 'baseline: two human responses counted');

create temp table p4_fail (sim_rows int, what text);

select setseed(0.42);
do $$
declare
  n int;
  i int;
  pid uuid;
  cur record;
  base record;
begin
  select * into base from baseline;
  foreach n in array array[0, 1, 50, 100] loop
    for i in 1..n loop
      insert into public.sim_personas (run_id, latent_params, sampling_seed)
      values ('22222222-2222-2222-2222-222222222222',
              jsonb_build_object('trait', random()), (random() * 1000000)::bigint)
      returning id into pid;
      insert into public.sim_responses (run_id, persona_id, answers, dimension_scores)
      values ('22222222-2222-2222-2222-222222222222', pid,
              jsonb_build_object('i1', 1 + floor(random() * 5)::int),
              jsonb_build_object('d1', 1 + random() * 4));
      insert into public.sim_cfa_rehearsals (run_id, label_text, results)
      values ('22222222-2222-2222-2222-222222222222', 'TEST ONLY label', jsonb_build_object('x', random()));
    end loop;

    select (select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111') as response_count,
           (select count(*) from public.human_responses) as human_rows,
           (select jsonb_agg(to_jsonb(h) order by h.id) from public.human_responses h) as human_json,
           public.response_summary('11111111-1111-1111-1111-111111111111', 1) as summary,
           (select to_jsonb(c) from public.catalog_scale('11111111-1111-1111-1111-111111111111') c) as catalog
      into cur;

    if cur.response_count is distinct from base.response_count then insert into p4_fail values (n, 'response_count'); end if;
    if cur.human_rows is distinct from base.human_rows then insert into p4_fail values (n, 'human row count'); end if;
    if cur.human_json is distinct from base.human_json then insert into p4_fail values (n, 'human rows content'); end if;
    if cur.summary is distinct from base.summary then insert into p4_fail values (n, 'aggregate rpc'); end if;
    if cur.catalog is distinct from base.catalog then insert into p4_fail values (n, 'catalog result'); end if;
  end loop;
end
$$;

select diag(format('Property 4 failure after cumulative sim rows >= %s: %s changed', sim_rows, what))
  from p4_fail;

select is((select count(*)::int from p4_fail), 0,
  'P4: response_count, human rows, aggregate and catalog results unchanged for 0, 1, 50 and 100 simulated sets');
select is((select count(*)::int from public.sim_personas), 151, 'P4: 151 personas were inserted');
select is((select count(*)::int from public.sim_responses), 151, 'P4: 151 simulated responses were inserted');
select is((select count(*)::int from public.sim_cfa_rehearsals), 151, 'P4: 151 rehearsals were inserted');

select is(
  (select count(*)::int
     from pg_catalog.pg_constraint c
    where c.contype = 'f'
      and c.conrelid in ('public.sim_personas'::regclass, 'public.sim_responses'::regclass, 'public.sim_cfa_rehearsals'::regclass)
      and c.confrelid in ('public.human_responses'::regclass, 'public.scales'::regclass)),
  0, 'no sim table has a foreign key to human_responses or scales');

select is(
  (select count(*)::int
     from pg_catalog.pg_trigger t
    where not t.tgisinternal
      and t.tgrelid in ('public.sim_personas'::regclass, 'public.sim_responses'::regclass, 'public.sim_cfa_rehearsals'::regclass)),
  0, 'no sim table has a trigger');

select is(
  (select count(*)::int
     from pg_catalog.pg_proc p
    where p.proname in ('submit_response', 'response_summary')
      and p.pronamespace = 'public'::regnamespace
      and p.prosrc ~* 'sim_'),
  0, 'submit_response and response_summary read no sim_ table');

select * from finish();
rollback;
