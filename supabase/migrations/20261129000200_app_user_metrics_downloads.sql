-- Extend public.app_user_metrics with per-user downloads rollup so the
-- Payload AppUsers admin can show "N downloads · M MB · across K devices"
-- without a second query.
--
-- Columns added (always non-null, int/bigint):
--   downloads_count       : row count across all of this user's devices
--   downloads_size_bytes  : SUM of size_bytes
--   downloads_device_count: distinct device_id count
--   downloads_last_at     : most recent downloaded_at timestamp
--
-- Replacing an existing view requires the new column list to be a superset
-- in the same order up to the original columns — that's preserved here.

create or replace view public.app_user_metrics as
with watch as (
  select
    user_id,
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
),
dl as (
  select
    user_id,
    count(*)::int                   as downloads_count,
    coalesce(sum(size_bytes), 0)    as downloads_size_bytes,
    count(distinct device_id)::int  as downloads_device_count,
    max(downloaded_at)              as downloads_last_at
  from public.user_downloads
  group by user_id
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
  coalesce(sub.vip_active_until, p.vip_expires_at) as vip_active_until,
  coalesce(dl.downloads_count, 0) as downloads_count,
  coalesce(dl.downloads_size_bytes, 0) as downloads_size_bytes,
  coalesce(dl.downloads_device_count, 0) as downloads_device_count,
  dl.downloads_last_at as downloads_last_at
from auth.users u
left join public.profiles p on p.id = u.id
left join watch w on w.user_id = u.id
left join likes_count l on l.user_id = u.id
left join list_count wl on wl.user_id = u.id
left join public.coin_wallets cw on cw.user_id = u.id
left join sub on sub.user_id = u.id
left join dl on dl.user_id = u.id;

grant select on public.app_user_metrics to postgres;
