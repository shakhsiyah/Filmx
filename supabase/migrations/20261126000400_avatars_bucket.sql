-- public.avatars storage bucket for user profile pictures.
--
-- Public read so <Image source={{ uri }} /> works without auth headers.
-- Authenticated users can only write under their own user-id-prefixed path
-- so one user can't overwrite another's avatar.
--
-- Path convention: {user_id}/avatar-{timestamp}.{ext}
-- The timestamp suffix lets us keep history / rollback without additional
-- metadata; old objects are deleted in the app code when a new one lands.

-- Bucket creation is idempotent via on conflict.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2 * 1024 * 1024,                                      -- 2 MB cap
  array['image/jpeg','image/png','image/webp','image/gif','image/svg+xml']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- RLS: public can read anything (bucket is public), only the owning user
-- can write to their own folder. `storage.foldername(name)` returns the
-- path as a string[] — first element is the user id.
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "avatars_self_write" on storage.objects;
create policy "avatars_self_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_self_update" on storage.objects;
create policy "avatars_self_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_self_delete" on storage.objects;
create policy "avatars_self_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
