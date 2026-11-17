-- Playback telemetry. Append-only, user-scoped. Reads are server-side only.
--
-- Event kinds we fire from the mobile player:
--   playback_started      — Video loaded + first frame rendered
--   playback_completed    — onEnd fired
--   playback_paused       — User tap-to-pause
--   playback_resumed      — User tap-to-play
--   playback_buffered     — onBuffer start
--   playback_resumed_buffer — onBuffer end
--   playback_errored      — onError
--   quality_changed       — User changed quality in settings sheet
--   episode_changed       — Swipe up/down advanced the pager
--   seek                  — User seeked via a UI control

create table if not exists public.playback_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,        -- unique per player mount; groups events into a session
  drama_id text not null,
  episode_id text not null,
  episode_number integer,
  event text not null,
  position_seconds integer,
  duration_seconds integer,
  quality text,
  network_type text,
  error_code text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists playback_events_user_created_idx
  on public.playback_events (user_id, created_at desc);
create index if not exists playback_events_session_idx
  on public.playback_events (session_id);
create index if not exists playback_events_episode_idx
  on public.playback_events (episode_id, created_at desc);

alter table public.playback_events enable row level security;

-- Users can INSERT their own events but cannot read them back from the client.
-- Analytics queries happen server-side under the service role.
drop policy if exists playback_events_insert_self on public.playback_events;
create policy playback_events_insert_self on public.playback_events for insert
  with check (auth.uid() = user_id);
