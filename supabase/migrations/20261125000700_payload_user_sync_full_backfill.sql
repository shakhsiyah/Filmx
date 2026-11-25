-- Follow-up to 20261125000600_payload_user_sync.sql.
--
-- The initial reconcile capped at 7 days — enough for a brief Payload
-- outage, but it misses users who signed up before Payload was first
-- wired in. Replace it with:
--
--   - payload_backfill_all_users()         : one-shot, scans every auth user
--   - payload_reconcile_recent_users(days) : nightly tick, parameterised
--
-- Both are idempotent (Payload upserts by supabaseUserId), so re-running
-- costs HTTP calls but never duplicates rows.

create or replace function public.payload_reconcile_recent_users(p_days int default 30)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from auth.users
    where created_at > now() - make_interval(days => p_days)
    order by created_at desc
    limit 5000
  loop
    perform public.payload_post_app_user(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- One-shot: backfill every user, regardless of signup date. Use after
-- wiring Payload for the first time, or after a longer outage. Batched
-- in 500-row chunks to keep pg_net's queue from blowing up on big tables.
create or replace function public.payload_backfill_all_users()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from auth.users order by created_at asc
  loop
    perform public.payload_post_app_user(r.id);
    n := n + 1;
    if n % 500 = 0 then
      perform pg_sleep(1);
    end if;
  end loop;
  return n;
end $$;

-- Nightly cron now uses a 30-day window instead of the previous 7.
do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'payload-reconcile-users-nightly';
exception when others then
  null;
end $$;

select cron.schedule(
  'payload-reconcile-users-nightly',
  '17 3 * * *',
  $$ select public.payload_reconcile_recent_users(30); $$
);
