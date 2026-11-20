-- Search events: one row per (user, query) each time a search resolves to a
-- non-empty result set. Used to derive dynamic Trending / Popular / Recent
-- suggestion lists in the mobile search screen.

create table if not exists public.search_events (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete set null,
  query       text not null,
  created_at  timestamptz not null default now()
);

create index if not exists search_events_query_idx
  on public.search_events (lower(query));

create index if not exists search_events_user_created_idx
  on public.search_events (user_id, created_at desc);

create index if not exists search_events_created_idx
  on public.search_events (created_at desc);

alter table public.search_events enable row level security;

-- Authenticated users can insert their own rows. Anonymous rows are allowed
-- (user_id null) so pre-auth exploratory searches still count toward aggregates.
drop policy if exists search_events_insert_self on public.search_events;
create policy search_events_insert_self on public.search_events for insert
  with check (user_id is null or auth.uid() = user_id);

-- Users can read only their own rows (for the Recent list).
drop policy if exists search_events_select_self on public.search_events;
create policy search_events_select_self on public.search_events for select
  using (user_id is not null and auth.uid() = user_id);

-- --- Aggregation RPCs (security definer so they bypass RLS to read all rows) --

create or replace function public.get_trending_searches(p_limit int default 3)
returns table(query text, hits bigint)
language sql security definer
set search_path = public
as $func$
  select lower(query) as query, count(*)::bigint as hits
  from public.search_events
  where created_at > now() - interval '7 days'
  group by lower(query)
  order by hits desc, max(created_at) desc
  limit p_limit;
$func$;

create or replace function public.get_popular_searches(p_limit int default 6)
returns table(query text, hits bigint)
language sql security definer
set search_path = public
as $func$
  select lower(query) as query, count(*)::bigint as hits
  from public.search_events
  group by lower(query)
  order by hits desc, max(created_at) desc
  limit p_limit;
$func$;

-- Allow anon + authenticated to call the aggregation RPCs.
grant execute on function public.get_trending_searches(int) to anon, authenticated;
grant execute on function public.get_popular_searches(int) to anon, authenticated;
