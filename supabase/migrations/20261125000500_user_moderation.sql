-- public.user_moderation — admin-managed ban / shadow-ban / notes state.
--
-- One row per auth.users entry. Rows are created lazily the first time an
-- admin edits a user, so a missing row is interpreted as "no moderation
-- state" (not banned, no notes). Enforcement:
--   - banned=true          → is_banned() rejects session-bound RPCs
--   - shadow_banned=true   → is_shadow_banned() lets user see their own
--                            reviews/comments but filters them out of
--                            public queries (callers opt in by joining)
--
-- RLS is strict: only service_role writes; the owning user can read their
-- own row (so the app can show a soft "account suspended" screen); no one
-- else can read.
create table if not exists public.user_moderation (
  user_id uuid primary key references auth.users(id) on delete cascade,
  banned boolean not null default false,
  ban_reason text,
  banned_at timestamptz,
  banned_by text,                 -- Payload admin id/email; free text so we
                                  -- don't FK into Payload's schema.
  shadow_banned boolean not null default false,
  admin_notes text,               -- textarea for support context
  updated_at timestamptz not null default now()
);

create index if not exists user_moderation_banned_idx on public.user_moderation (banned) where banned;

drop trigger if exists user_moderation_set_updated_at on public.user_moderation;
create trigger user_moderation_set_updated_at before update on public.user_moderation
  for each row execute function public.set_updated_at();

-- Set banned_at automatically when `banned` flips true, and clear it when
-- it flips false. Keeps the timestamp honest without relying on admins to
-- fill it in manually from Payload.
create or replace function public.user_moderation_touch_banned_at()
returns trigger language plpgsql as $$
begin
  if TG_OP = 'INSERT' then
    if NEW.banned then NEW.banned_at := coalesce(NEW.banned_at, now()); end if;
  else
    if NEW.banned and not OLD.banned then NEW.banned_at := now();
    elsif not NEW.banned and OLD.banned then NEW.banned_at := null;
    end if;
  end if;
  return NEW;
end $$;

drop trigger if exists user_moderation_banned_at on public.user_moderation;
create trigger user_moderation_banned_at before insert or update on public.user_moderation
  for each row execute function public.user_moderation_touch_banned_at();

-- === helpers =============================================================
-- Callable from other SECURITY DEFINER RPCs and Edge Functions to gate
-- actions on banned users. Returns false (not banned) for users with no
-- moderation row, matching "default lenient" semantics.
create or replace function public.is_banned(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select banned from public.user_moderation where user_id = p_user_id), false);
$$;

create or replace function public.is_shadow_banned(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select shadow_banned from public.user_moderation where user_id = p_user_id), false);
$$;

-- === RLS ================================================================
alter table public.user_moderation enable row level security;

-- Users can read their own row — used by the app to show a soft "account
-- suspended" screen instead of a confusing permission error.
drop policy if exists user_moderation_self_read on public.user_moderation;
create policy user_moderation_self_read on public.user_moderation
  for select using (auth.uid() = user_id);

-- No client-side writes. All writes go through service_role (Payload hooks
-- + admin-grant-coins-style Edge Functions), which bypasses RLS.
