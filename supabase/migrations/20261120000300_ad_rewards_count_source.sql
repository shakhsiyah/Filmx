-- Scope the daily-count RPC to only the rows that actually credited the user.
-- Previously it counted every row, but once admob-ssv starts inserting audit
-- rows alongside local_grant rows, the raw count would double-count each ad.
--
-- This keeps the user-facing "N of 5 free rewards left today" aligned with
-- the real number of credited rewards, regardless of SSV timing.

create or replace function public.ad_rewards_today_count(p_user_id uuid)
returns integer
language sql security definer
set search_path = public
as $func$
  select count(*)::int
  from public.ad_rewards
  where user_id = p_user_id
    and source = 'local_grant'
    and created_at >= date_trunc('day', (now() at time zone 'utc'));
$func$;
