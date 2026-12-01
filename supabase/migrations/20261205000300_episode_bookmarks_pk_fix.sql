-- Fix: child/sub-profiles can't save an episode that the parent profile
-- already saved.
--
-- Root cause: episode_bookmarks was created with primary key (user_id,
-- episode_id). Phase 2 (20261202000200_viewing_per_profile.sql) added the
-- profile_id column + unique(profile_id, episode_id) constraint, and tried
-- to drop the old constraint by its guessed name `episode_bookmarks_user_
-- id_episode_id_key` — which doesn't exist. The real PK is auto-named
-- `episode_bookmarks_pkey` and was never dropped.
--
-- Result at runtime: profile A saves episode E (succeeds), profile B of the
-- same account tries to save the same E (fails with PK violation because
-- (user_id, episode_id) collides).
--
-- Fix: drop the composite PK, add a surrogate id column as the new PK.
-- The unique(profile_id, episode_id) constraint from Phase 2 keeps each
-- profile's bookmarks de-duplicated.

-- Add surrogate id column. gen_random_uuid() backfills for existing rows.
alter table public.episode_bookmarks
  add column if not exists id uuid not null default gen_random_uuid();

-- Drop the real PK (auto-name is episode_bookmarks_pkey).
alter table public.episode_bookmarks
  drop constraint if exists episode_bookmarks_pkey;

-- Install the surrogate PK.
alter table public.episode_bookmarks
  add constraint episode_bookmarks_pkey primary key (id);
