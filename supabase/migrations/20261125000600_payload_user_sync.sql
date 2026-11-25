-- Sync new Supabase auth users into Payload's AppUsers collection.
--
-- Supabase is source-of-truth for auth, wallet, and viewing data. Payload
-- holds the editable "profile card" admins actually work on (tags, notes,
-- moderation flags, grant actions). This migration:
--
--   1. Fires a pg_net POST to Payload's /api/app-users whenever auth.users
--      gains a row — alongside the existing handle_new_auth_user that
--      seeds profile + wallet.
--   2. Schedules a nightly reconciliation cron that re-POSTs the last
--      7 days of users so a brief Payload outage doesn't leave gaps. Payload
--      upserts by supabase_user_id, so re-POSTing is idempotent.
--
-- Fire-and-forget: if the POST fails (Payload down, network blip) the
-- signup still succeeds. The reconciliation cron is the safety net.
--
-- One-time Vault setup (per project):
--
--   select vault.create_secret(
--     'https://<payload-domain>',
--     'payload_api_url',
--     'Base URL of the Payload CMS (no trailing slash)'
--   );
--
--   select vault.create_secret(
--     '<Payload API key for the sync service user>',
--     'payload_sync_api_key',
--     'Payload API key — grants write access to app-users only'
--   );
--
-- The API key belongs to a dedicated Payload user (e.g. "supabase-sync")
-- whose role only permits create/update on the app-users collection.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- -------------------------------------------------------------------------
-- Build the Payload upsert body for a given auth user. Factored out so the
-- trigger and the reconciliation cron both emit the same shape.
-- -------------------------------------------------------------------------
create or replace function public.payload_app_user_payload(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'supabaseUserId', u.id::text,
    'email', u.email,
    'displayName', coalesce(p.display_name, split_part(u.email, '@', 1)),
    'avatarUrl', p.avatar_url,
    'countryCode', p.country_code,
    'signedUpAt', to_char(u.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'lastActiveAt', case when u.last_sign_in_at is not null
      then to_char(u.last_sign_in_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    end
  )
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;
$$;

-- -------------------------------------------------------------------------
-- POST to Payload's custom upsert endpoint. The endpoint ("/api/app-users
-- /upsert-by-supabase-id") is implemented in Filmx-cms — see
-- docs/payload-app-users.md. It accepts the body above and does an
-- idempotent create-or-update keyed on supabaseUserId.
-- -------------------------------------------------------------------------
create or replace function public.payload_post_app_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  api_url text;
  api_key text;
  body jsonb;
begin
  select decrypted_secret into api_url
    from vault.decrypted_secrets where name = 'payload_api_url' limit 1;
  select decrypted_secret into api_key
    from vault.decrypted_secrets where name = 'payload_sync_api_key' limit 1;

  -- Missing secrets → silently skip. Lets this trigger co-exist with envs
  -- that haven't connected Payload yet (dev, review apps).
  if api_url is null or api_key is null then
    return;
  end if;

  body := public.payload_app_user_payload(p_user_id);
  if body is null then return; end if;

  perform net.http_post(
    url := rtrim(api_url, '/') || '/api/app-users/upsert-by-supabase-id',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'users API-Key ' || api_key
    ),
    body := body,
    timeout_milliseconds := 10000
  );
exception when others then
  -- Dispatch failures never block the originating insert. The nightly
  -- reconciliation cron will catch any gaps.
  return;
end $$;

-- -------------------------------------------------------------------------
-- Trigger wrapper. Fires AFTER INSERT on auth.users, independently of
-- handle_new_auth_user. Separate trigger (not inlined) so a Payload outage
-- can't cascade into the profile/wallet seed path.
-- -------------------------------------------------------------------------
create or replace function public.notify_payload_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.payload_post_app_user(NEW.id);
  return NEW;
end $$;

drop trigger if exists on_auth_user_payload_sync on auth.users;
create trigger on_auth_user_payload_sync
  after insert on auth.users
  for each row execute function public.notify_payload_new_user();

-- -------------------------------------------------------------------------
-- Reconciliation: nightly cron that re-POSTs every user created in the
-- last 7 days. Payload upserts, so repeated calls are harmless. 7 days
-- gives plenty of headroom beyond typical outage windows while keeping
-- the per-run request count bounded.
-- -------------------------------------------------------------------------
create or replace function public.payload_reconcile_recent_users()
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
    where created_at > now() - interval '7 days'
    order by created_at desc
    limit 1000
  loop
    perform public.payload_post_app_user(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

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
  '17 3 * * *',  -- 03:17 UTC — off-peak, offset from other hourly jobs
  $$ select public.payload_reconcile_recent_users(); $$
);
