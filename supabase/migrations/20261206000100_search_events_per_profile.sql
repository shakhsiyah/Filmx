-- Scope the "Recent searches" list to the active account_profile, matching
-- the pattern used for favorites/watchlist/watch_history in Phase 2+3.
--
-- Trending / Popular aggregates stay GLOBAL — those are cross-user signals
-- and don't need per-profile scoping. They also still bucket by lower(query)
-- without caring about user or profile.

-- 1. Backfill a default account_profile for anyone who doesn't have one yet.
--    (Safety net — Phase 2 migration already did this. Idempotent.)
insert into public.account_profiles (user_id, name, avatar_key, is_kids, sort_order)
select u.id, 'You', 'default', false, 0
from auth.users u
where not exists (
  select 1 from public.account_profiles ap where ap.user_id = u.id
);

-- 2. Add the column, nullable so existing rows survive.
alter table public.search_events
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

-- 3. Backfill existing rows to each user's oldest profile. Rows where
--    user_id is null (anonymous searches) stay profile_id null.
update public.search_events se
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = se.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where se.profile_id is null and se.user_id is not null;

-- 4. Replace the Recent-search index with a profile-scoped one. The old
--    (user_id, created_at) index stays usable by the aggregate RPCs.
create index if not exists search_events_profile_created_idx
  on public.search_events (profile_id, created_at desc);

-- 5. Tighten RLS. Insert policy now requires ownership of the profile too.
drop policy if exists search_events_insert_self on public.search_events;
create policy search_events_insert_self on public.search_events for insert
  with check (
    (user_id is null and profile_id is null)                        -- anonymous
    or (
      auth.uid() = user_id
      and (
        profile_id is null                                           -- legacy row
        or exists (
          select 1 from public.account_profiles ap
          where ap.id = profile_id and ap.user_id = auth.uid()
        )
      )
    )
  );

-- Users can read their own rows for ANY of their profiles. The client
-- query then narrows further by profile_id in a WHERE clause.
drop policy if exists search_events_select_self on public.search_events;
create policy search_events_select_self on public.search_events for select
  using (user_id is not null and auth.uid() = user_id);

-- Users can delete their own search history (used by "Clear recent"),
-- scoped to a specific profile by the client's DELETE statement.
drop policy if exists search_events_delete_self on public.search_events;
create policy search_events_delete_self on public.search_events for delete
  using (user_id is not null and auth.uid() = user_id);

-- 6. Aggregate RPCs stay unchanged — Trending / Popular are global by
--    design. They already ignore user_id, so no-op here.
