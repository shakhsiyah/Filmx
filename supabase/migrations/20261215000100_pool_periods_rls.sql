-- Supabase Advisor flagged `public.subscription_pool_periods` as having no
-- Row-Level Security — anyone with the anon key could read / mutate the per-
-- month subscription pool metadata (gross revenue, creator pool amount, etc.).
--
-- This table is admin-visibility only. It's populated by the close-period
-- edge function (service_role) and read by the admin dashboard (also via
-- service_role). No user-facing client should ever touch it directly.
--
-- Enabling RLS with no policies means authenticated AND anon reads/writes
-- return 0 rows. service_role bypasses RLS entirely, so the edge function
-- and admin tooling keep working without changes.

alter table public.subscription_pool_periods enable row level security;

-- Explicitly drop any legacy policies that might have crept in. No policy =
-- no access for non-service-role roles.
drop policy if exists sub_pool_select_all on public.subscription_pool_periods;
drop policy if exists sub_pool_select_auth on public.subscription_pool_periods;
