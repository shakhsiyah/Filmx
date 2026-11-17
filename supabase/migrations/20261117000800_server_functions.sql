-- SECURITY DEFINER functions the mobile app calls through PostgREST/supabase-js
-- to perform operations that MUST NOT be writable directly (coin spend, unlock).
--
-- These run with elevated privileges but check auth.uid() themselves so each
-- user can only act on their own data.

-- Spend coins to unlock a single episode. Atomic: refuses if balance would go
-- below zero. Idempotent per (user, episode) — a second call returns the
-- existing unlock row instead of charging again.
create or replace function public.unlock_episode_with_coins(
  p_drama_id text,
  p_episode_id text,
  p_cost integer
) returns public.episode_unlocks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_unlock public.episode_unlocks;
  v_balance integer;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;
  if p_cost < 0 then
    raise exception 'invalid cost';
  end if;

  -- Idempotency: return existing unlock if we already have one.
  select * into v_unlock from public.episode_unlocks
    where user_id = v_user and episode_id = p_episode_id;
  if found then
    return v_unlock;
  end if;

  -- Lock the wallet row to prevent double-spend under concurrency.
  select balance into v_balance from public.coin_wallets
    where user_id = v_user for update;

  if v_balance is null then
    raise exception 'wallet not found';
  end if;
  if v_balance < p_cost then
    raise exception 'insufficient_coins';
  end if;

  -- Deduct via the ledger; trigger keeps coin_wallets.balance in sync.
  insert into public.coin_transactions (user_id, delta, reason, reference_id)
    values (v_user, -p_cost, 'episode_unlock', p_episode_id);

  insert into public.episode_unlocks (user_id, drama_id, episode_id, source, coins_spent)
    values (v_user, p_drama_id, p_episode_id, 'coins', p_cost)
  returning * into v_unlock;

  return v_unlock;
end;
$$;

revoke all on function public.unlock_episode_with_coins(text, text, integer) from public;
grant execute on function public.unlock_episode_with_coins(text, text, integer) to authenticated;

-- Claim a reward task. Idempotent per (user, task, period_key).
create or replace function public.claim_reward_task(
  p_task_id text,
  p_task_kind text,
  p_period_key text,
  p_reward_coins integer
) returns public.reward_claims
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_claim public.reward_claims;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;
  if p_reward_coins < 0 then
    raise exception 'invalid reward';
  end if;

  select * into v_claim from public.reward_claims
    where user_id = v_user and task_id = p_task_id
      and (period_key is not distinct from p_period_key);
  if found then
    return v_claim;
  end if;

  insert into public.reward_claims (user_id, task_id, task_kind, period_key, coins_awarded)
    values (v_user, p_task_id, p_task_kind, p_period_key, p_reward_coins)
    returning * into v_claim;

  if p_reward_coins > 0 then
    insert into public.coin_transactions (user_id, delta, reason, reference_id)
      values (v_user, p_reward_coins, 'reward_task', p_task_id);
  end if;

  return v_claim;
end;
$$;

revoke all on function public.claim_reward_task(text, text, text, integer) from public;
grant execute on function public.claim_reward_task(text, text, text, integer) to authenticated;

-- Upsert a watch_history row with the latest progress. Mobile app calls this
-- every N seconds to persist playback position. Idempotent and cheap.
create or replace function public.record_watch_progress(
  p_drama_id text,
  p_episode_id text,
  p_episode_number integer,
  p_progress_seconds integer,
  p_duration_seconds integer
) returns public.watch_history
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.watch_history;
  v_completed boolean;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;

  v_completed := p_duration_seconds > 0
    and p_progress_seconds >= (p_duration_seconds - 5);

  insert into public.watch_history (
    user_id, drama_id, episode_id, episode_number,
    progress_seconds, duration_seconds, completed, last_watched_at
  )
  values (
    v_user, p_drama_id, p_episode_id, p_episode_number,
    greatest(p_progress_seconds, 0), greatest(p_duration_seconds, 0), v_completed, now()
  )
  on conflict (user_id, episode_id) do update
    set progress_seconds = greatest(excluded.progress_seconds, watch_history.progress_seconds),
        duration_seconds = greatest(excluded.duration_seconds, watch_history.duration_seconds),
        episode_number = excluded.episode_number,
        completed = watch_history.completed or excluded.completed,
        last_watched_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.record_watch_progress(text, text, integer, integer, integer) from public;
grant execute on function public.record_watch_progress(text, text, integer, integer, integer) to authenticated;
