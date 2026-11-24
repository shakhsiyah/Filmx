-- Add drama_id to episode_view_counts so views can be aggregated per drama.
alter table public.episode_view_counts
  add column if not exists drama_id text;

-- Backfill drama_id from watch_progress which already stores both ids.
-- Covers all episodes played before this migration was applied.
update public.episode_view_counts evc
set    drama_id = wp.drama_id
from (
  select distinct on (episode_id) episode_id, drama_id
  from   public.watch_progress
) wp
where  evc.episode_id = wp.episode_id
  and  evc.drama_id is null;

-- Update the increment function to accept drama_id. The column is also
-- backfilled on conflict so rows missed by the update above gain a drama_id
-- the next time the episode is played.
create or replace function public.increment_episode_view(
  p_episode_id text,
  p_drama_id   text default null
)
returns bigint language plpgsql security definer as $func$
declare
  new_count bigint;
begin
  insert into public.episode_view_counts (episode_id, drama_id, count)
  values (p_episode_id, p_drama_id, 1)
  on conflict (episode_id) do update
    set count    = episode_view_counts.count + 1,
        drama_id = coalesce(episode_view_counts.drama_id, excluded.drama_id)
  returning count into new_count;
  return new_count;
end;
$func$;

-- View: total plays per drama (all episodes summed).
create or replace view public.drama_view_counts as
  select drama_id, sum(count) as total_views
  from   public.episode_view_counts
  where  drama_id is not null
  group  by drama_id;

-- Grant the anon + authenticated roles read access to the view.
grant select on public.drama_view_counts to anon, authenticated;
