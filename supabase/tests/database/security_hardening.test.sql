-- Task 10.21 / Req 16.22, D-OWN-ROLE: RLS, search_path and security mode of every function.
begin;
select plan(35);

-- RLS on every public table
select is(
  (select count(*)::int from pg_catalog.pg_class c
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'every table in public has RLS enabled');

-- every SECURITY DEFINER function has a fixed, empty search_path
select is(
  (select count(*)::int from pg_catalog.pg_proc p
     join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not coalesce('search_path=""' = any (p.proconfig), false)),
  0, 'every SECURITY DEFINER function in public has search_path fixed to an empty path');

-- every function in public (also invoker functions) has the fixed search_path
select is(
  (select count(*)::int from pg_catalog.pg_proc p
     join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not coalesce('search_path=""' = any (p.proconfig), false)),
  0, 'every function in public sets search_path to an empty path');

-- the listed functions exist
select has_function('public', f, 'function ' || f || ' exists')
  from unnest(array[
    'enforce_scale_lifecycle', 'validate_and_normalize_scale_insert', 'validate_share_link', 'set_updated_at',
    'maintain_response_count', 'create_catalog_link', 'track_item_edits', 'handle_new_user'
  ]) as f;

-- check triggers: SECURITY INVOKER (prosecdef = false), so current_user is the real caller
select is(
  (select p.prosecdef from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = f),
  false, f || ' is SECURITY INVOKER')
  from unnest(array[
    'enforce_scale_lifecycle', 'validate_and_normalize_scale_insert', 'validate_share_link', 'set_updated_at'
  ]) as f;

-- privileged-write triggers: SECURITY DEFINER with a fixed search_path, owned by postgres
select ok(
  p.prosecdef and 'search_path=""' = any (p.proconfig) and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres',
  p.proname || ' is SECURITY DEFINER, owned by postgres, search_path fixed')
  from pg_catalog.pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('maintain_response_count', 'create_catalog_link', 'track_item_edits', 'handle_new_user')
 order by p.proname;

-- the callable RPCs: definer except ping, owned by postgres
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and not p.prosecdef),
  array['enforce_pipeline_run_transition', 'enforce_scale_lifecycle', 'ping', 'set_updated_at', 'validate_and_normalize_scale_insert', 'validate_share_link'],
  'the only SECURITY INVOKER functions are the check triggers and ping');

select is(
  (select count(*)::int from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and pg_catalog.pg_get_userbyid(p.proowner) <> 'postgres'),
  0, 'every SECURITY DEFINER function is owned by postgres');

-- EXECUTE: nothing for the public role on any function in public
select is(
  (select count(*)::int from pg_catalog.pg_proc p, pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
    where p.pronamespace = 'public'::regnamespace and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  0, 'no function in public is executable by the public role');

-- anon and authenticated may execute only the documented RPCs
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')),
  array['catalog_list', 'catalog_scale', 'ping', 'resolve_share_link', 'submit_response'],
  'anon can execute exactly the documented RPCs');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')),
  array['answer_interrupt', 'catalog_list', 'catalog_scale', 'ping', 'resolve_share_link', 'submit_response'],
  'authenticated can execute exactly the documented RPCs');
select is(
  has_function_privilege('service_role', 'public.response_summary(uuid,integer)', 'execute'), true,
  'service_role can execute response_summary');

-- upsert_external_scale (SC-L2): definer, fixed search_path, service_role only
select ok(
  p.prosecdef and 'search_path=""' = any (p.proconfig) and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres',
  'upsert_external_scale is SECURITY DEFINER, owned by postgres, search_path fixed')
  from pg_catalog.pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname = 'upsert_external_scale';
select is(
  has_function_privilege('service_role', 'public.upsert_external_scale(uuid,text,text,text,text,timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.upsert_external_scale(uuid,text,text,text,text,timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.upsert_external_scale(uuid,text,text,text,text,timestamptz)', 'execute'),
  true, 'only service_role can execute upsert_external_scale');

-- attach_run_scale (SC-REP1): definer, fixed search_path, service_role only
select ok(
  p.prosecdef and 'search_path=""' = any (p.proconfig) and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres',
  'attach_run_scale is SECURITY DEFINER, owned by postgres, search_path fixed')
  from pg_catalog.pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname = 'attach_run_scale';
select is(
  has_function_privilege('service_role', 'public.attach_run_scale(uuid,jsonb,integer)', 'execute')
  and not has_function_privilege('anon', 'public.attach_run_scale(uuid,jsonb,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.attach_run_scale(uuid,jsonb,integer)', 'execute'),
  true, 'only service_role can execute attach_run_scale');

-- literature_research_entries (SC-L1): RLS, one SELECT policy, no public or anon privilege
select is((select relrowsecurity from pg_catalog.pg_class where oid = 'public.literature_research_entries'::regclass),
  true, 'literature_research_entries has RLS enabled');
select is(
  (select array_agg(policyname::text order by policyname) from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'literature_research_entries' and cmd = 'SELECT'
      and roles = array['authenticated']::name[]),
  array['literature_research_entries_select_own_run'],
  'literature_research_entries has only the authenticated SELECT policy');
select is(
  (select count(*)::int from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
    where c.oid = 'public.literature_research_entries'::regclass and a.grantee in (0, 'anon'::regrole)),
  0, 'literature_research_entries grants nothing to public or anon');

-- item_pool_entries (SC-IP1): RLS, one SELECT policy, no public or anon privilege
select is((select relrowsecurity from pg_catalog.pg_class where oid = 'public.item_pool_entries'::regclass),
  true, 'item_pool_entries has RLS enabled');
select is(
  (select array_agg(policyname::text order by policyname) from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'item_pool_entries' and cmd = 'SELECT'
      and roles = array['authenticated']::name[]),
  array['item_pool_entries_select_own_run'],
  'item_pool_entries has only the authenticated SELECT policy');
select is(
  (select count(*)::int from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
    where c.oid = 'public.item_pool_entries'::regclass and a.grantee in (0, 'anon'::regrole)),
  0, 'item_pool_entries grants nothing to public or anon');

select * from finish();
rollback;
