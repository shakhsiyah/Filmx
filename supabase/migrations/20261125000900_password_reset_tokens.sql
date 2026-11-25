-- public.password_reset_tokens — one-shot, short-lived credentials for the
-- self-service password reset flow. Portable by design: nothing references
-- Supabase-specific columns, so swapping auth providers later means only
-- rewriting the single line in password-reset-confirm that actually sets
-- the new password.
--
-- We store a HASH of the token, not the token itself. A DB leak therefore
-- does not hand attackers a passkey — they'd need to invert sha-256. The
-- plaintext is in the user's email inbox + the pg_net call chain.

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  requested_ip inet,
  created_at timestamptz not null default now()
);

-- Lookup by token_hash is the hot path on /confirm.
create index if not exists password_reset_tokens_hash_idx on public.password_reset_tokens (token_hash);
-- Rate-limit lookups scan by user_id + created_at in /request.
create index if not exists password_reset_tokens_user_created_idx
  on public.password_reset_tokens (user_id, created_at desc);

-- No RLS select policy — mobile clients never touch this table. All access
-- is from Edge Functions using the service role.
alter table public.password_reset_tokens enable row level security;

-- Cleanup helper: deletes expired + used tokens older than 7 days. Call
-- from a cron if the table gets large; low-traffic apps can skip this.
create or replace function public.purge_old_password_reset_tokens()
returns int
language sql
security definer
set search_path = public
as $$
  with deleted as (
    delete from public.password_reset_tokens
    where created_at < now() - interval '7 days'
      and (used_at is not null or expires_at < now())
    returning 1
  )
  select count(*)::int from deleted;
$$;
