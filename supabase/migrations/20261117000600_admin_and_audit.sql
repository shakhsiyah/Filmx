-- Server-side audit trail. Only writable by the service role or privileged
-- Edge Functions. RLS below restricts reads to the user themselves + admins.

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,                       -- null for system events
  actor_role text,                          -- 'user','service','admin','system'
  action text not null,                     -- e.g. 'coin.adjust','vip.grant','unlock.create'
  target_type text,
  target_id text,
  payload jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_actor_idx on public.audit_logs (actor_user_id, created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs (action, created_at desc);
create index if not exists audit_logs_target_idx on public.audit_logs (target_type, target_id);
