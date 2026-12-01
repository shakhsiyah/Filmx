-- Phase 2: scope viewing data to the active account_profile.
--
-- Tables affected: watchlist, likes, episode_bookmarks. Each gets a
-- profile_id FK, backfilled to the user's first account_profile, then
-- constraints and RLS switch over.
--
-- NOT in this migration (Phase 3): watch_history / user_preferences.

-- === Step 1: ensure every existing user has at least one account_profile ===
-- Phase 1 only creates the profile on first login. Existing users who never
-- open the app post-Phase-1 would otherwise have no profile to point their
-- backfilled rows at.
insert into public.account_profiles (user_id, name, avatar_key, is_kids, sort_order)
select u.id, 'You', 'default', false, 0
from auth.users u
where not exists (
  select 1 from public.account_profiles ap where ap.user_id = u.id
);


-- === Step 2: watchlist ====================================================
alter table public.watchlist
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

-- Backfill: assign existing rows to the user's oldest account_profile.
update public.watchlist w
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = w.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where w.profile_id is null;

alter table public.watchlist
  alter column profile_id set not null;

alter table public.watchlist
  drop constraint if exists watchlist_user_id_drama_id_key;
alter table public.watchlist
  add constraint watchlist_profile_drama_unique unique (profile_id, drama_id);

create index if not exists watchlist_profile_added_idx
  on public.watchlist (profile_id, added_at desc);

-- Tighten RLS: a user can touch rows belonging to any of their profiles.
drop policy if exists watchlist_crud_self on public.watchlist;
create policy watchlist_crud_self on public.watchlist for all
  using (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = watchlist.profile_id and ap.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = watchlist.profile_id and ap.user_id = auth.uid()
    )
  );


-- === Step 3: likes ========================================================
alter table public.likes
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

update public.likes l
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = l.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where l.profile_id is null;

alter table public.likes
  alter column profile_id set not null;

alter table public.likes
  drop constraint if exists likes_user_id_target_type_target_id_key;
alter table public.likes
  add constraint likes_profile_target_unique unique (profile_id, target_type, target_id);

create index if not exists likes_profile_created_idx
  on public.likes (profile_id, created_at desc);

drop policy if exists likes_crud_self on public.likes;
create policy likes_crud_self on public.likes for all
  using (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = likes.profile_id and ap.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = likes.profile_id and ap.user_id = auth.uid()
    )
  );


-- === Step 4: episode_bookmarks ============================================
alter table public.episode_bookmarks
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

update public.episode_bookmarks b
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = b.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where b.profile_id is null;

alter table public.episode_bookmarks
  alter column profile_id set not null;

alter table public.episode_bookmarks
  drop constraint if exists episode_bookmarks_user_id_episode_id_key;
alter table public.episode_bookmarks
  add constraint episode_bookmarks_profile_episode_unique unique (profile_id, episode_id);

create index if not exists episode_bookmarks_profile_created_idx
  on public.episode_bookmarks (profile_id, created_at desc);

drop policy if exists episode_bookmarks_crud_self on public.episode_bookmarks;
create policy episode_bookmarks_crud_self on public.episode_bookmarks for all
  using (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = episode_bookmarks.profile_id and ap.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = episode_bookmarks.profile_id and ap.user_id = auth.uid()
    )
  );
