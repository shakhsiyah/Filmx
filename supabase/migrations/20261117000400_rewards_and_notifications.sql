-- Rewards: claims + referrals. Notifications: user-facing inbox + preferences.
--
-- Reward task definitions live in Payload (reward-tasks collection).
-- Supabase stores claim records and reconciles coins via coin_transactions.

-- === reward_claims ======================================================
create table if not exists public.reward_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,                       -- references Payload reward-tasks document id
  task_kind text not null,                     -- denormalised for faster lookups ('daily_checkin', etc.)
  period_key text,                             -- e.g. '2026-11-17' for daily tasks, '2026-W46' for weekly
  coins_awarded integer not null default 0 check (coins_awarded >= 0),
  claimed_at timestamptz not null default now(),
  unique (user_id, task_id, period_key)
);

create index if not exists reward_claims_user_claimed_idx on public.reward_claims (user_id, claimed_at desc);

-- === referral_codes =====================================================
-- Each user has a unique referral code; the code itself also lives on profiles
-- for faster lookups, but this table enables disabling individual codes without
-- touching the profile row.
create table if not exists public.referral_codes (
  code text primary key,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists referral_codes_owner_idx on public.referral_codes (owner_user_id);

-- === referrals ==========================================================
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid not null references auth.users(id) on delete cascade,
  code text not null references public.referral_codes(code),
  status text not null default 'pending' check (status in ('pending','qualified','rewarded','cancelled')),
  reward_coins integer not null default 0,
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  unique (referred_user_id)
);

create index if not exists referrals_referrer_idx on public.referrals (referrer_user_id);

-- === notifications ======================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in (
    'new_episode','drama_released','reward_earned','coin_received',
    'vip_expiring','promo','system'
  )),
  title text not null,
  body text,
  action_type text,                            -- 'drama','episode','url','vip','coins'
  action_target text,                          -- Payload id / URL / etc.
  image_url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id) where read_at is null;

-- === notification_preferences ===========================================
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default true,
  email_enabled boolean not null default true,
  new_episodes boolean not null default true,
  new_dramas boolean not null default true,
  rewards boolean not null default true,
  promotions boolean not null default true,
  vip_updates boolean not null default true,
  updated_at timestamptz not null default now()
);

drop trigger if exists notification_prefs_set_updated_at on public.notification_preferences;
create trigger notification_prefs_set_updated_at before update on public.notification_preferences
  for each row execute function public.set_updated_at();
