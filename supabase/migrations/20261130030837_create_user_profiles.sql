-- Task 2.2: Creator profiles.
-- Spec: requirements 4.1, 4.2.
--
-- One profile per Creator. The role is only a default for new requests; each
-- scale stores its own creator_role. There is no 'respondent' value: respondents
-- are anonymous and have no profile.
-- The profile row is created by the handle_new_user trigger (trigger migration).

create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text,
  organization text,
  preferred_language text,
  email_notifications boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint user_profiles_role_check check (role is null or role in ('scientist', 'business'))
);

comment on table public.user_profiles is
  'One row per Creator (auth user). role is scientist, business or null; never respondent.';
