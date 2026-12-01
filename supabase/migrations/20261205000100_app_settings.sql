-- Admin-tunable platform settings.
--
-- Single key/value table for configuration that must be read by Postgres
-- triggers, Edge Functions, and the mobile client. Payload is the admin UI
-- on top; its afterChange hooks POST to admin-update-setting which upserts
-- here under service role.
--
-- Current keys:
--   max_profiles_per_account (int) — Netflix-style profile cap. Enforced by
--     account_profiles_enforce_cap trigger. Default 5.

create table if not exists public.app_settings (
  key text primary key,
  value_int integer,
  value_text text,
  value_bool boolean,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

-- Public read: the mobile client fetches settings on cold start without a
-- Supabase session (anon only). Writes are service-role only — no INSERT /
-- UPDATE policy is defined, so authenticated users can't mutate.
drop policy if exists "app_settings read anon" on public.app_settings;
create policy "app_settings read anon"
  on public.app_settings for select
  using (true);

-- Seed the profile cap. Idempotent — safe to re-run.
insert into public.app_settings (key, value_int)
values ('max_profiles_per_account', 5)
on conflict (key) do nothing;


-- Replace the hard-coded cap with a lookup against app_settings. If the
-- row is missing, fall back to 5 so the trigger never blocks on a config
-- gap.
create or replace function public.enforce_account_profile_cap()
returns trigger language plpgsql as $$
declare
  v_max int;
begin
  select coalesce(
    (select value_int from public.app_settings where key = 'max_profiles_per_account'),
    5
  ) into v_max;

  if v_max < 1 then v_max := 1; end if;

  if (select count(*) from public.account_profiles where user_id = new.user_id) >= v_max then
    raise exception 'profile_limit_reached';
  end if;
  return new;
end;
$$;
