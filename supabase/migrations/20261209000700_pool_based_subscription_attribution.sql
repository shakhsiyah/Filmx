-- M9 — Switch VIP subscription attribution to a GLOBAL POOL model.
--
-- Old model (user-centric): each sub's £5.24 was its own pool, split only
-- among creators THAT subscriber watched. Rahima could earn £5.24 from each
-- subscriber additively.
--
-- New model (pool / pro-rata): per CALENDAR MONTH, sum all VIP sub net
-- revenue → one global creator pool. Split by every creator's share of the
-- total watched seconds across every VIP subscriber in the month. Each
-- creator gets ONE earning row per month.
--
--   pool = sum(billing_period.price_cents × (1 - store_fee)) × 0.5
--          for billing periods that overlap the calendar month
--   creator_share = pool × (creator_seconds / platform_total_seconds)
--
-- Recomputes are idempotent: re-running for the same month deletes the
-- existing subscription rows for that month and writes a fresh set.

-- ============================================================================
-- 1. Metadata table so admins (and the dashboard) can see the pool breakdown
--    independent of individual creator_earnings rows.
-- ============================================================================
create table if not exists public.subscription_pool_periods (
  id uuid primary key default gen_random_uuid(),
  month_start date not null unique,
  currency text not null default 'GBP',
  gross_minor_units bigint not null default 0,
  net_minor_units bigint not null default 0,
  creator_pool_minor_units bigint not null default 0,
  platform_retained_minor_units bigint not null default 0,
  total_seconds bigint not null default 0,
  creator_count integer not null default 0,
  status text not null default 'open' check (status in ('open','closed')),
  computed_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists sub_pool_month_idx
  on public.subscription_pool_periods (month_start desc);

-- ============================================================================
-- 2. Per-month aggregator: returns rows of (creator_id, seconds) watched by
--    any VIP subscriber during the month. Uses the M8.1 >=30s threshold.
--
--    A watch session counts only if, at the time of the event, the user had
--    an active subscription_billing_periods row covering that moment.
-- ============================================================================
create or replace function public.pool_creator_seconds_for_month(
  p_month_start date
)
returns table(creator_id bigint, seconds bigint)
language sql
stable
security definer
set search_path = public
as $$
  with month_bounds as (
    select
      (p_month_start)::timestamptz as starts_at,
      (p_month_start + interval '1 month')::timestamptz as ends_at
  ),
  -- Watch sessions, filtered to events inside the month AND only when the
  -- user had an active billing period covering the event.
  qualifying_sessions as (
    select
      pe.user_id,
      pe.session_id,
      pe.episode_id,
      max(coalesce(pe.position_seconds, 0)) as max_pos
    from public.playback_events pe
    join public.subscription_billing_periods sbp
      on sbp.user_id = pe.user_id
     and pe.created_at >= sbp.starts_at
     and pe.created_at <  sbp.ends_at
    cross join month_bounds mb
    where pe.created_at >= mb.starts_at
      and pe.created_at <  mb.ends_at
      and pe.position_seconds is not null
    group by pe.user_id, pe.session_id, pe.episode_id
    having max(coalesce(pe.position_seconds, 0)) >= 30
  )
  select
    d.creator_id,
    sum(q.max_pos)::bigint as seconds
  from qualifying_sessions q
  join payload.episodes e on e.id = (q.episode_id)::bigint
  join payload.dramas  d on d.id = e.drama_id
  where d.status = 'published'
    and d.creator_id is not null
  group by d.creator_id
  having sum(q.max_pos) > 0
$$;

-- ============================================================================
-- 3. Main recompute function. Idempotent: wipes subscription rows for the
--    month and rebuilds them. Writes the pool metadata row too so admins
--    can see gross/net/platform split independently.
--
--    Returns the number of creator rows written (0 = nobody earned this month).
-- ============================================================================
create or replace function public.recompute_subscription_pool(
  p_month_start date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pool_gross bigint := 0;
  v_pool_net   bigint := 0;
  v_creator_pool bigint := 0;
  v_platform_retained bigint := 0;
  v_total_seconds bigint := 0;
  v_currency text := 'GBP';
  v_row record;
  v_inserted integer := 0;
  v_overlap_seconds numeric;
  v_period_seconds numeric;
  v_contribution bigint;
  v_month_start_ts timestamptz := p_month_start::timestamptz;
  v_month_end_ts timestamptz := (p_month_start + interval '1 month')::timestamptz;
begin
  -- Pool: sum of each overlapping billing period's net × (overlap / period length),
  -- so a sub whose window straddles a month boundary only contributes the
  -- fraction that falls inside this month.
  for v_row in
    select
      sbp.price_cents,
      sbp.currency,
      sbp.starts_at,
      sbp.ends_at
    from public.subscription_billing_periods sbp
    where sbp.starts_at < v_month_end_ts
      and sbp.ends_at   > v_month_start_ts
      and sbp.price_cents is not null
      and sbp.status in ('open','closed')
  loop
    v_period_seconds := extract(epoch from (v_row.ends_at - v_row.starts_at));
    if v_period_seconds <= 0 then continue; end if;
    v_overlap_seconds := extract(epoch from (
      least(v_row.ends_at, v_month_end_ts)
      - greatest(v_row.starts_at, v_month_start_ts)
    ));
    if v_overlap_seconds <= 0 then continue; end if;

    v_contribution := floor(v_row.price_cents * (v_overlap_seconds / v_period_seconds))::bigint;
    v_pool_gross := v_pool_gross + v_contribution;
    v_currency := coalesce(v_row.currency, v_currency);
  end loop;

  v_pool_net := floor(v_pool_gross * (1 - public.revenue_rule('store_fee')))::bigint;
  v_creator_pool := floor(v_pool_net * public.revenue_rule('subscription_creator_share'))::bigint;
  v_platform_retained := v_pool_net - v_creator_pool;

  -- Total platform-wide watch seconds for the month.
  select coalesce(sum(seconds), 0) into v_total_seconds
  from public.pool_creator_seconds_for_month(p_month_start);

  -- Wipe any previous subscription rows for this month (idempotency).
  delete from public.creator_earnings ce
   where ce.source = 'subscription'
     and (ce.metadata->>'pool_month')::date = p_month_start;

  -- Write one row per creator with a non-zero share.
  if v_total_seconds > 0 and v_creator_pool > 0 then
    for v_row in
      select creator_id, seconds
      from public.pool_creator_seconds_for_month(p_month_start)
    loop
      insert into public.creator_earnings (
        creator_id, source, user_id, drama_id,
        purchased_coins_consumed,
        gross_minor_units, net_minor_units,
        creator_share_minor_units, currency, status, metadata
      )
      values (
        v_row.creator_id,
        'subscription',
        '00000000-0000-0000-0000-000000000000'::uuid,  -- pool-level attribution
        0,
        0,
        floor(v_pool_gross * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_pool_net   * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_creator_pool * (v_row.seconds::numeric / v_total_seconds))::bigint,
        v_currency,
        'pending',
        jsonb_build_object(
          'pool_month',          p_month_start,
          'pool_net_minor',      v_pool_net,
          'pool_creator_minor',  v_creator_pool,
          'creator_seconds',     v_row.seconds,
          'platform_seconds',    v_total_seconds,
          'watch_share_pct',     round((v_row.seconds::numeric / v_total_seconds) * 100, 2)
        )
      );
      v_inserted := v_inserted + 1;
    end loop;
  end if;

  -- Upsert the pool metadata row.
  insert into public.subscription_pool_periods (
    month_start, currency,
    gross_minor_units, net_minor_units,
    creator_pool_minor_units, platform_retained_minor_units,
    total_seconds, creator_count,
    status, computed_at
  )
  values (
    p_month_start, v_currency,
    v_pool_gross, v_pool_net,
    v_creator_pool, v_platform_retained,
    v_total_seconds, v_inserted,
    'open', now()
  )
  on conflict (month_start) do update
    set currency = excluded.currency,
        gross_minor_units = excluded.gross_minor_units,
        net_minor_units = excluded.net_minor_units,
        creator_pool_minor_units = excluded.creator_pool_minor_units,
        platform_retained_minor_units = excluded.platform_retained_minor_units,
        total_seconds = excluded.total_seconds,
        creator_count = excluded.creator_count,
        computed_at = now();

  return v_inserted;
end;
$$;

-- ============================================================================
-- 4. Close a month's pool: flips status from open → closed. Admins run this
--    at month-end once they're confident the numbers are final.
-- ============================================================================
create or replace function public.close_subscription_pool(
  p_month_start date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.subscription_pool_periods
     set status = 'closed',
         closed_at = now()
   where month_start = p_month_start
     and status = 'open';
end;
$$;

-- ============================================================================
-- 5. Convenience: recompute the current and previous month in one call.
--    This is what the cron should hit — keeps live attribution fresh and
--    catches any late-arriving watch events from the previous month.
-- ============================================================================
create or replace function public.recompute_current_and_previous_month()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current date := date_trunc('month', now())::date;
  v_previous date := (date_trunc('month', now()) - interval '1 month')::date;
  v_total integer := 0;
begin
  v_total := v_total + public.recompute_subscription_pool(v_previous);
  v_total := v_total + public.recompute_subscription_pool(v_current);
  return v_total;
end;
$$;

-- ============================================================================
-- 6. Deprecate the per-subscriber attribution functions by making them no-ops
--    for subscription attribution. Keep attribute_subscription_period as a
--    thin wrapper that redirects to the pool recompute, so any existing cron
--    / edge function calling it still works.
-- ============================================================================
create or replace function public.attribute_subscription_period(p_period_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.subscription_billing_periods%rowtype;
  v_month_start date;
begin
  select * into v_period
    from public.subscription_billing_periods
    where id = p_period_id;
  if not found then return 0; end if;

  -- Mark the period closed so the UI still shows it as processed.
  update public.subscription_billing_periods
     set status = 'closed', closed_at = now()
   where id = p_period_id and status = 'open';

  -- Pool model doesn't care about individual periods — just recompute the
  -- month that this period's starts_at falls into.
  v_month_start := date_trunc('month', v_period.starts_at)::date;
  return public.recompute_subscription_pool(v_month_start);
end;
$$;

-- close_due_subscription_periods now calls the pool recompute too.
create or replace function public.close_due_subscription_periods()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  -- Mark all expired open periods as closed.
  update public.subscription_billing_periods
     set status = 'closed', closed_at = now()
   where status = 'open' and ends_at <= now();

  -- Then recompute the pools for the current and previous month.
  v_count := public.recompute_current_and_previous_month();
  return v_count;
end;
$$;
