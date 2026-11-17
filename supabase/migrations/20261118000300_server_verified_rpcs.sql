-- Server-only variants of unlock_episode_with_coins and claim_reward_task.
-- These accept p_user_id as an argument (instead of using auth.uid()) so they
-- can be called from Edge Functions running under the service role.
--
-- Edge Functions fetch the real price/reward from Payload BEFORE calling these,
-- closing the F1/F2 vulnerabilities where the mobile client could pass
-- arbitrary p_cost or p_reward_coins.
--
-- The old RPCs (unlock_episode_with_coins, claim_reward_task) are left in
-- place for one release window to avoid breaking mobile clients that haven't
-- updated yet. See docs/security-audit.md for the follow-up revoke step.

-- === unlock_episode_server ============================================
create or replace function public.unlock_episode_server(
  p_user_id uuid,
  p_drama_id text,
  p_episode_id text,
  p_cost integer
) returns public.episode_unlocks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unlock public.episode_unlocks;
  v_balance integer;
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;
  if p_cost < 0 then
    raise exception 'invalid cost';
  end if;

  -- Idempotency: return existing unlock if we already have one.
  select * into v_unlock from public.episode_unlocks
    where user_id = p_user_id and episode_id = p_episode_id;
  if found then
    return v_unlock;
  end if;

  -- Lock the wallet row to prevent double-spend under concurrency.
  select balance into v_balance from public.coin_wallets
    where user_id = p_user_id for update;

  if v_balance is null then
    raise exception 'wallet not found';
  end if;
  if v_balance < p_cost then
    raise exception 'insufficient_coins';
  end if;

  insert into public.coin_transactions (user_id, delta, reason, reference_id)
    values (p_user_id, -p_cost, 'episode_unlock', p_episode_id);

  insert into public.episode_unlocks (user_id, drama_id, episode_id, source, coins_spent)
    values (p_user_id, p_drama_id, p_episode_id, 'coins', p_cost)
  returning * into v_unlock;

  return v_unlock;
end;
$$;

-- Service-role only — revoke everyone else.
revoke all on function public.unlock_episode_server(uuid, text, text, integer) from public;
revoke all on function public.unlock_episode_server(uuid, text, text, integer) from anon;
revoke all on function public.unlock_episode_server(uuid, text, text, integer) from authenticated;
grant execute on function public.unlock_episode_server(uuid, text, text, integer) to service_role;


-- === claim_reward_server =============================================
create or replace function public.claim_reward_server(
  p_user_id uuid,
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
  v_claim public.reward_claims;
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;
  if p_reward_coins < 0 then
    raise exception 'invalid reward';
  end if;

  select * into v_claim from public.reward_claims
    where user_id = p_user_id and task_id = p_task_id
      and (period_key is not distinct from p_period_key);
  if found then
    return v_claim;
  end if;

  insert into public.reward_claims (user_id, task_id, task_kind, period_key, coins_awarded)
    values (p_user_id, p_task_id, p_task_kind, p_period_key, p_reward_coins)
    returning * into v_claim;

  if p_reward_coins > 0 then
    insert into public.coin_transactions (user_id, delta, reason, reference_id)
      values (p_user_id, p_reward_coins, 'reward_task', p_task_id);
  end if;

  return v_claim;
end;
$$;

revoke all on function public.claim_reward_server(uuid, text, text, text, integer) from public;
revoke all on function public.claim_reward_server(uuid, text, text, text, integer) from anon;
revoke all on function public.claim_reward_server(uuid, text, text, text, integer) from authenticated;
grant execute on function public.claim_reward_server(uuid, text, text, text, integer) to service_role;
