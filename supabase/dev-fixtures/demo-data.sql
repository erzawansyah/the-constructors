-- Demo_Fixture (ui-shell task 13.1, Requirement 12). TEST ONLY, development only.
--
-- Loads demo rows into the LOCAL Supabase database. It is not a migration, not
-- part of supabase/seed.sql and not listed in supabase/config.jsonc; it is never
-- pushed to Supabase Cloud. It holds no password and no key.
--
-- Run it through the container's psql (see supabase/README.md, "Local demo data"):
--   psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction \
--        -v creator_email=you@example.com -f demo-data.sql
--
-- Idempotent: every row has a fixed id and `on conflict (id) do nothing`, so a
-- second run adds no duplicate. Every text below is marked "TEST ONLY"; nothing
-- here is a real item, citation, DOI or license claim.

-- Top-level guard: stop (ON_ERROR_STOP aborts, nothing is inserted) when the
-- email parameter is missing.
\if :{?creator_email}
\else
  \echo 'creator_email is required: pass -v creator_email=<email>'
  select 1/0;
\endif

-- psql substitutes :'creator_email' only outside quoted text, so the value is
-- copied into a custom setting here and read inside the DO block.
select set_config('app.creator_email', :'creator_email', false);

do $$
declare
  v_email text := current_setting('app.creator_email', true);
  v_creator uuid;
  c_scale constant uuid := 'd0d0d0d0-0000-4000-8000-000000000001';
  c_external constant uuid := 'd0d0d0d0-0000-4000-8000-000000000002';
  c_link constant uuid := 'd0d0d0d0-0000-4000-8000-000000000003';
begin
  if v_email is null or v_email = '' then
    raise exception 'demo fixture: creator_email is empty';
  end if;

  select u.id into v_creator from auth.users u where u.email = v_email;
  if v_creator is null then
    raise exception 'demo fixture: no local Creator account with email %', v_email;
  end if;

  -- Published app-built scale. validity_tier is set below, as service_role.
  insert into public.scales (
    id, name, construct_name, source_type, status,
    items, dimensions, response_format,
    creator_id, creator_role, data_policy
  ) values (
    c_scale,
    'TEST ONLY demo scale',
    'TEST ONLY demo construct',
    'app_built',
    'published',
    jsonb_build_array(
      jsonb_build_object('id', 'test-only-item-1', 'text', 'TEST ONLY item 1', 'dimension', 'TEST ONLY dimension A', 'reverse_keyed', false),
      jsonb_build_object('id', 'test-only-item-2', 'text', 'TEST ONLY item 2', 'dimension', 'TEST ONLY dimension A', 'reverse_keyed', false),
      jsonb_build_object('id', 'test-only-item-3', 'text', 'TEST ONLY item 3', 'dimension', 'TEST ONLY dimension B', 'reverse_keyed', false),
      jsonb_build_object('id', 'test-only-item-4', 'text', 'TEST ONLY item 4', 'dimension', 'TEST ONLY dimension B', 'reverse_keyed', false)
    ),
    jsonb_build_array(
      jsonb_build_object('name', 'TEST ONLY dimension A', 'definition', 'TEST ONLY definition A', 'indicators', jsonb_build_array('TEST ONLY indicator A')),
      jsonb_build_object('name', 'TEST ONLY dimension B', 'definition', 'TEST ONLY definition B', 'indicators', jsonb_build_array('TEST ONLY indicator B'))
    ),
    jsonb_build_object(
      'min_option', 1,
      'max_option', 5,
      'options', jsonb_build_array(
        jsonb_build_object('value', 1, 'label', 'TEST ONLY option 1'),
        jsonb_build_object('value', 2, 'label', 'TEST ONLY option 2'),
        jsonb_build_object('value', 3, 'label', 'TEST ONLY option 3'),
        jsonb_build_object('value', 4, 'label', 'TEST ONLY option 4'),
        jsonb_build_object('value', 5, 'label', 'TEST ONLY option 5')
      )
    ),
    v_creator, 'scientist', 'research'
  ) on conflict (id) do nothing;

  -- One share-purpose link; the database generates the token.
  insert into public.share_links (id, scale_id, purpose)
  values (c_link, c_scale, 'share')
  on conflict (id) do nothing;

  -- Published external scale: citation fields only, no items, no catalog link.
  insert into public.scales (
    id, name, construct_name, source_type, status,
    citation, doi, verification_note, license_status
  ) values (
    c_external,
    'TEST ONLY external scale',
    'TEST ONLY external construct',
    'external',
    'published',
    'TEST ONLY citation',
    'TEST ONLY doi',
    'TEST ONLY verification note',
    'unknown'
  ) on conflict (id) do nothing;
end
$$;

-- validity_tier is written only by service_role (or definer code).
set local role service_role;
update public.scales
   set validity_tier = 3
 where id = 'd0d0d0d0-0000-4000-8000-000000000001'
   and validity_tier is distinct from 3;
reset role;

select token as demo_share_token
  from public.share_links
 where scale_id = 'd0d0d0d0-0000-4000-8000-000000000001'
   and purpose = 'share';
