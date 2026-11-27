-- Extend reward_task_progress to cover achievement kinds. Achievements and
-- reward tasks share the same claim path (public.claim_reward_task) and
-- same UI pattern (progress bar → Claim +N), so one RPC handles both.
--
-- Added kinds:
--   episodes_at_night  — distinct episodes watched where last_watched_at
--                        UTC hour is in [0, 5) (midnight to 5 AM)
--   dramas_completed   — count of distinct dramas with at least one
--                        completed=true watch_history row
--   vip_signed_up      — 1 if the user has any non-promo active or grace
--                        subscription, 0 otherwise
--   genres_watched     — number of distinct Payload drama genres the user
--                        has watched at least one episode from. Requires
--                        joining watch_history.drama_id → payload.dramas →
--                        payload.dramas_rels (where path='genres').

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
  v_period text;
  v_progress integer := 0;
  v_target integer := greatest(coalesce(p_target, 1), 1);
  v_claimed boolean := false;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;

  v_period := case p_cooldown
    when 'daily'  then to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD')
    when 'weekly' then to_char(now() at time zone 'utc', 'IYYY-"W"IW')
    else null
  end;

  -- === Reward-task kinds =================================================
  if p_task_kind = 'profile_complete' then
    select case
      when coalesce(nullif(trim(p.display_name), ''), '') <> ''
        and coalesce(nullif(trim(p.avatar_url), ''), '') <> ''
      then 1 else 0 end
    into v_progress
    from public.profiles p where p.id = v_user;
    v_progress := coalesce(v_progress, 0);

  elsif p_task_kind = 'referral' then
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

  -- === Achievement kinds =================================================
  elsif p_task_kind = 'episodes_at_night' then
    -- Episodes watched between 00:00 and 05:00 UTC. Distinct by episode.
    select count(distinct w.episode_id)::int into v_progress
    from public.watch_history w
    where w.user_id = v_user
      and w.progress_seconds > 0
      and extract(hour from (w.last_watched_at at time zone 'utc')) < 5;

  elsif p_task_kind = 'dramas_completed' then
    select count(distinct w.drama_id)::int into v_progress
    from public.watch_history w
    where w.user_id = v_user and w.completed = true;

  elsif p_task_kind = 'vip_signed_up' then
    select case when exists (
      select 1 from public.subscriptions
      where user_id = v_user
        and status in ('active', 'grace')
        and platform <> 'promo'
    ) then 1 else 0 end
    into v_progress;

  elsif p_task_kind = 'genres_watched' then
    -- Count distinct genres the user has watched. Joins Supabase
    -- watch_history to Payload's drama→genre relationship table.
    -- payload.dramas_rels has (parent_id, path, genres_id) rows; path='genres'
    -- is the relation on Dramas.genres.
    begin
      select count(distinct r.genres_id)::int into v_progress
      from public.watch_history w
      join payload.dramas_rels r
        on r.parent_id::text = w.drama_id
      where w.user_id = v_user
        and w.progress_seconds > 0
        and r.path = 'genres'
        and r.genres_id is not null;
    exception when others then
      -- payload schema may not expose dramas_rels to this role; fall back
      -- to 0 rather than erroring the whole RPC.
      v_progress := 0;
    end;

  else
    v_progress := 0;
  end if;

  v_claimed := exists (
    select 1 from public.reward_claims rc
    where rc.user_id = v_user
      and rc.task_id = p_task_id
      and (rc.period_key is not distinct from v_period)
  );

  progress := coalesce(v_progress, 0);
  target := v_target;
  claimable := (progress >= target) and not v_claimed;
  period_key := v_period;
  already_claimed := v_claimed;
  return next;
end;
$$;

-- Payload runs as postgres role; grant select on its tables so the RPC can
-- join. dramas_rels must be readable for the genres_watched kind.
grant usage on schema payload to postgres;
grant select on payload.dramas_rels to postgres;
