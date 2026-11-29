-- Server-side mirror of each user's offline downloads index.
--
-- Scope: metadata only (episode id, drama id, size, device). No file bytes
-- and no license material live here — playback still runs off the local
-- disk and the offline_license_refresh RPC. This table exists purely so:
--   (a) admin can report "this user has N downloads"
--   (b) a future UI can show the user "you downloaded X on your other device"
--
-- Primary key is (user_id, device_id, episode_id) so the same episode
-- downloaded on two devices by the same account is two rows, not a
-- conflict.

create table if not exists public.user_downloads (
  user_id         uuid        not null references auth.users(id) on delete cascade,
  device_id       text        not null,
  episode_id      text        not null,
  drama_id        text        not null,
  drama_title     text        not null,
  episode_number  int         not null,
  size_bytes      bigint      not null default 0,
  license_reason  text        not null default 'unknown',
  downloaded_at   timestamptz not null default now(),

  primary key (user_id, device_id, episode_id)
);

create index if not exists user_downloads_user_idx on public.user_downloads (user_id);
create index if not exists user_downloads_drama_idx on public.user_downloads (user_id, drama_id);

alter table public.user_downloads enable row level security;

-- Each user can only see / modify their own rows.
drop policy if exists user_downloads_select on public.user_downloads;
create policy user_downloads_select on public.user_downloads
  for select using (user_id = auth.uid());

drop policy if exists user_downloads_insert on public.user_downloads;
create policy user_downloads_insert on public.user_downloads
  for insert with check (user_id = auth.uid());

drop policy if exists user_downloads_update on public.user_downloads;
create policy user_downloads_update on public.user_downloads
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists user_downloads_delete on public.user_downloads;
create policy user_downloads_delete on public.user_downloads
  for delete using (user_id = auth.uid());

-- Upsert from the mobile client. Using an RPC keeps the client call-site
-- small and lets us add server-side checks later (e.g. storage quota,
-- device-slot limits) without changing the mobile code.
create or replace function public.offline_record_download(
  p_episode_id     text,
  p_drama_id       text,
  p_drama_title    text,
  p_episode_number int,
  p_size_bytes     bigint,
  p_device_id      text,
  p_license_reason text default 'unknown'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  insert into public.user_downloads
    (user_id, device_id, episode_id, drama_id, drama_title, episode_number, size_bytes, license_reason, downloaded_at)
  values
    (v_user, p_device_id, p_episode_id, p_drama_id, p_drama_title, p_episode_number, p_size_bytes, p_license_reason, now())
  on conflict (user_id, device_id, episode_id)
  do update set
    drama_id       = excluded.drama_id,
    drama_title    = excluded.drama_title,
    episode_number = excluded.episode_number,
    size_bytes     = excluded.size_bytes,
    license_reason = excluded.license_reason,
    downloaded_at  = excluded.downloaded_at;
end;
$$;

grant execute on function public.offline_record_download(text, text, text, int, bigint, text, text) to authenticated;

create or replace function public.offline_forget_download(
  p_episode_id text,
  p_device_id  text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  delete from public.user_downloads
   where user_id = v_user
     and device_id = p_device_id
     and episode_id = p_episode_id;
end;
$$;

grant execute on function public.offline_forget_download(text, text) to authenticated;

-- Convenience: wipe every row for this device (called on logout so the
-- "downloads on this device" list clears even though another device may
-- still have entries).
create or replace function public.offline_forget_device(
  p_device_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  delete from public.user_downloads
   where user_id = v_user
     and device_id = p_device_id;
end;
$$;

grant execute on function public.offline_forget_device(text) to authenticated;
