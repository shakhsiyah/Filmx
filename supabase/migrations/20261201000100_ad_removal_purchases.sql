-- Phase 2: persistent ad-removal purchases.
--
-- Users can spend coins to watch a specific episode without ads. Distinct
-- from episode_unlocks (content access) — a user can buy ad-removal on an
-- episode they already have content access to (e.g. a free episode). We
-- keep this in its own table so content-unlock queries don't accidentally
-- treat an ad-removal row as "owns content".

create table if not exists public.episode_ad_removals (
  user_id uuid not null references auth.users(id) on delete cascade,
  episode_id text not null,
  coins_spent integer not null default 0 check (coins_spent >= 0),
  purchased_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);

create index if not exists episode_ad_removals_user_idx
  on public.episode_ad_removals (user_id);

alter table public.episode_ad_removals enable row level security;

-- Users read their own purchases; inserts happen only via SECURITY DEFINER
-- RPC under service_role (no direct INSERT policy).
drop policy if exists "ad_removals select own" on public.episode_ad_removals;
create policy "ad_removals select own"
  on public.episode_ad_removals for select
  using (auth.uid() = user_id);


-- Allow 'ad_removal' as a valid reason in the coin ledger.
alter table public.coin_transactions
  drop constraint if exists coin_transactions_reason_check;
alter table public.coin_transactions
  add constraint coin_transactions_reason_check
  check (reason in (
    'purchase','reward_task','daily_checkin','referral_bonus',
    'episode_unlock','admin_adjustment','refund','gift','promo',
    'ad_removal'
  ));


-- === remove_episode_ads_server =========================================
-- Service-role only. Debits the wallet via coin_transactions (the existing
-- coin_tx_apply trigger propagates the balance change) and records the
-- purchase. Idempotent: re-calling returns the existing row without a
-- second charge.
create or replace function public.remove_episode_ads_server(
  p_user_id uuid,
  p_episode_id text,
  p_cost integer
) returns public.episode_ad_removals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.episode_ad_removals;
  v_balance integer;
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;
  if p_cost < 0 then
    raise exception 'invalid cost';
  end if;

  select * into v_row from public.episode_ad_removals
    where user_id = p_user_id and episode_id = p_episode_id;
  if found then
    return v_row;
  end if;

  -- Lock wallet row to prevent double-spend under concurrency.
  select balance into v_balance from public.coin_wallets
    where user_id = p_user_id for update;

  if v_balance is null then
    raise exception 'wallet not found';
  end if;
  if v_balance < p_cost then
    raise exception 'insufficient_coins';
  end if;

  if p_cost > 0 then
    insert into public.coin_transactions (user_id, delta, reason, reference_id)
      values (p_user_id, -p_cost, 'ad_removal', p_episode_id);
  end if;

  insert into public.episode_ad_removals (user_id, episode_id, coins_spent)
    values (p_user_id, p_episode_id, p_cost)
    returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.remove_episode_ads_server(uuid, text, integer) from public;
revoke all on function public.remove_episode_ads_server(uuid, text, integer) from anon;
revoke all on function public.remove_episode_ads_server(uuid, text, integer) from authenticated;
grant execute on function public.remove_episode_ads_server(uuid, text, integer) to service_role;
