-- interviewer-agent task 4.1: interrupts.purpose and open_interrupt(p_purpose).
-- Synthetic fixtures, TEST ONLY values. Runs in a rolled-back transaction.
begin;
select plan(13);

-- Column shape.
select has_column('public', 'interrupts', 'purpose', 'interrupts.purpose exists');
select col_type_is('public', 'interrupts', 'purpose', 'text', 'interrupts.purpose is text');
select col_is_null('public', 'interrupts', 'purpose', 'interrupts.purpose is nullable');

-- Signatures.
select ok(to_regprocedure('public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb)') is null,
  'the 7-argument open_interrupt no longer exists');
select ok(to_regprocedure('public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)') is not null,
  'the 8-argument open_interrupt exists');

-- Grants and security attributes of the new signature.
select ok(has_function_privilege('service_role',
    'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure, 'EXECUTE'),
  'service_role has EXECUTE');
select ok(not has_function_privilege('authenticated',
    'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon',
    'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('public',
    'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure, 'EXECUTE'),
  'public, anon and authenticated have no EXECUTE');
select ok((select prosecdef from pg_proc
    where oid = 'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure),
  'open_interrupt is SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
    where oid = 'public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)'::regprocedure),
  'open_interrupt search_path is empty');

-- Fixtures: two running runs claimed by worker 'w1'.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');
insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
select id, 'w1', null, now() from public.pipeline_runs;

create temp table ids (k text primary key, v uuid);
grant all on ids to service_role;

set local role service_role;

insert into ids values ('p1',
  public.start_attempt('00000000-0000-0000-0000-0000000000a1', 'w1', 'interviewer', 1, 0, false));
insert into ids values ('p2',
  public.start_attempt('00000000-0000-0000-0000-0000000000a2', 'w1', 'interviewer', 1, 0, false));

-- Purpose stored.
select is(
  public.open_interrupt('00000000-0000-0000-0000-0000000000a1', 'w1', (select v from ids where k = 'p1'),
    'interviewer', 'Q?', null, '{"nextStage":"interviewer"}'::jsonb, 'clinical_gate'),
  true, 'open_interrupt with a purpose returns true');
select is(
  (select purpose from public.interrupts where run_id = '00000000-0000-0000-0000-0000000000a1'),
  'clinical_gate', 'the purpose is stored unchanged');

-- Call without purpose accepted (default null).
select is(
  public.open_interrupt('00000000-0000-0000-0000-0000000000a2', 'w1', (select v from ids where k = 'p2'),
    'interviewer', 'Q?', null, '{"nextStage":"interviewer"}'::jsonb),
  true, 'open_interrupt without a purpose returns true');
select is(
  (select purpose from public.interrupts where run_id = '00000000-0000-0000-0000-0000000000a2'),
  null, 'the purpose is null when omitted');

select * from finish();
rollback;
