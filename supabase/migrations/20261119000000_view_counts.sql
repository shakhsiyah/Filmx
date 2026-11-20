-- Episode view counts: one row per episode, atomically incremented on each play.
create table if not exists public.episode_view_counts (
  episode_id text primary key,
  count       bigint not null default 0
);

alter table public.episode_view_counts enable row level security;

drop policy if exists "Public read view counts" on public.episode_view_counts;
create policy "Public read view counts"
  on public.episode_view_counts for select using (true);

-- Returns the new count after incrementing.
create or replace function public.increment_episode_view(p_episode_id text)
returns bigint language plpgsql security definer as $func$
declare
  new_count bigint;
begin
  insert into public.episode_view_counts (episode_id, count)
  values (p_episode_id, 1)
  on conflict (episode_id) do update
    set count = episode_view_counts.count + 1
  returning count into new_count;
  return new_count;
end;
$func$;
