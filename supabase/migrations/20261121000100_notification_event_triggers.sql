-- Postgres triggers that fire notification events via pg_net into the
-- dispatch-event Edge Function. Covers event sources that happen in DB-only
-- paths (where no Edge Function is the system of record).
--
-- Why DB triggers rather than wiring from client code?
--   - Secrets never leave the server.
--   - Fires regardless of which client inserts the row (mobile, admin, future
--     backfill script, server-to-server integration).
--   - Already-present pg_net + vault infrastructure from the hourly cron
--     migration (20261120000700_notification_cron.sql) — no new deps.
--
-- Reads the Vault secrets created in the prior migration's setup:
--   - supabase_functions_url
--   - send_notification_secret

create extension if not exists pg_net;

-- -------------------------------------------------------------------------
-- user.device_registered: fires on INSERT into user_devices with a real
-- expo_push_token. Also fires on UPDATE if expo_push_token transitions from
-- NULL → a value (user re-enabled notifications or first-time grant after a
-- cold install) — in both cases the "new device" template is appropriate.
-- -------------------------------------------------------------------------
create or replace function public.notify_device_registered()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  fn_url text;
  secret text;
  is_new_token boolean;
begin
  -- Only interested in rows that end up with a push token attached.
  if NEW.expo_push_token is null then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    is_new_token := true;
  else
    is_new_token := OLD.expo_push_token is null and NEW.expo_push_token is not null;
  end if;

  if not is_new_token then
    return NEW;
  end if;

  -- Resolve the dispatch URL + secret from Vault (same pattern as the hourly
  -- cron). If either is missing, silently skip — we never want to break the
  -- originating write just because notifications aren't configured.
  select decrypted_secret into fn_url
  from vault.decrypted_secrets where name = 'supabase_functions_url' limit 1;
  select decrypted_secret into secret
  from vault.decrypted_secrets where name = 'send_notification_secret' limit 1;

  if fn_url is null or secret is null then
    return NEW;
  end if;

  perform net.http_post(
    url := fn_url || '/dispatch-event',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-internal-secret', secret
    ),
    body := jsonb_build_object(
      'event', 'user.device_registered',
      'payload', jsonb_build_object(
        'userId', NEW.user_id::text,
        'deviceId', NEW.device_id,
        'platform', NEW.platform
      ),
      'triggeredBy', 'trigger:user_devices'
    ),
    timeout_milliseconds := 10000
  );

  return NEW;
exception when others then
  -- Never block the originating insert/update on dispatch failure.
  return NEW;
end;
$$;

drop trigger if exists trg_user_devices_notify on public.user_devices;
create trigger trg_user_devices_notify
after insert or update of expo_push_token on public.user_devices
for each row execute function public.notify_device_registered();
