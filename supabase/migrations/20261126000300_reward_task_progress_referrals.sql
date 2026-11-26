-- Follow-up to 20261126000200: swap the conservative coin_transactions
-- heuristic for the real public.referrals table. Counts referrals that
-- reached 'qualified' or 'rewarded' as progress — pending/cancelled don't
-- count because the referred user hasn't done enough yet.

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

  v_period_key := case p_cooldown
    when 'daily'  then to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD')
    when 'weekly' then to_char(now() at time zone 'utc', 'IYYY-"W"IW')
    else null
  end;

  if p_task_kind = 'profile_complete' then
    select case
      when coalesce(nullif(trim(p.display_name), ''), '') <> ''
        and coalesce(nullif(trim(p.avatar_url), ''), '') <> ''
      then 1 else 0 end
    into v_progress
    from public.profiles p where p.id = v_user;
    v_progress := coalesce(v_progress, 0);

  elsif p_task_kind = 'referral' then
    -- Count referrals this user made that have reached at least 'qualified'.
    -- A 'pending' referral means the friend signed up but hasn't yet hit the
    -- qualification bar (e.g. watched their first episode) — not counted.
    select count(*)::int into v_progress
    from public.referrals
    where referrer_user_id = v_user
      and status in ('qualified', 'rewarded');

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
