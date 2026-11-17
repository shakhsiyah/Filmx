-- Profiles, preferences, and device registrations.
-- Everything here is user-owned and gated by RLS (see policies migration).

-- === profiles ===========================================================
-- One row per auth.users entry. Created by trigger when a user signs up.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  country_code text,            -- ISO 3166-1 alpha-2
  preferred_language text,      -- BCP-47
  date_of_birth date,
  is_vip boolean not null default false,
  vip_expires_at timestamptz,
  referral_code text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_is_vip_idx on public.profiles (is_vip) where is_vip;
create index if not exists profiles_vip_expires_idx on public.profiles (vip_expires_at) where vip_expires_at is not null;

-- === user_preferences ===================================================
-- Flexible JSON bag + a few first-class columns for things we query often.
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  autoplay_next boolean not null default true,
  default_quality text not null default 'auto' check (default_quality in ('auto','480p','720p','1080p')),
  default_subtitle_language text,
  notifications jsonb not null default '{}'::jsonb,
  content_languages text[] not null default array[]::text[],
  mature_content_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- === user_devices =======================================================
-- Push tokens + device fingerprints.
create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  platform text not null check (platform in ('ios','android','web')),
  expo_push_token text,
  model text,
  os_version text,
  app_version text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create index if not exists user_devices_user_id_idx on public.user_devices (user_id);
create index if not exists user_devices_push_token_idx on public.user_devices (expo_push_token) where expo_push_token is not null;

-- === auto-create profile on signup =====================================
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, referral_code)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    -- random 8-char referral code, retry on collision via a trigger loop is overkill for a PoC
    upper(substr(encode(gen_random_bytes(6), 'base64'), 1, 8))
  )
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- === updated_at touch ===================================================
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at before update on public.user_preferences
  for each row execute function public.set_updated_at();
