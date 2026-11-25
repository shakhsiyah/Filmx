-- Add episode_view_counts to the supabase_realtime publication so every home
-- screen receives postgres_changes deltas when any user watches an episode.
-- Without this, home.tsx's subscription on 'episode_view_counts' fires only
-- for changes triggered by the current client, so counts never update live
-- for plays by other users.
--
-- REPLICA IDENTITY FULL ensures UPDATE payloads include the old `count` so
-- the client can compute `(new.count - old.count)` deltas without a round
-- trip.

-- Idempotent: only add to the publication if not already present. Lets this
-- migration co-exist with environments where the table was added manually
-- (e.g. via a direct SQL run before this file was committed).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'episode_view_counts'
  ) then
    execute 'alter publication supabase_realtime add table public.episode_view_counts';
  end if;
end$$;

alter table public.episode_view_counts replica identity full;
