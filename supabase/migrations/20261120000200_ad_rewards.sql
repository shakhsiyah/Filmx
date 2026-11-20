-- Ad rewards ledger: one row per credited reward, keyed by AdMob's
-- transaction_id so replayed SSV callbacks are naturally idempotent.
-- Also serves as the source of truth for daily rate limiting + revenue analytics.

create table if not exists public.ad_rewards (
  -- AdMob's transaction_id when sourced from SSV; a server-generated UUID when
  -- granted via the optimistic client path (source = 'local_grant').
  transaction_id      text primary key,
  user_id             uuid not null references auth.users (id) on delete cascade,

  -- How was this reward verified?
  --   admob_ssv  → AdMob server-side callback, signature validated.
  --   local_grant → authenticated client claimed completion, no SSV yet.
  source              text not null check (source in ('admob_ssv', 'local_grant')),
  signature_verified  boolean not null default false,

  -- What was granted.
  unit                text not null check (unit in ('coin_bonus', 'episode_unlock')),
  coin_amount         integer,   -- for coin_bonus
  episode_id          text,      -- for episode_unlock
  drama_id            text,      -- for episode_unlock (lookup convenience)

  -- AdMob metadata (populated when source = 'admob_ssv').
  reward_item         text,
  ad_network          text,
  country_code        text,

  created_at          timestamptz not null default now()
);

create index if not exists ad_rewards_user_created_idx
  on public.ad_rewards (user_id, created_at desc);

create index if not exists ad_rewards_created_idx
  on public.ad_rewards (created_at desc);

alter table public.ad_rewards enable row level security;

-- Users read their own rewards (for the Rewards tab history).
drop policy if exists ad_rewards_select_self on public.ad_rewards;
create policy ad_rewards_select_self on public.ad_rewards for select
  using (auth.uid() = user_id);

-- No insert/update/delete policy — only service_role (Edge Functions) writes.

-- Returns how many rewards THIS user has been granted today (UTC day).
-- Used by the mobile client for the "N of M free unlocks left today" label.
create or replace function public.ad_rewards_today_count(p_user_id uuid)
returns integer
language sql security definer
set search_path = public
as $func$
  select count(*)::int
  from public.ad_rewards
  where user_id = p_user_id
    and created_at >= date_trunc('day', (now() at time zone 'utc'));
$func$;

grant execute on function public.ad_rewards_today_count(uuid) to authenticated;
