-- ui-shell task 3.4 / Req 15.2, 15.3, 15.5: required response option labels.
-- The rule lives in public.validate_and_normalize_scale_insert() (migration
-- 20261130123723_respondent_feedback_and_option_labels.sql), bound by the
-- trigger scales_00_validate_and_normalize before insert or update on
-- public.scales. A missing, non-string or empty-string label is rejected with
-- check_violation (23514) and the message
-- 'each response option needs a non-empty string label'.
--
-- All fixtures are synthetic (TEST ONLY). The scales are external scales without
-- items, inserted as service_role (the only role that inserts external scales),
-- so only the response_format check is under test.
begin;
select plan(17);

set local role service_role;

-- Acceptance (Req 15.3): every option carries a non-empty string label.
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, response_format)
    values ('0b000000-0000-0000-0000-000000000001', 'TEST ONLY labeled', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":3,"options":[
         {"value":1,"label":"TEST ONLY one"},
         {"value":2,"label":"TEST ONLY two"},
         {"value":3,"label":"TEST ONLY three"}]}')$$,
  'insert with a fully labeled response format is accepted');
select is(
  (select jsonb_agg(o ->> 'label' order by (o ->> 'value')::numeric)
     from public.scales s, jsonb_array_elements(s.response_format -> 'options') o
    where s.id = '0b000000-0000-0000-0000-000000000001'),
  '["TEST ONLY one","TEST ONLY two","TEST ONLY three"]'::jsonb,
  'the accepted labels are stored unchanged');
select lives_ok(
  $$update public.scales set response_format =
      '{"min_option":0,"max_option":1,"options":[
         {"value":0,"label":"TEST ONLY no"},
         {"value":1,"label":"TEST ONLY yes"}]}'
    where id = '0b000000-0000-0000-0000-000000000001'$$,
  'update to a fully labeled response format is accepted');
select is(
  (select response_format -> 'options' -> 1 ->> 'label' from public.scales
    where id = '0b000000-0000-0000-0000-000000000001'),
  'TEST ONLY yes',
  'the updated labels are stored');

-- Rejection on insert (Req 15.2). One bad option among labeled ones is enough.
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY missing label', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY one"},{"value":2}]}')$$,
  '23514', 'each response option needs a non-empty string label',
  'insert: an option without a label is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY numeric label', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":1},{"value":2,"label":"TEST ONLY two"}]}')$$,
  '23514', 'each response option needs a non-empty string label',
  'insert: a numeric label is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY null label', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":null},{"value":2,"label":"TEST ONLY two"}]}')$$,
  '23514', 'each response option needs a non-empty string label',
  'insert: a JSON null label is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY object label', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":{"text":"TEST ONLY"}},{"value":2,"label":"TEST ONLY two"}]}')$$,
  '23514', 'each response option needs a non-empty string label',
  'insert: an object label is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY empty label', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY one"},{"value":2,"label":""}]}')$$,
  '23514', 'each response option needs a non-empty string label',
  'insert: an empty-string label is rejected');
select is(
  (select count(*)::integer from public.scales where name like 'TEST ONLY % label'),
  0,
  'no rejected insert stored a row');

-- Rejection on update (Req 15.2).
select throws_ok(
  $$update public.scales set response_format =
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY one"},{"value":2}]}'
    where id = '0b000000-0000-0000-0000-000000000001'$$,
  '23514', 'each response option needs a non-empty string label',
  'update: an option without a label is rejected');
select throws_ok(
  $$update public.scales set response_format =
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":true},{"value":2,"label":"TEST ONLY two"}]}'
    where id = '0b000000-0000-0000-0000-000000000001'$$,
  '23514', 'each response option needs a non-empty string label',
  'update: a boolean label is rejected');
select throws_ok(
  $$update public.scales set response_format =
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":null},{"value":2,"label":"TEST ONLY two"}]}'
    where id = '0b000000-0000-0000-0000-000000000001'$$,
  '23514', 'each response option needs a non-empty string label',
  'update: a JSON null label is rejected');
select throws_ok(
  $$update public.scales set response_format =
      '{"min_option":1,"max_option":2,"options":[{"value":1,"label":""},{"value":2,"label":"TEST ONLY two"}]}'
    where id = '0b000000-0000-0000-0000-000000000001'$$,
  '23514', 'each response option needs a non-empty string label',
  'update: an empty-string label is rejected');
-- An update that leaves response_format untouched still runs the trigger, so a
-- stored labeled format keeps passing.
select lives_ok(
  $$update public.scales set name = 'TEST ONLY renamed' where id = '0b000000-0000-0000-0000-000000000001'$$,
  'update of another column on a labeled scale is accepted');
select is(
  (select response_format -> 'options' -> 0 ->> 'label' from public.scales
    where id = '0b000000-0000-0000-0000-000000000001'),
  'TEST ONLY no',
  'rejected updates left the stored labels unchanged');

-- Existing check still runs first (Req 15.1): an option without a numeric value
-- reports the value message, not the label message.
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, response_format)
    values ('TEST ONLY no value', 'TEST ONLY construct', 'external',
      '{"min_option":1,"max_option":2,"options":[{"label":"TEST ONLY one"},{"value":2,"label":"TEST ONLY two"}]}')$$,
  '23514', 'each response option must be an object with a numeric value',
  'an option without a numeric value still fails the existing value check');

select * from finish();
rollback;
