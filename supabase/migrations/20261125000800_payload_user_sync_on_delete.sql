-- Keep Payload AppUsers consistent when a Supabase auth user is deleted
-- by any path OTHER than the Payload admin button (which cleans itself up).
--
-- Two paths this covers:
--   1. Mobile "Delete account" flow → delete-account Edge Function
--   2. Any direct admin.auth.deleteUser(...) call
--
-- Fires a pg_net DELETE against Payload's REST API, keyed on the
-- supabaseUserId we know. If Payload is down or the row is already gone,
-- the request just fails silently — the next backfill run won't re-create
-- the row either (because auth.users is now empty).

create extension if not exists pg_net;

create or replace function public.notify_payload_user_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  api_url text;
  api_key text;
begin
  select decrypted_secret into api_url
    from vault.decrypted_secrets where name = 'payload_api_url' limit 1;
  select decrypted_secret into api_key
    from vault.decrypted_secrets where name = 'payload_sync_api_key' limit 1;

  if api_url is null or api_key is null then
    return OLD;
  end if;

  -- Payload REST: DELETE /api/app-users?where[supabaseUserId][equals]=<uuid>
  -- Delete-many returns 200 regardless of row count, so this is idempotent.
  perform net.http_delete(
    url := rtrim(api_url, '/')
      || '/api/app-users?where[supabaseUserId][equals]=' || OLD.id::text,
    headers := jsonb_build_object('Authorization', 'users API-Key ' || api_key),
    timeout_milliseconds := 10000
  );
  return OLD;
exception when others then
  -- Deletion must never be blocked by a Payload hiccup.
  return OLD;
end $$;

drop trigger if exists on_auth_user_payload_delete on auth.users;
create trigger on_auth_user_payload_delete
  after delete on auth.users
  for each row execute function public.notify_payload_user_deleted();
