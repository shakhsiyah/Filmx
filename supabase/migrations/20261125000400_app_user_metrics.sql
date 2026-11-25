-- public.app_user_metrics — live per-user rollup that Payload's AppUsers
-- collection reads to populate its read-only Engagement + Monetisation
-- panels. Payload lives in the same database (schema=payload), so this is
-- a plain SQL view with a GRANT, not an HTTP call.
--
-- Columns are deliberately scalar-only so Payload can hydrate virtual
-- fields with a single `select ... where user_id = $1` lookup.
--
-- Not materialised. All the base tables are already indexed on user_id,
-- and admin views are low-cardinality (one user at a time). If we ever
-- expose this to a list view we'll switch to a hourly-refreshed matview.
create or replace view public.app_user_metrics as
with watch as (
  select
    user_id,
    -- Watch minutes: sum of progress_seconds, capped at duration so a
    -- scrubbed rewatch doesn't inflate the number past the real runtime.
    coalesce(sum(least(progress_seconds, nullif(duration_seconds, 0))), 0) / 60 as watch_minutes,
    count(*) filter (where progress_seconds > 0) as episodes_watched,
    count(distinct drama_id) filter (where completed) as dramas_completed
  from public.watch_history
  group by user_id
),
likes_count as (
  select user_id, count(*) as favorites_count
  from public.likes
  where target_type = 'drama'
  group by user_id
),
list_count as (
  select user_id, count(*) as watchlist_count
  from public.watchlist
  group by user_id
),
sub as (
  select distinct on (user_id)
    user_id,
    status as vip_status,
    expires_at as vip_active_until
  from public.subscriptions
  where status in ('active','grace')
  order by user_id, expires_at desc nulls last
)
select
  u.id as user_id,
  u.email,
  u.created_at as signed_up_at,
  u.last_sign_in_at as last_active_at,
  p.display_name,
  p.avatar_url,
  p.country_code,
  coalesce(w.watch_minutes, 0)::int as watch_minutes,
  coalesce(w.episodes_watched, 0)::int as episodes_watched,
  coalesce(w.dramas_completed, 0)::int as dramas_completed,
  coalesce(l.favorites_count, 0)::int as favorites_count,
  coalesce(wl.watchlist_count, 0)::int as watchlist_count,
  coalesce(cw.balance, 0) as coin_balance,
  coalesce(cw.lifetime_earned, 0) as coin_lifetime_earned,
  coalesce(cw.lifetime_spent, 0) as coin_lifetime_spent,
  case
    when sub.vip_status is not null then sub.vip_status
    when p.is_vip then 'active'
    else 'none'
  end as vip_state,
  coalesce(sub.vip_active_until, p.vip_expires_at) as vip_active_until
from auth.users u
left join public.profiles p on p.id = u.id
left join watch w on w.user_id = u.id
left join likes_count l on l.user_id = u.id
left join list_count wl on wl.user_id = u.id
left join public.coin_wallets cw on cw.user_id = u.id
left join sub on sub.user_id = u.id;

-- Payload runs as the `postgres` role in Supabase, which already owns the
-- view. Grant explicit select so a future move to a dedicated payload role
-- (e.g. `payload_app`) doesn't break the admin panel silently.
grant select on public.app_user_metrics to postgres;
