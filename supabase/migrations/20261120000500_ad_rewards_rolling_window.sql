-- Switch the daily-cap counter from a UTC calendar-day bucket to a rolling
-- time window. The new function counts ads watched in the last N hours — each
-- individual ad "comes back" N hours after it was watched, rather than all
-- ads resetting at once at UTC midnight.
--
-- This matches the mental model "after 24h the ads go back": watch 5 ads
-- spaced evenly through the day → one ad becomes available every few hours,
-- not all at once.

-- The old signature can't be changed in place; drop + recreate.
drop function if exists public.ad_rewards_today_count(uuid);

create or replace function public.ad_rewards_today_count(
  p_user_id uuid,
  p_hours   integer default 24
)
returns integer
language sql security definer
set search_path = public
as $func$
  select count(*)::int
  from public.ad_rewards
  where user_id = p_user_id
    and source = 'local_grant'
    and created_at >= now() - make_interval(hours => greatest(1, p_hours));
$func$;

grant execute on function public.ad_rewards_today_count(uuid, integer) to authenticated;
