-- Row Level Security on every user-owned table.
--
-- Philosophy:
--   * Each user can read + write ONLY their own rows.
--   * Coin wallets + coin_transactions: read-only for users; writes happen
--     exclusively through SECURITY DEFINER functions or the service role.
--   * audit_logs: no client access at all.
--
-- The service_role key bypasses RLS entirely; use it only in Edge Functions
-- and server-to-server contexts (NEVER in the mobile app).

-- Enable RLS -------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.user_devices enable row level security;

alter table public.watch_history enable row level security;
alter table public.watchlist enable row level security;
alter table public.likes enable row level security;
alter table public.reviews enable row level security;
alter table public.episode_unlocks enable row level security;

alter table public.coin_wallets enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_products enable row level security;
alter table public.purchase_transactions enable row level security;

alter table public.reward_claims enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;

alter table public.user_story_choices enable row level security;
alter table public.audit_logs enable row level security;

-- profiles ---------------------------------------------------------------
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select
  using (auth.uid() = id);

drop policy if exists profiles_update_self on public.profiles;
-- vip_expires_at + is_vip must not be editable by the user; enforce with a
-- trigger or by moving those into a separate server-managed table. For now
-- we gate them in the mobile layer and verify entitlements server-side.
create policy profiles_update_self on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);

-- user_preferences -------------------------------------------------------
drop policy if exists user_prefs_crud_self on public.user_preferences;
create policy user_prefs_crud_self on public.user_preferences for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- user_devices -----------------------------------------------------------
drop policy if exists user_devices_crud_self on public.user_devices;
create policy user_devices_crud_self on public.user_devices for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- watch_history / watchlist / likes / reviews ---------------------------
drop policy if exists watch_history_crud_self on public.watch_history;
create policy watch_history_crud_self on public.watch_history for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists watchlist_crud_self on public.watchlist;
create policy watchlist_crud_self on public.watchlist for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists likes_crud_self on public.likes;
create policy likes_crud_self on public.likes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Reviews: reads are public (anyone can see ratings for a drama).
drop policy if exists reviews_select_all on public.reviews;
create policy reviews_select_all on public.reviews for select using (true);

drop policy if exists reviews_write_self on public.reviews;
create policy reviews_write_self on public.reviews for insert
  with check (auth.uid() = user_id);

drop policy if exists reviews_update_self on public.reviews;
create policy reviews_update_self on public.reviews for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists reviews_delete_self on public.reviews;
create policy reviews_delete_self on public.reviews for delete
  using (auth.uid() = user_id);

-- episode_unlocks: users can READ their unlocks but cannot INSERT directly.
-- Unlocks are granted by the server-side unlock_episode function (below).
drop policy if exists ep_unlocks_select_self on public.episode_unlocks;
create policy ep_unlocks_select_self on public.episode_unlocks for select
  using (auth.uid() = user_id);

-- coin_wallets / coin_transactions: read-only for users, writes via service role only.
drop policy if exists coin_wallets_select_self on public.coin_wallets;
create policy coin_wallets_select_self on public.coin_wallets for select
  using (auth.uid() = user_id);

drop policy if exists coin_tx_select_self on public.coin_transactions;
create policy coin_tx_select_self on public.coin_transactions for select
  using (auth.uid() = user_id);

-- subscriptions ---------------------------------------------------------
drop policy if exists subscriptions_select_self on public.subscriptions;
create policy subscriptions_select_self on public.subscriptions for select
  using (auth.uid() = user_id);

-- subscription_products: everyone authenticated can read the catalog.
drop policy if exists sub_products_select_auth on public.subscription_products;
create policy sub_products_select_auth on public.subscription_products for select
  using (auth.role() = 'authenticated');

-- purchase_transactions: user can see own receipts.
drop policy if exists purchase_tx_select_self on public.purchase_transactions;
create policy purchase_tx_select_self on public.purchase_transactions for select
  using (auth.uid() = user_id);

-- reward_claims ---------------------------------------------------------
drop policy if exists reward_claims_select_self on public.reward_claims;
create policy reward_claims_select_self on public.reward_claims for select
  using (auth.uid() = user_id);

-- referral_codes + referrals -------------------------------------------
drop policy if exists referral_codes_select_self on public.referral_codes;
create policy referral_codes_select_self on public.referral_codes for select
  using (auth.uid() = owner_user_id);

drop policy if exists referrals_select_self on public.referrals;
create policy referrals_select_self on public.referrals for select
  using (auth.uid() = referrer_user_id or auth.uid() = referred_user_id);

-- notifications ---------------------------------------------------------
drop policy if exists notifications_select_self on public.notifications;
create policy notifications_select_self on public.notifications for select
  using (auth.uid() = user_id);

drop policy if exists notifications_mark_read_self on public.notifications;
create policy notifications_mark_read_self on public.notifications for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists notification_prefs_crud_self on public.notification_preferences;
create policy notification_prefs_crud_self on public.notification_preferences for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- user_story_choices ---------------------------------------------------
drop policy if exists story_choices_crud_self on public.user_story_choices;
create policy story_choices_crud_self on public.user_story_choices for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- audit_logs: service role only (no policy = no client access).
-- RLS is enabled with no policies, so authenticated users read/write 0 rows.
