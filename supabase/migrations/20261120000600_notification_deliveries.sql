-- Push notification delivery log. One row per (template × recipient-device)
-- attempt. Separate from the user-facing `notifications` inbox — this table
-- tracks the outbound SEND to Expo / APNs / FCM for debugging + fraud / spam
-- forensics.
--
-- Status semantics (important — Expo "accepted" ≠ device displayed):
--   pending → row created, send not yet attempted (shouldn't persist long)
--   sent    → Expo accepted the ticket; receipt ID stored. Delivery to the
--             device is NOT guaranteed here — Expo only confirms acceptance.
--             A separate receipts poll can upgrade this to `delivered` later
--             if we decide to implement it.
--   failed  → Expo rejected, or the push attempt threw before send completed.

create table if not exists public.notification_deliveries (
  id                  uuid primary key default gen_random_uuid(),

  -- Template identifier — human-readable key is more useful than the Payload row id
  -- because the Payload rows live in a different DB. Nullable so ad-hoc sends
  -- (not from a template) can still be logged.
  template_key        text,
  kind                text,

  -- Recipient — user_id is nullable so we can log direct-token test sends by
  -- email or by raw token.
  user_id             uuid references auth.users (id) on delete set null,
  recipient_email     text,

  -- Truncated for display safety — full token is only needed for the actual send
  -- (which happens in the Edge Function from the live user_devices row).
  token_last6         text,
  platform            text,     -- ios | android | web | unknown

  -- Resolved copy (post-placeholder substitution). Stored so support can see
  -- exactly what the user received, even if the template changes later.
  title               text,
  body                text,

  -- Deep-link that was attached to the push data payload.
  deep_link_action    text,
  deep_link_target    text,

  status              text not null default 'pending'
                      check (status in ('pending', 'sent', 'failed')),

  -- Expo's ticket ID (returned on accept) or receipt ID (available later via polling).
  expo_receipt_id     text,
  -- Error details on failure. Keep the raw Expo error code for grepping.
  error_code          text,
  error_message       text,

  -- Test-send flags — critical: never let test traffic pollute real analytics.
  is_test             boolean not null default false,
  triggered_by_admin  text,    -- admin email or Payload user id, for audit

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists notification_deliveries_user_created_idx
  on public.notification_deliveries (user_id, created_at desc);

create index if not exists notification_deliveries_template_created_idx
  on public.notification_deliveries (template_key, created_at desc);

create index if not exists notification_deliveries_status_idx
  on public.notification_deliveries (status)
  where status != 'sent';  -- partial index: only track pending/failed for ops

create index if not exists notification_deliveries_is_test_idx
  on public.notification_deliveries (is_test, created_at desc);

alter table public.notification_deliveries enable row level security;

-- Users can read their own delivery history (useful for a future "notification
-- history" screen in the mobile app, and for support when a user complains).
drop policy if exists notification_deliveries_select_self on public.notification_deliveries;
create policy notification_deliveries_select_self on public.notification_deliveries for select
  using (user_id is not null and auth.uid() = user_id);

-- No insert/update/delete policies — only service_role (Edge Functions + Payload
-- API routes using the service key) writes here.

-- Admin aggregation RPC: counts by status over a time window. Used by the
-- Payload analytics dashboard to surface failed-send trends without pulling
-- the whole table.
create or replace function public.notification_delivery_stats(p_hours integer default 24)
returns table (
  status      text,
  is_test     boolean,
  cnt         bigint
)
language sql security definer
set search_path = public
as $func$
  select status, is_test, count(*)::bigint as cnt
  from public.notification_deliveries
  where created_at > now() - make_interval(hours => greatest(1, p_hours))
  group by status, is_test
  order by is_test, status;
$func$;

grant execute on function public.notification_delivery_stats(integer) to authenticated;

-- auto-updated_at trigger
create or replace function public.notification_deliveries_touch_updated_at()
returns trigger
language plpgsql
as $func$
begin
  new.updated_at = now();
  return new;
end;
$func$;

drop trigger if exists notification_deliveries_updated_at on public.notification_deliveries;
create trigger notification_deliveries_updated_at
  before update on public.notification_deliveries
  for each row execute function public.notification_deliveries_touch_updated_at();
