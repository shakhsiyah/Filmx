-- Payout safeguards (M8).
--
-- Four changes stacked in one migration since they're all small:
--   1. subscriber_seconds_by_creator now filters sessions <30s (threshold
--      prevents accidental taps from attributing subscription revenue).
--   2. creator_earnings grows amount_gbp_minor + fx_rate_to_gbp so the GBP
--      value is locked at earning time, not drift with FX at payout time.
--   3. financial_audit_log table records every admin financial action.
--   4. create_payout_for_creator rejects payouts within 90 days of a
--      creator's first earning (new-creator hold against fraud).

-- ============================================================================
-- 1. Minimum watch threshold on the subscription attribution helper.
--    Only sessions where the subscriber reached >= 30s of position count.
--    All other logic unchanged.
-- ============================================================================
create or replace function public.subscriber_seconds_by_creator(
  p_user_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table(creator_id bigint, seconds bigint)
language sql
stable
security definer
set search_path = public
as $$
  with session_episode_max as (
    select
      pe.session_id,
      pe.episode_id,
      max(coalesce(pe.position_seconds, 0)) as max_pos
    from public.playback_events pe
    where pe.user_id = p_user_id
      and pe.created_at >= p_from
      and pe.created_at <  p_to
      and pe.position_seconds is not null
    group by pe.session_id, pe.episode_id
    having max(coalesce(pe.position_seconds, 0)) >= 30   -- M8.1 threshold
  )
  select
    d.creator_id as creator_id,
    sum(s.max_pos)::bigint as seconds
  from session_episode_max s
  join payload.episodes e on e.id = (s.episode_id)::bigint
  join payload.dramas  d on d.id = e.drama_id
  where d.status = 'published'
    and d.creator_id is not null
  group by d.creator_id
  having sum(s.max_pos) > 0
$$;

-- ============================================================================
-- 2. FX rate lock. Adds two columns to creator_earnings that preserve the
--    GBP equivalent at the moment the row was written, immune to FX drift
--    during the settlement window.
--
--    Policy:
--      - If currency = 'GBP', amount_gbp_minor = creator_share, rate = 1.0.
--      - If currency != 'GBP', amount_gbp_minor is NULL until an admin
--        reconciliation populates it via the fx_rates lookup.
-- ============================================================================
alter table public.creator_earnings
  add column if not exists amount_gbp_minor bigint,
  add column if not exists fx_rate_to_gbp numeric;

-- Backfill existing GBP rows.
update public.creator_earnings
  set amount_gbp_minor = creator_share_minor_units,
      fx_rate_to_gbp = 1.0
  where currency = 'GBP'
    and amount_gbp_minor is null;

-- Snapshot trigger: on INSERT into creator_earnings, lock the GBP value for
-- GBP rows automatically. Non-GBP rows stay NULL for manual reconciliation.
create or replace function public.lock_earning_gbp()
returns trigger
language plpgsql
as $$
begin
  if new.currency = 'GBP' then
    new.amount_gbp_minor := new.creator_share_minor_units;
    new.fx_rate_to_gbp := 1.0;
  end if;
  return new;
end;
$$;

drop trigger if exists creator_earnings_lock_gbp on public.creator_earnings;
create trigger creator_earnings_lock_gbp before insert on public.creator_earnings
  for each row execute function public.lock_earning_gbp();

-- Optional: a tiny helper so admins can bulk-set FX for a currency at EOM.
create or replace function public.lock_earnings_fx(
  p_currency text,
  p_rate_to_gbp numeric
)
returns integer
language sql
security definer
set search_path = public
as $$
  with updated as (
    update public.creator_earnings
       set fx_rate_to_gbp = p_rate_to_gbp,
           amount_gbp_minor = floor(creator_share_minor_units * p_rate_to_gbp)::bigint
     where currency = p_currency
       and amount_gbp_minor is null
    returning 1
  )
  select count(*)::int from updated
$$;

-- ============================================================================
-- 3. Financial audit log. Every admin action against creator_payouts
--    (create, mark paid, set failed) appends a row here.
--    Writes come from the Next.js server actions — the actor id is the
--    Payload users.id of the signed-in staff account.
-- ============================================================================
create table if not exists public.financial_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_staff_id bigint,          -- Payload users.id; nullable for system actions
  actor_label text,               -- email snapshot for audit-table readability
  action text not null,           -- 'create_payout' | 'mark_paid' | 'set_failed' | ...
  target_type text,               -- 'creator_payout' | 'creator_earning' | ...
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists financial_audit_log_actor_idx
  on public.financial_audit_log (actor_staff_id, created_at desc);
create index if not exists financial_audit_log_target_idx
  on public.financial_audit_log (target_type, target_id);

-- Convenience RPC so the CMS can log in one call.
create or replace function public.record_financial_audit(
  p_actor_staff_id bigint,
  p_actor_label text,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.financial_audit_log (
    actor_staff_id, actor_label, action, target_type, target_id, metadata
  )
  values (
    p_actor_staff_id, p_actor_label, p_action, p_target_type, p_target_id, p_metadata
  )
  returning id into v_id;
  return v_id;
end;
$$;

alter table public.financial_audit_log enable row level security;
-- Service role only — no public policies.

-- ============================================================================
-- 4. New-creator 90-day hold. Replaces create_payout_for_creator with a
--    version that checks the creator's earliest earning timestamp and
--    rejects if under 90 days old.
--
--    Returning NULL (same shape as the below-threshold case) keeps the
--    UI contract unchanged — the server action already treats NULL as
--    "no payout created".
-- ============================================================================
create or replace function public.new_creator_hold_days() returns integer
language sql immutable as $$ select 90 $$;

create or replace function public.create_payout_for_creator(
  p_creator_id bigint,
  p_currency text default 'GBP',
  p_created_by bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
  v_min bigint := public.min_payout_minor();
  v_payout_id uuid;
  v_first_earning timestamptz;
begin
  -- New-creator hold: block if the creator's first earning is under
  -- new_creator_hold_days (90) old. Prevents instant-payout fraud.
  select min(created_at)
    into v_first_earning
    from public.creator_earnings
    where creator_id = p_creator_id;
  if v_first_earning is not null
     and v_first_earning > now() - (public.new_creator_hold_days() || ' days')::interval
  then
    return null;
  end if;

  select coalesce(sum(creator_share_minor_units), 0)
    into v_total
    from public.creator_earnings
    where creator_id = p_creator_id
      and status = 'available'
      and currency = p_currency
    for update;

  if v_total < v_min then
    return null;
  end if;

  insert into public.creator_payouts (
    creator_id, currency, amount_minor_units, created_by
  )
  values (p_creator_id, p_currency, v_total, p_created_by)
  returning id into v_payout_id;

  update public.creator_earnings
     set status = 'paid',
         paid_at = now(),
         payout_batch_id = v_payout_id
   where creator_id = p_creator_id
     and status = 'available'
     and currency = p_currency;

  return v_payout_id;
end;
$$;
