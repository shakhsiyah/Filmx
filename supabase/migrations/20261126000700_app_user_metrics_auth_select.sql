-- Let signed-in users read their own row from the live-metrics view so the
-- Profile tab can show real "Dramas / Episodes" counts instead of the
-- hardcoded 42 / 318 from MOCK_USER.
--
-- The view is a plain SELECT; RLS on the underlying tables (watch_history,
-- coin_wallets, profiles, subscriptions) already restricts each user to
-- their own rows, so a self-only policy isn't needed — clients still only
-- see their own metrics regardless of what they filter by.
grant select on public.app_user_metrics to authenticated;
