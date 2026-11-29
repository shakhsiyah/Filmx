-- Called by the mobile client before playing a downloaded episode offline.
-- Returns:
--   allowed      : boolean — still permitted to play this episode?
--   expires_at   : timestamptz — when this license next needs refreshing
--   reason       : text — 'vip' | 'coins_unlock' | 'free' | 'revoked' | 'ad_unlock'
--
-- Allowed when ANY of:
--   - episode access = 'free'
--   - user has an episode_unlocks row (coins, VIP grant, promo, ad)
--   - user has an active VIP subscription
-- Not allowed:
--   - episode access = 'coins' or 'vip' AND no unlock AND no VIP
--
-- The expires_at window keeps offline content from lingering forever after
-- the user cancels VIP or the entitlement is reversed. 30-day TTL matches
-- the Netflix convention; refreshes on every successful online playback.

create or replace function public.offline_license_refresh(
  p_episode_id text,
  p_episode_access text default 'free'
)
returns table (
  allowed boolean,
  expires_at timestamptz,
  reason text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_is_vip boolean := false;
  v_has_unlock boolean := false;
begin
  if v_user is null then
    allowed := false;
    expires_at := now();
    reason := 'not_authenticated';
    return next;
    return;
  end if;

  if p_episode_access = 'free' then
    allowed := true;
    expires_at := now() + interval '30 days';
    reason := 'free';
    return next;
    return;
  end if;

  select exists (
    select 1 from public.subscriptions
    where user_id = v_user
      and status in ('active','grace')
  ) into v_is_vip;

  if v_is_vip then
    allowed := true;
    -- VIP license tracks subscription expiry; fall back to 30d.
    select coalesce(min(s.expires_at), now() + interval '30 days') into expires_at
    from public.subscriptions s
    where s.user_id = v_user and s.status in ('active','grace');
    reason := 'vip';
    return next;
    return;
  end if;

  select exists (
    select 1 from public.episode_unlocks
    where user_id = v_user and episode_id = p_episode_id
  ) into v_has_unlock;

  if v_has_unlock then
    allowed := true;
    expires_at := now() + interval '30 days';
    reason := 'coins_unlock';
    return next;
    return;
  end if;

  allowed := false;
  expires_at := now();
  reason := 'revoked';
  return next;
end;
$$;

grant execute on function public.offline_license_refresh(text, text) to authenticated;
