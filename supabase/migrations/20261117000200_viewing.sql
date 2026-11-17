-- Viewing: watch history, watchlist, likes, reviews, episode unlocks.
--
-- Content IDs (drama_id, episode_id) are TEXT and reference Payload CMS
-- documents by their Payload id. No FK — Payload owns its own schema and
-- we deliberately avoid cross-schema constraints.

-- === watch_history ======================================================
create table if not exists public.watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id text not null,
  episode_id text not null,
  episode_number integer not null,
  progress_seconds integer not null default 0 check (progress_seconds >= 0),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  completed boolean not null default false,
  last_watched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, episode_id)
);

create index if not exists watch_history_user_last_watched_idx
  on public.watch_history (user_id, last_watched_at desc);
create index if not exists watch_history_user_drama_idx
  on public.watch_history (user_id, drama_id);

-- === watchlist ==========================================================
create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id text not null,
  added_at timestamptz not null default now(),
  unique (user_id, drama_id)
);

create index if not exists watchlist_user_added_idx on public.watchlist (user_id, added_at desc);

-- === likes ==============================================================
create table if not exists public.likes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('drama','episode')),
  target_id text not null,
  created_at timestamptz not null default now(),
  unique (user_id, target_type, target_id)
);

create index if not exists likes_target_idx on public.likes (target_type, target_id);
create index if not exists likes_user_created_idx on public.likes (user_id, created_at desc);

-- === reviews ============================================================
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id text not null,
  rating smallint not null check (rating between 1 and 5),
  body text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, drama_id)
);

create index if not exists reviews_drama_idx on public.reviews (drama_id);

drop trigger if exists reviews_set_updated_at on public.reviews;
create trigger reviews_set_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();

-- === episode_unlocks ====================================================
-- A row here means the user has paid to unlock the episode (coins or VIP grant).
create table if not exists public.episode_unlocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id text not null,
  episode_id text not null,
  source text not null check (source in ('coins','vip','promo','gift','admin')),
  coins_spent integer not null default 0 check (coins_spent >= 0),
  unlocked_at timestamptz not null default now(),
  unique (user_id, episode_id)
);

create index if not exists episode_unlocks_user_idx on public.episode_unlocks (user_id, unlocked_at desc);
create index if not exists episode_unlocks_episode_idx on public.episode_unlocks (episode_id);
