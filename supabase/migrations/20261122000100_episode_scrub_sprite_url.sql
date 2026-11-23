-- Switch scrub-preview sprites from a Payload Media upload relation to a
-- plain R2 URL stored directly on the episode. Avoids Media-gallery pollution
-- for machine-generated artefacts + lets the ffmpeg worker upload straight to
-- R2 without a Payload round-trip.
--
-- Backfills existing values by composing the public R2 URL from the already-
-- uploaded media row's filename. Assumes `NEXT_PUBLIC_R2_PUBLIC_URL` points at
-- https://video.originmax.ai (adjust the literal if your R2 subdomain differs).

alter table payload.episodes add column if not exists scrub_sprite_url text;

-- Backfill only when the old relation column is present (idempotent guard so
-- re-running after a partial apply or on a DB that skipped the relation step
-- does not raise "column does not exist").
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'payload'
      and table_name   = 'episodes'
      and column_name  = 'scrub_sprite_id'
  ) then
    update payload.episodes e
    set scrub_sprite_url = 'https://video.originmax.ai/media/' || m.filename
    from payload.media m
    where e.scrub_sprite_id = m.id and e.scrub_sprite_url is null;

    alter table payload.episodes drop column if exists scrub_sprite_id;
  end if;
end;
$$;
