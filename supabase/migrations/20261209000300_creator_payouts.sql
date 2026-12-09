-- Creator payouts (M4).
--
-- Model:
--   1. Earnings start at status='pending' when written by the coin/subscription
--      triggers (M1/M2).
--   2. After the settlement window (60 days by default), a scheduled call to
--      mark_earnings_available() flips pending -> available.
--   3. Admin triggers create_payout_for_creator() per eligible creator; this
--      bundles their available earnings into a creator_payouts row with
--      status='approved' and flips the included earnings to 'paid'.
--   4. Admin actually sends the money (bank transfer / Stripe one-off) and
--      records the reference via record_payout_payment(id, reference).
--      Status moves 'approved' -> 'paid'.
--   5. Failures/reversals: set_payout_failed(id, reason) rolls included
--      earnings back to 'available' and marks the payout 'failed'.
--
-- The "actually send the money" step stays manual on purpose — the ChatGPT
-- plan explicitly recommends admin-approved payouts until the system is
-- proven, before automating via Stripe Connect.

-- ============================================================================
-- 1. Payout batches. One row per (creator, settlement cycle).
-- ============================================================================
create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id bigint not null,
  currency text not null,
  amount_minor_units bigint not null check (amount_minor_units > 0),

  status text not null default 'approved'
    check (status in ('approved','paid','failed','cancelled')),

  -- Audit trail.
  created_by bigint,  -- Payload users.id of the admin who initiated
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  failed_at timestamptz,

  -- Admin-entered payment reference (bank ref, Stripe transfer id, etc).
  payment_reference text,
  failure_reason text,
  notes text
);

create index if not exists creator_payouts_creator_idx
  on public.creator_payouts (creator_id, created_at desc);
create index if not exists creator_payouts_status_idx
  on public.creator_payouts (status);

-- Settlement window. Overridable later via the revenue_rule function.
create or replace function public.settlement_days() returns integer
language sql immutable as $$ select 60 $$;

-- Minimum payout threshold (minor units). Default £50.
create or replace function public.min_payout_minor() returns bigint
language sql immutable as $$ select 5000::bigint $$;

-- ============================================================================
-- 2. Move eligible pending earnings to available. Safe to call repeatedly.
--    Returns the number of rows advanced.
-- ============================================================================
create or replace function public.mark_earnings_available()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with moved as (
    update public.creator_earnings
       set status = 'available',
           available_at = now()
     where status = 'pending'
       and created_at <= now() - (public.settlement_days() || ' days')::interval
    returning 1
  )
  select count(*)::int into v_count from moved;
  return coalesce(v_count, 0);
end;
$$;

-- ============================================================================
-- 3. Bundle one creator's available earnings into a payout batch.
--    - Only includes earnings sharing the same currency (defaults to GBP).
--    - Skips if the sum is below the threshold; returns NULL.
--    - Atomic: creates creator_payouts row + updates earnings in one tx.
--
-- Returns the new payout row id, or NULL if nothing to pay.
-- ============================================================================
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
begin
  -- Lock the eligible rows so a concurrent call doesn't double-count them.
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

-- ============================================================================
-- 4. Record that the money was actually sent. Admin calls this after a bank
--    transfer / Stripe one-off goes through, with the payment reference.
-- ============================================================================
create or replace function public.record_payout_payment(
  p_payout_id uuid,
  p_payment_reference text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.creator_payouts
     set status = 'paid',
         paid_at = coalesce(paid_at, now()),
         payment_reference = p_payment_reference
   where id = p_payout_id
     and status in ('approved','paid');
end;
$$;

-- ============================================================================
-- 5. Reverse a failed payout: earnings go back to available, payout marked failed.
-- ============================================================================
create or replace function public.set_payout_failed(
  p_payout_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.creator_earnings
     set status = 'available',
         paid_at = null,
         payout_batch_id = null
   where payout_batch_id = p_payout_id;

  update public.creator_payouts
     set status = 'failed',
         failed_at = now(),
         failure_reason = p_reason
   where id = p_payout_id;
end;
$$;

-- ============================================================================
-- 6. RLS: service role only. The staff financial dashboard reads via the
--    service role client (same pattern as creator_earnings).
-- ============================================================================
alter table public.creator_payouts enable row level security;
