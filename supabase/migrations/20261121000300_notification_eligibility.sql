-- Stage 6: per-user notification-preferences columns needed by the central
-- eligibility layer, plus an RPC the Edge Functions use to answer
-- "is user eligible for template X right now?" without multiple round-trips.
--
-- Three new preference columns:
--   quiet_hours_start_local  — 0-23, hour the user does NOT want to be pinged
--   quiet_hours_end_local    — 0-23, exclusive end hour (wraps past midnight ok)
--   timezone                 — IANA tz, used to convert server-side UTC into
--                              the user's local time for the quiet-hours check
--
-- Defaults are NULL = quiet hours disabled. Setting both start/end to the same
-- value is also treated as disabled.

alter table public.notification_preferences
  add column if not exists quiet_hours_start_local smallint check (quiet_hours_start_local between 0 and 23),
  add column if not exists quiet_hours_end_local   smallint check (quiet_hours_end_local between 0 and 23),
  add column if not exists timezone                text default 'UTC';

-- -----------------------------------------------------------------------
-- notification_eligibility_check
--
-- Single RPC the Edge Function calls per (user, template) pair. Returns a
-- textual reason if the user should NOT receive the notification right now,
-- or NULL if they're eligible.
--
-- Why one RPC rather than N individual queries from the Edge Function?
-- Three reasons:
--   1. Edge Function runtime is on a different continent to the DB; one RTT
--      per user beats 4.
--   2. The caps involve per-user ledger math (count of deliveries today for
--      this kind) which is trivial in SQL + expensive to hand-roll in JS.
--   3. All the reason strings live in one place so admins can grep the ledger.
--
-- Reasons returned:
--   'preference_push_disabled'       — push_enabled = false
--   'preference_kind_disabled'       — the kind-specific toggle is off
--   'cap_promo_daily'                — already received N promos today
--   'cap_continue_watching_daily'    — already got a continue_watching push today
--   'quiet_hours'                    — now falls inside the user's quiet-hours window
--   NULL                             — eligible
-- -----------------------------------------------------------------------

create or replace function public.notification_eligibility_check(
  p_user_id uuid,
  p_template_kind text,
  p_max_promos_per_day integer default 3,
  p_max_continue_watching_per_day integer default 1
) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  prefs record;
  local_hour integer;
  start_h  integer;
  end_h    integer;
  promo_count integer;
  cw_count integer;
begin
  -- Preferences row may not exist; defaults are all-on + no quiet hours.
  select * into prefs from public.notification_preferences where user_id = p_user_id;

  if prefs.user_id is not null then
    if not prefs.push_enabled then return 'preference_push_disabled'; end if;

    -- Map template kinds to the preference flag that gates them.
    if p_template_kind in ('new_episode') and not prefs.new_episodes then
      return 'preference_kind_disabled';
    end if;
    if p_template_kind in ('drama_released') and not prefs.new_dramas then
      return 'preference_kind_disabled';
    end if;
    if p_template_kind in ('reward_earned','coin_received','daily_reward','check_in_reminder') and not prefs.rewards then
      return 'preference_kind_disabled';
    end if;
    if p_template_kind in ('vip_expiring') and not prefs.vip_updates then
      return 'preference_kind_disabled';
    end if;
    if p_template_kind in ('promo','story_recommendation','comeback','cliffhanger') and not prefs.promotions then
      return 'preference_kind_disabled';
    end if;

    -- Quiet hours: both start + end set, and not equal.
    if prefs.quiet_hours_start_local is not null
       and prefs.quiet_hours_end_local is not null
       and prefs.quiet_hours_start_local <> prefs.quiet_hours_end_local then
      start_h := prefs.quiet_hours_start_local;
      end_h   := prefs.quiet_hours_end_local;
      -- Current hour in user's local TZ. Fall back to UTC if the tz is garbage.
      begin
        local_hour := extract(hour from (now() at time zone coalesce(prefs.timezone, 'UTC')))::int;
      exception when others then
        local_hour := extract(hour from (now() at time zone 'UTC'))::int;
      end;
      -- Window may wrap past midnight (e.g. 22 → 7).
      if start_h < end_h then
        if local_hour >= start_h and local_hour < end_h then return 'quiet_hours'; end if;
      else
        if local_hour >= start_h or  local_hour < end_h then return 'quiet_hours'; end if;
      end if;
    end if;
  end if;

  -- Promo-group cap. 'promo' is the aggregate bucket for story_recommendation,
  -- comeback, cliffhanger, and the manual promo kind itself. These are the
  -- "push for engagement, not response-to-action" ones that users find spammy.
  if p_template_kind in ('promo','story_recommendation','comeback','cliffhanger') then
    select count(*) into promo_count
    from public.notification_deliveries
    where user_id = p_user_id
      and kind in ('promo','story_recommendation','comeback','cliffhanger')
      and status = 'sent'
      and is_test = false
      and created_at > now() - interval '24 hours';
    if promo_count >= p_max_promos_per_day then return 'cap_promo_daily'; end if;
  end if;

  -- Continue-watching cap: only one nudge-to-resume per day, no matter which
  -- template variant fires (drama_waiting / continue_watching / comeback_continue).
  if p_template_kind in ('continue_watching','comeback') then
    select count(*) into cw_count
    from public.notification_deliveries
    where user_id = p_user_id
      and kind = 'continue_watching'
      and status = 'sent'
      and is_test = false
      and created_at > now() - interval '24 hours';
    if cw_count >= p_max_continue_watching_per_day then return 'cap_continue_watching_daily'; end if;
  end if;

  return null;
end;
$$;

grant execute on function public.notification_eligibility_check(uuid, text, integer, integer)
  to authenticated, anon, service_role;

-- Convenience: index for the per-kind daily cap query above.
create index if not exists notification_deliveries_user_kind_recent_idx
  on public.notification_deliveries (user_id, kind, created_at desc)
  where status = 'sent' and is_test = false;

-- Expand the status enum to allow 'skipped' rows written by the eligibility
-- gate. 'skipped' = eligibility said no; 'failed' = Expo said no. Admins need
-- to tell those apart when debugging why a user didn't receive a push.
alter table public.notification_deliveries drop constraint if exists notification_deliveries_status_check;
alter table public.notification_deliveries add constraint notification_deliveries_status_check
  check (status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'skipped'::text]));
