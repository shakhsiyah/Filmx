-- Hybrid-scope notifications.
--
-- Notifications were account-wide (user_id only). For a family-shared
-- account that's wrong for profile-specific triggers:
--   Kid watchlists "Spider-Man". A new episode drops. The notification
--   fires to the account → Mum and Dad also see "New episode of Spider-Man
--   is out" even though they don't watch it.
--
-- Fix: add an OPTIONAL profile_id column.
--   • profile_id IS NULL  → account-wide (billing, admin broadcasts, promos)
--   • profile_id IS SET   → only visible to that profile (watchlist drops,
--                           rewards earned, personalised recs)
--
-- Backward compat: existing rows and existing writers (admin-grant-coins
-- hook, eval-notification-triggers, send-notification Edge Function) that
-- don't set profile_id keep working — their inserts become account-wide
-- by default. Writers can opt-in to per-profile scoping later.

alter table public.notifications
  add column if not exists profile_id uuid
  references public.account_profiles(id) on delete cascade;

create index if not exists notifications_profile_created_idx
  on public.notifications (profile_id, created_at desc)
  where profile_id is not null;

-- RLS stays on user_id ownership. The profile_id scoping happens on the
-- CLIENT via a WHERE clause — easier than encoding "null OR owned" in RLS
-- and avoids the policy getting in the way of admin tools that need to
-- see all rows for a user (customer-support UI, etc.).
--
-- Rationale: a profile-scoped row is still OWNED by its user_id, so the
-- existing notifications_select_self / notifications_mark_read_self
-- policies are correct — they already restrict to auth.uid() = user_id.
-- No RLS change needed.
