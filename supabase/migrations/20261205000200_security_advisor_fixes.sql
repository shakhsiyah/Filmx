-- Fix the three errors flagged by Supabase's Security Advisor:
--   1. Exposed Auth Users on public.app_user_metrics
--   2. Security Definer View  on public.drama_view_counts
--   3. Security Definer View  on public.app_user_metrics
--
-- Postgres 15 defaults views to SECURITY DEFINER semantics: the view runs as
-- its OWNER (postgres) bypassing the caller's RLS. The fix is twofold:
--
--   - Flip both views to `security_invoker = true` so they respect the
--     caller's permissions. For drama_view_counts this is a drop-in
--     change (underlying episode_view_counts is public-readable).
--
--   - app_user_metrics joins auth.users (sensitive). Can't just flip
--     invoker — authenticated can't read auth.users. Instead:
--       * Flip invoker so the view itself is no longer SECURITY DEFINER
--       * Revoke from anon/authenticated (only service_role + Payload's
--         direct DB connection as postgres can read it)
--       * Expose a tightly-scoped RPC `get_my_viewing_stats()` for the
--         mobile Profile tab — returns only the caller's own stats.
--
-- Mobile client side: services/user.ts.getViewingStats() switched to
-- call the RPC instead of selecting from the view directly.


-- === 1. drama_view_counts ===============================================
alter view public.drama_view_counts set (security_invoker = true);


-- === 2. app_user_metrics ================================================
alter view public.app_user_metrics set (security_invoker = true);

-- Lock down. Payload uses a direct postgres connection (bypasses grants);
-- any SECURITY DEFINER admin RPC that needs the view also runs as postgres.
-- No reason for anon/authenticated to see this view at all.
revoke all on public.app_user_metrics from public;
revoke all on public.app_user_metrics from anon;
revoke all on public.app_user_metrics from authenticated;
grant select on public.app_user_metrics to service_role;


-- === 3. Mobile-safe stats RPC ===========================================
-- The Profile tab reads watchMinutes / episodesWatched / dramasCompleted
-- for the signed-in user. This RPC returns exactly those three numbers
-- for the caller (auth.uid()) — no email, no last_sign_in_at, no other
-- users' data. Runs SECURITY DEFINER so it can read the underlying view
-- without exposing the view itself.
create or replace function public.get_my_viewing_stats()
returns table (
  dramas_completed int,
  episodes_watched int,
  watch_minutes    int
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    return query select 0, 0, 0;
    return;
  end if;
  return query
    select
      coalesce(m.dramas_completed, 0),
      coalesce(m.episodes_watched, 0),
      coalesce(m.watch_minutes, 0)
    from public.app_user_metrics m
    where m.user_id = v_user;

  -- Caller has no metrics row yet (brand-new user). Return zeros.
  if not found then
    return query select 0, 0, 0;
  end if;
end;
$$;

revoke all on function public.get_my_viewing_stats() from public;
grant execute on function public.get_my_viewing_stats() to authenticated;
