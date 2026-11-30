-- Switch the eval-notification-triggers cron from hourly to every 15 min
-- so scheduled templates can fire at :00, :15, :30, :45 in each user's
-- device-local time. Previously only hourly precision was possible, which
-- made requests like "9:30pm bedtime reminder" impossible.
--
-- Safe to re-run: unschedule-by-jobname is idempotent.

-- 1. Remove the old hourly job.
do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'eval-notification-triggers-hourly';
exception when others then null;
end;
$$;

-- 2. Register the new 15-minute job. Reuses the service-role secret
-- fetched from Vault that the hourly job used, so nothing else moves.
select cron.schedule(
  'eval-notification-triggers-15min',
  '*/15 * * * *',
  format(
    $cmd$
    select net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || vault.read('supabase_service_role_key')
      ),
      body := jsonb_build_object('source', 'cron')
    ) as request_id;
    $cmd$,
    (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'supabase_url'
    ) || '/functions/v1/eval-notification-triggers'
  )
);

-- 3. Sanity check: show the new job for grep-friendly verification.
do $$
declare
  v_count int;
begin
  select count(*) into v_count
  from cron.job
  where jobname = 'eval-notification-triggers-15min';
  raise notice '[notification-cron] jobs matching eval-notification-triggers-15min: %', v_count;
end;
$$;
