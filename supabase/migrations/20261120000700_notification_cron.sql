-- Hourly cron tick for eval-notification-triggers.
--
-- Runs at :00 of every UTC hour and POSTs to the Edge Function with the
-- shared internal secret. Templates with trigger.mode='scheduled' and a
-- matching cadence/hour get evaluated + dispatched on this tick.
--
-- Uses the three extensions Supabase enables by default:
--   - pg_cron           : CRON-style scheduler running inside Postgres
--   - pg_net            : async HTTP client callable from SQL
--   - supabase_vault    : encrypted secret store (vault.decrypted_secrets)
--
-- This migration reads two named secrets from Supabase Vault. Supabase's
-- hosted Postgres blocks `ALTER DATABASE ... SET` for custom `app.*`
-- parameters, so Vault is the supported way to carry secrets into cron SQL.
--
-- One-time setup (run once per project in the Supabase SQL editor):
--
--   select vault.create_secret(
--     '<SEND_NOTIFICATION_SECRET value>',
--     'send_notification_secret',
--     'Internal secret shared with send-notification + eval-notification-triggers'
--   );
--
--   select vault.create_secret(
--     'https://<project-ref>.functions.supabase.co',
--     'supabase_functions_url',
--     'Base URL of the project''s Edge Functions endpoint'
--   );
--
-- If a secret with that name already exists, use vault.update_secret(id, ...)
-- instead — look up the id with `select id, name from vault.secrets`.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove any prior schedule so this migration is safely re-runnable.
do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'eval-notification-triggers-hourly';
exception when others then
  -- unschedule throws if the job doesn't exist; ignore.
  null;
end $$;

select cron.schedule(
  'eval-notification-triggers-hourly',
  '0 * * * *',  -- every hour at :00 UTC
  $$
    select net.http_post(
      url := (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'supabase_functions_url'
        limit 1
      ) || '/eval-notification-triggers',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'send_notification_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $$
);

-- Monitoring helper: returns the last 20 cron executions so admins can see
-- whether the hourly tick is actually firing.
create or replace function public.notification_cron_recent_runs()
returns table (
  runid bigint,
  jobname text,
  status text,
  return_message text,
  start_time timestamptz,
  end_time timestamptz
)
language sql security definer
set search_path = public, cron
as $$
  select r.runid, j.jobname, r.status, r.return_message, r.start_time, r.end_time
  from cron.job_run_details r
  join cron.job j on j.jobid = r.jobid
  where j.jobname like 'eval-notification-triggers%'
  order by r.start_time desc
  limit 20;
$$;

grant execute on function public.notification_cron_recent_runs() to authenticated;
