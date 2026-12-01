-- Phase 1: Netflix-style multi-profile support.
--
-- A Supabase user owns 1–5 "account profiles". Each profile is a separate
-- viewing identity (name, avatar, is_kids). Phase 2 attaches profile_id to
-- favorites/watchlist/watch progress; Phase 1 just puts the model in place
-- so the picker screen works.
--
-- NOTE on naming: `public.profiles` is already taken by the per-user profile
-- record (display_name / VIP / referral code) from 20261117000100. This table
-- is the multi-tenancy layer on top of that — hence `account_profiles`.
--
-- Financial state (coin wallet, VIP, episode unlocks) stays at the user level
-- — profiles share billing, matching Netflix's "one subscription, many
-- watchers" model.

create table if not exists public.account_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  avatar_key text not null default 'default',
  is_kids boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists account_profiles_user_idx on public.account_profiles (user_id);

alter table public.account_profiles enable row level security;

drop policy if exists "account_profiles select own" on public.account_profiles;
create policy "account_profiles select own"
  on public.account_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "account_profiles insert own" on public.account_profiles;
create policy "account_profiles insert own"
  on public.account_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "account_profiles update own" on public.account_profiles;
create policy "account_profiles update own"
  on public.account_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "account_profiles delete own" on public.account_profiles;
create policy "account_profiles delete own"
  on public.account_profiles for delete
  using (auth.uid() = user_id);

-- Keep updated_at fresh on any UPDATE. Phase 2 downstream features may care
-- about "when did this profile last change its name".
create or replace function public.touch_account_profiles_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists account_profiles_touch_updated_at on public.account_profiles;
create trigger account_profiles_touch_updated_at
  before update on public.account_profiles
  for each row execute function public.touch_account_profiles_updated_at();

-- Netflix caps at 5. Enforce the same here so the UI never has to worry about
-- a sixth profile silently succeeding.
create or replace function public.enforce_account_profile_cap()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.account_profiles where user_id = new.user_id) >= 5 then
    raise exception 'profile_limit_reached';
  end if;
  return new;
end;
$$;

drop trigger if exists account_profiles_enforce_cap on public.account_profiles;
create trigger account_profiles_enforce_cap
  before insert on public.account_profiles
  for each row execute function public.enforce_account_profile_cap();

-- Last-profile guard. Deleting your only profile would strand you on the
-- picker screen with no way to enter the app. The client auto-creates a
-- 'You' profile on first login, but we also enforce it here so an
-- adversarial client can't leave the account empty.
create or replace function public.enforce_min_one_account_profile()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.account_profiles where user_id = old.user_id) <= 1 then
    raise exception 'last_profile_cannot_delete';
  end if;
  return old;
end;
$$;

drop trigger if exists account_profiles_enforce_min_one on public.account_profiles;
create trigger account_profiles_enforce_min_one
  before delete on public.account_profiles
  for each row execute function public.enforce_min_one_account_profile();
