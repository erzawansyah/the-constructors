-- Task 10.22 / Req 16.23: supabase/seed.sql inserts no scale row.
-- Run after `supabase db reset`. Every other test runs in a rolled-back transaction,
-- so the table holds only what the seed left.
begin;
select plan(1);

select is((select count(*)::int from public.scales), 0, 'the seed inserted no scale row');

select * from finish();
rollback;
