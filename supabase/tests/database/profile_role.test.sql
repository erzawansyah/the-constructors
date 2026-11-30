-- Task 10.19 / Req 16.20, 16.20a-16.20c: profile roles and handle_new_user.
begin;
select plan(8);

-- direct profile insert with the value 'respondent' is rejected
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000009', 'direct@example.invalid');
delete from public.user_profiles where id = '00000000-0000-0000-0000-000000000009';
select throws_ok(
  $$insert into public.user_profiles (id, role) values ('00000000-0000-0000-0000-000000000009', 'respondent')$$,
  '23514', 'new row for relation "user_profiles" violates check constraint "user_profiles_role_check"',
  'a direct profile insert with role respondent is rejected');

-- handle_new_user, called by an insert into auth.users as postgres
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000001', 'sci@example.invalid',  '{"role":"scientist"}'),
  ('00000000-0000-0000-0000-000000000002', 'biz@example.invalid',  '{"role":"business"}'),
  ('00000000-0000-0000-0000-000000000003', 'none@example.invalid', '{}'),
  ('00000000-0000-0000-0000-000000000004', 'resp@example.invalid', '{"role":"respondent"}'),
  ('00000000-0000-0000-0000-000000000005', 'bad@example.invalid',  '{"role":"invalid"}');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000006', 'nometa@example.invalid');

select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000001'), 'scientist',
  'signup role scientist gives profile role scientist');
select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000002'), 'business',
  'signup role business gives profile role business');
select is((select count(*)::int from public.user_profiles where id = '00000000-0000-0000-0000-000000000003'), 1,
  'a profile exists when the signup metadata has no role');
select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000003'), null,
  'no signup role gives a null profile role');
select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000004'), null,
  'signup role respondent gives a null profile role');
select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000005'), null,
  'signup role invalid gives a null profile role');
select is((select role from public.user_profiles where id = '00000000-0000-0000-0000-000000000006'), null,
  'no signup metadata at all gives a null profile role');

select * from finish();
rollback;
