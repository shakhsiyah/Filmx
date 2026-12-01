-- Phase 3: scope watch_history and user_preferences to the active profile.
-- Also updates record_watch_progress RPC to take the profile explicitly and
-- adds a trigger that seeds a preferences row whenever a new profile is
-- created, so every profile gets its own autoplay/theme/subtitles defaults.

-- === Step 1: watch_history ================================================
alter table public.watch_history
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

update public.watch_history wh
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = wh.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where wh.profile_id is null;

alter table public.watch_history
  alter column profile_id set not null;

alter table public.watch_history
  drop constraint if exists watch_history_user_id_episode_id_key;
alter table public.watch_history
  add constraint watch_history_profile_episode_unique unique (profile_id, episode_id);

create index if not exists watch_history_profile_last_watched_idx
  on public.watch_history (profile_id, last_watched_at desc);
create index if not exists watch_history_profile_drama_idx
  on public.watch_history (profile_id, drama_id);

drop policy if exists watch_history_crud_self on public.watch_history;
create policy watch_history_crud_self on public.watch_history for all
  using (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = watch_history.profile_id and ap.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = watch_history.profile_id and ap.user_id = auth.uid()
    )
  );


-- === Step 2: update record_watch_progress RPC ============================
-- The mobile client now passes p_profile_id explicitly. We validate it
-- belongs to the caller (defence in depth — RLS would also catch this,
-- but the RPC runs as SECURITY DEFINER so the check must be explicit).
drop function if exists public.record_watch_progress(text, text, integer, integer, integer);

create or replace function public.record_watch_progress(
  p_profile_id uuid,
  p_drama_id text,
  p_episode_id text,
  p_episode_number integer,
  p_progress_seconds integer,
  p_duration_seconds integer
) returns public.watch_history
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.watch_history;
  v_completed boolean;
begin
  if v_user is null then
    raise exception 'auth required';
  end if;

  -- Reject if the profile doesn't belong to the caller. Prevents a caller
  -- from writing progress under another user's profile id.
  if not exists (
    select 1 from public.account_profiles
    where id = p_profile_id and user_id = v_user
  ) then
    raise exception 'profile_not_owned';
  end if;

  v_completed := p_duration_seconds > 0
    and p_progress_seconds >= (p_duration_seconds - 5);

  insert into public.watch_history (
    user_id, profile_id, drama_id, episode_id, episode_number,
    progress_seconds, duration_seconds, completed, last_watched_at
  )
  values (
    v_user, p_profile_id, p_drama_id, p_episode_id, p_episode_number,
    greatest(p_progress_seconds, 0), greatest(p_duration_seconds, 0), v_completed, now()
  )
  on conflict (profile_id, episode_id) do update
    set progress_seconds = greatest(excluded.progress_seconds, watch_history.progress_seconds),
        duration_seconds = greatest(excluded.duration_seconds, watch_history.duration_seconds),
        episode_number = excluded.episode_number,
        completed = watch_history.completed or excluded.completed,
        last_watched_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.record_watch_progress(uuid, text, text, integer, integer, integer) from public;
grant execute on function public.record_watch_progress(uuid, text, text, integer, integer, integer) to authenticated;


-- === Step 3: user_preferences per profile ================================
-- Existing PK is (user_id). We're moving to (profile_id). Backfill maps each
-- existing user's prefs to their first profile; other profiles get seeded
-- by the trigger below the first time they're created.
alter table public.user_preferences
  add column if not exists profile_id uuid references public.account_profiles(id) on delete cascade;

update public.user_preferences up
set profile_id = (
  select ap.id from public.account_profiles ap
  where ap.user_id = up.user_id
  order by ap.sort_order, ap.created_at
  limit 1
)
where up.profile_id is null;

alter table public.user_preferences
  alter column profile_id set not null;

alter table public.user_preferences
  drop constraint if exists user_preferences_pkey;
alter table public.user_preferences
  add constraint user_preferences_pkey primary key (profile_id);

-- Theme column lives on this table in some branches; make sure it exists.
alter table public.user_preferences
  add column if not exists theme_mode text
  check (theme_mode in ('dark','light','system'));

create index if not exists user_preferences_user_idx on public.user_preferences (user_id);

drop policy if exists user_prefs_crud_self on public.user_preferences;
create policy user_prefs_crud_self on public.user_preferences for all
  using (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = user_preferences.profile_id and ap.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.account_profiles ap
      where ap.id = user_preferences.profile_id and ap.user_id = auth.uid()
    )
  );


-- === Step 4: seed a preferences row for every new profile ================
create or replace function public.seed_profile_preferences()
returns trigger language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_preferences (user_id, profile_id)
  values (new.user_id, new.id)
  on conflict (profile_id) do nothing;
  return new;
end;
$$;

drop trigger if exists account_profiles_seed_preferences on public.account_profiles;
create trigger account_profiles_seed_preferences
  after insert on public.account_profiles
  for each row execute function public.seed_profile_preferences();
