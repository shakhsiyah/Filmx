-- Per-episode bookmarks ("Save") — distinct from the drama-level watchlist.
-- Backs the TikTok-style per-video Save button and the My List tab in mobile.

create table if not exists public.episode_bookmarks (
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id text not null,
  drama_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);

create index if not exists episode_bookmarks_user_created_idx
  on public.episode_bookmarks (user_id, created_at desc);

create index if not exists episode_bookmarks_drama_idx
  on public.episode_bookmarks (drama_id);

alter table public.episode_bookmarks enable row level security;

drop policy if exists episode_bookmarks_crud_self on public.episode_bookmarks;
create policy episode_bookmarks_crud_self on public.episode_bookmarks for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
