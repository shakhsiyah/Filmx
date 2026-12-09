-- Fix: subs paid in month M create the M pool, but the watches that count
-- toward that pool should span each sub's own active period (starts_at →
-- ends_at), not just calendar month M. Otherwise a sub paid Nov 9 earns
-- money for a pool that never attributes watches done Dec 1-9.

create or replace function public.pool_creator_seconds_for_month(
  p_month_start date
)
returns table(creator_id bigint, seconds bigint)
language sql
stable
security definer
set search_path = public
as $$
  with month_bounds as (
    select
      (p_month_start)::timestamptz as starts_at,
      (p_month_start + interval '1 month')::timestamptz as ends_at
  ),
  -- Only subs whose payment lands in this pool month.
  pool_subs as (
    select sbp.id, sbp.user_id, sbp.starts_at, sbp.ends_at
    from public.subscription_billing_periods sbp
    cross join month_bounds mb
    where sbp.starts_at >= mb.starts_at
      and sbp.starts_at <  mb.ends_at
  ),
  -- Watches by those users, limited to each sub's own active window.
  -- A single user with multiple paid periods will count each window
  -- separately against its own pool.
  qualifying_sessions as (
    select
      pe.session_id,
      pe.episode_id,
      max(coalesce(pe.position_seconds, 0)) as max_pos
    from public.playback_events pe
    join pool_subs ps
      on ps.user_id = pe.user_id
     and pe.created_at >= ps.starts_at
     and pe.created_at <  ps.ends_at
    where pe.position_seconds is not null
    group by pe.session_id, pe.episode_id
    having max(coalesce(pe.position_seconds, 0)) >= 30
  )
  select
    d.creator_id,
    sum(q.max_pos)::bigint as seconds
  from qualifying_sessions q
  join payload.episodes e on e.id = (q.episode_id)::bigint
  join payload.dramas  d on d.id = e.drama_id
  where d.status = 'published'
    and d.creator_id is not null
  group by d.creator_id
  having sum(q.max_pos) > 0
$$;
