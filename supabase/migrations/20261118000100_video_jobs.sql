-- Video processing job queue. Rows are created when an admin uploads an
-- original video; a worker picks them up, runs FFmpeg, uploads HLS to R2,
-- then writes the manifest key back to the Payload episode via the API.

create table if not exists public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  episode_id text not null,                      -- Payload episode id
  drama_id text,
  source_key text not null,                      -- R2 object key of the original upload
  source_bytes bigint,
  requested_renditions text[] not null default array['360p','480p','720p','1080p']::text[],
  status text not null default 'queued' check (status in (
    'queued','processing','packaging','uploading','completed','failed'
  )),
  progress smallint not null default 0 check (progress between 0 and 100),
  hls_master_key text,
  thumbnail_sprite_key text,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create index if not exists video_jobs_status_idx on public.video_jobs (status, created_at);
create index if not exists video_jobs_episode_idx on public.video_jobs (episode_id);

-- RLS: only the service role (worker + admin API) touches this table.
alter table public.video_jobs enable row level security;
