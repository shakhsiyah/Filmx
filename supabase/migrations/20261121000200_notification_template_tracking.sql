-- Adds operational-observability columns to notification_templates so admins
-- can see at a glance whether the automation is actually firing, and gives
-- scheduled templates two new eligibility conditions (streakMinDays,
-- activeCampaignRequired) that the existing field set couldn't express.
--
-- Written against `payload.notification_templates` — the schema Payload owns.
-- These columns need to exist both in the DB AND in the Payload collection
-- definition (src/collections/NotificationTemplates.ts) — Payload will treat
-- the DB column as authoritative but admin-visible access/readonly behavior
-- comes from the collection file. This migration + the collection edit need
-- to land together.

alter table payload.notification_templates
  add column if not exists trigger_last_fired_at timestamptz,
  add column if not exists trigger_last_dispatch_count integer default 0,
  add column if not exists trigger_conditions_streak_min_days integer,
  add column if not exists trigger_conditions_active_campaign_required boolean default false;

-- Helpful for the admin dashboard query "show stale/never-fired templates".
create index if not exists notification_templates_last_fired_at_idx
  on payload.notification_templates (trigger_last_fired_at nulls first);

-- Edge Functions use supabase-js, which only exposes the `public` schema via
-- PostgREST. This RPC bridges to the `payload` schema so eval-notification-
-- triggers + dispatch-event can stamp last-fired without needing the dashboard
-- "exposed schemas" setting changed.
create or replace function public.notification_template_stamp_fired(
  tpl_id integer,
  sent_count integer
) returns void
language sql
security definer
set search_path = payload
as $$
  update payload.notification_templates
  set trigger_last_fired_at = now(),
      trigger_last_dispatch_count = coalesce(sent_count, 0)
  where id = tpl_id;
$$;

grant execute on function public.notification_template_stamp_fired(integer, integer) to authenticated, anon, service_role;

-- RPC used by the activeCampaignRequired gate — same schema-exposure reason.
create or replace function public.notification_any_active_campaign()
returns boolean
language sql
security definer
set search_path = payload
as $$
  select exists (
    select 1 from payload.campaigns
    where _status = 'published'
      and starts_at <= now()
      and (ends_at is null or ends_at >= now())
  );
$$;

grant execute on function public.notification_any_active_campaign() to authenticated, anon, service_role;
