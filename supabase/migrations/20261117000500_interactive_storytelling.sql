-- Interactive storytelling: user choices and their effect on episode branching.
-- Choice definitions live on Payload episodes (as structured fields).
-- Supabase just tracks the user's selection history.

create table if not exists public.user_story_choices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drama_id text not null,
  episode_id text not null,
  choice_id text not null,       -- Payload-side id of the specific choice
  branch_id text,                -- Payload-side id of the resulting branch
  chosen_at timestamptz not null default now(),
  unique (user_id, episode_id, choice_id)
);

create index if not exists user_story_choices_user_idx
  on public.user_story_choices (user_id, chosen_at desc);
create index if not exists user_story_choices_drama_idx
  on public.user_story_choices (user_id, drama_id);
