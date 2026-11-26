-- Progress + claimability lookups for reward tasks beyond daily check-in.
--
-- Each task kind resolves to a different source-of-truth:
--   profile_complete : public.profiles (display_name + avatar_url set)
--   referral         : count of successful referrals (migrations may add
--                      a public.referrals table later; falls back to 0)
--   watch_minutes    : sum of watch_history.progress_seconds today / 60
--   watch_episodes   : count of distinct episodes watched today
--
-- Called from the mobile Rewards screen per task to show a progress bar
-- and swap Go → Claim +N when complete. Idempotency for the actual
-- credit is still enforced by public.claim_reward_task's unique
-- (user_id, task_id, period_key) constraint.
--
-- period_key convention:
--   one-shot tasks (profile_complete, referral) → null
--   daily tasks (watch_minutes, watch_episodes) → UTC date YYYY-MM-DD
--   weekly tasks → ISO week like 2026-W48

create or replace function public.reward_task_progress(
  p_task_id text,
  p_task_kind text,
  p_target integer,
  p_cooldown text default 'none'
)
returns table (
  progress integer,
  target integer,
  claimable boolean,
  period_key text,
  already_claimed boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_period_key text;
  v_progress integer := 0;
  v_target integer := greatest(coalesce(p_target, 1), 1);
  v_claimed boolean := false;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;

  -- Derive the period key based on cooldown. Must match what
  -- claim_reward_task is called with so the uniqueness enforcement works.
  v_period_key := case p_cooldown
    when 'daily'  then to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD')
    when 'weekly' then to_char(now() at time zone 'utc', 'IYYY-"W"IW')
    else null
  end;

  -- Progress per kind.
  if p_task_kind = 'profile_complete' then
    select case
      when coalesce(nullif(trim(p.display_name), ''), '') <> ''
        and coalesce(nullif(trim(p.avatar_url), ''), '') <> ''
      then 1 else 0 end
    into v_progress
    from public.profiles p where p.id = v_user;
    v_progress := coalesce(v_progress, 0);

  elsif p_task_kind = 'referral' then
    -- No referrals table yet in this project — read from coin_transactions
    -- as a conservative heuristic (any 'referral_bonus' row counts).
    -- Replace with a direct referrals table query when one exists.
    select count(*)::int into v_progress
    from public.coin_transactions
    where user_id = v_user and reason = 'referral_bonus';

  elsif p_task_kind = 'watch_minutes' then
    select coalesce(sum(least(w.progress_seconds, nullif(w.duration_seconds, 0))), 0) / 60
    into v_progress
    from public.watch_history w
    where w.user_id = v_user
      and w.last_watched_at >= (now() at time zone 'utc')::date;

  elsif p_task_kind = 'watch_episodes' then
    select count(distinct w.episode_id)::int into v_progress
    from public.watch_history w
    where w.user_id = v_user
      and w.last_watched_at >= (now() at time zone 'utc')::date
      and w.progress_seconds > 0;

  else
    -- Unknown kind — return 0 so the UI shows no progress bar and the
    -- Go button keeps its default behaviour (navigate only).
    v_progress := 0;
  end if;

  v_claimed := exists (
    select 1 from public.reward_claims
    where user_id = v_user and task_id = p_task_id
      and (period_key is not distinct from v_period_key)
  );

  progress := v_progress;
  target := v_target;
  claimable := (v_progress >= v_target) and not v_claimed;
  period_key := v_period_key;
  already_claimed := v_claimed;
  return next;
end;
$$;

grant execute on function public.reward_task_progress(text, text, integer, text) to authenticated;
