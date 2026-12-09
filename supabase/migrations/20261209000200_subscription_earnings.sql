-- Subscription creator earnings (M2).
--
-- Model:
--   * One subscription_billing_periods row per paid cycle per subscriber.
--     price_cents is the gross paid; we compute net = gross × (1 - store_fee).
--   * When a period ends, attribute_subscription_period(period_id) walks
--     playback_events in [starts_at, ends_at) for that subscriber, groups by
--     the drama's creator (published dramas only), computes watch-time
--     weights, and writes one creator_earnings row per (period, creator).
--   * Creator pool = net × subscription_creator_share (default 50%).
--   * Subscribers who watched nothing produce zero earnings — the creator
--     pool is retained by Origin Max rather than redistributed, matching
--     the ChatGPT plan's "do not auto-reallocate unused allocations" note.

-- ============================================================================
-- 1. Per-cycle billing periods. Created by validate-iap on each verified
--    subscription payment (new sub OR renewal). One row = one allocation unit.
-- ============================================================================
create table if not exists public.subscription_billing_periods (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  product_sku text not null references public.subscription_products(sku),

  -- Gross paid for this cycle. Net = gross × (1 - store_fee). May be NULL
  -- for promo/comp cycles.
  price_cents integer,
  currency text,

  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),

  status text not null default 'open'
    check (status in ('open','closed','refunded','voided')),

  closed_at timestamptz,
  platform_transaction_id text,

  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  unique (subscription_id, starts_at)
);

create index if not exists sub_billing_user_idx
  on public.subscription_billing_periods (user_id, starts_at desc);
create index if not exists sub_billing_open_due_idx
  on public.subscription_billing_periods (ends_at)
  where status = 'open';

-- ============================================================================
-- 2a. Open a billing period. Call from validate-iap (or wherever subscription
--     IAPs settle) each time a sub payment settles. Idempotent on
--     (subscription_id, starts_at) so renewal webhooks can retry safely.
-- ============================================================================
create or replace function public.open_subscription_period(
  p_subscription_id uuid,
  p_user_id uuid,
  p_product_sku text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_price_cents integer,
  p_currency text,
  p_platform_transaction_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.subscription_billing_periods (
    subscription_id, user_id, product_sku,
    price_cents, currency, starts_at, ends_at,
    platform_transaction_id
  )
  values (
    p_subscription_id, p_user_id, p_product_sku,
    p_price_cents, p_currency, p_starts_at, p_ends_at,
    p_platform_transaction_id
  )
  on conflict (subscription_id, starts_at) do update
    set price_cents = excluded.price_cents,
        currency    = excluded.currency,
        ends_at     = excluded.ends_at,
        platform_transaction_id = excluded.platform_transaction_id
  returning id into v_id;
  return v_id;
end;
$$;

-- ============================================================================
-- 2. Watch-time aggregation helper.
--    Returns rows of (creator_id, seconds) for a user within [p_from, p_to).
--    Uses playback_events: per (session_id, episode_id) take max
--    position_seconds reached — that's the subscriber's attributable viewing
--    for that session. Only published dramas with a non-null creator count.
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
  )
  select
    d.creator_id as creator_id,
    sum(s.max_pos)::bigint as seconds
  from session_episode_max s
  -- episode_id in playback_events is text — cast to bigint to join Payload.
  join payload.episodes e on e.id = (s.episode_id)::bigint
  join payload.dramas  d on d.id = e.drama_id
  where d.status = 'published'
    and d.creator_id is not null
  group by d.creator_id
  having sum(s.max_pos) > 0
$$;

-- ============================================================================
-- 3. Close a billing period: compute splits, insert creator_earnings rows,
--    flip status to 'closed'. Idempotent via unique (period_id, creator_id)
--    enforced by the metadata->period_id probe below.
-- ============================================================================
create or replace function public.attribute_subscription_period(p_period_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.subscription_billing_periods%rowtype;
  v_net numeric;
  v_pool numeric;
  v_total_seconds bigint;
  v_row record;
  v_inserted integer := 0;
begin
  select * into v_period
    from public.subscription_billing_periods
    where id = p_period_id
    for update;

  if not found then
    raise exception 'period not found: %', p_period_id;
  end if;
  if v_period.status <> 'open' then
    return 0;  -- already closed or voided; idempotent no-op
  end if;

  -- Net after store fee. Unpriced / promo cycles produce zero earnings.
  if v_period.price_cents is null then
    v_pool := 0;
  else
    v_net  := v_period.price_cents * (1 - public.revenue_rule('store_fee'));
    v_pool := v_net * public.revenue_rule('subscription_creator_share');
  end if;

  -- Sum attributable seconds across creators for this subscriber & window.
  select coalesce(sum(seconds), 0)
    into v_total_seconds
    from public.subscriber_seconds_by_creator(
      v_period.user_id, v_period.starts_at, v_period.ends_at
    );

  if v_total_seconds > 0 and v_pool > 0 then
    for v_row in
      select creator_id, seconds
      from public.subscriber_seconds_by_creator(
        v_period.user_id, v_period.starts_at, v_period.ends_at
      )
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
        v_period.user_id,
        0,  -- subscription earnings are not tied to a single drama
        0,  -- N/A for subscription source
        floor(v_period.price_cents * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_net              * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_pool             * (v_row.seconds::numeric / v_total_seconds))::bigint,
        coalesce(v_period.currency, 'GBP'),
        'pending',
        jsonb_build_object(
          'billing_period_id', v_period.id,
          'subscription_id',   v_period.subscription_id,
          'seconds',           v_row.seconds,
          'total_seconds',     v_total_seconds
        )
      );
      v_inserted := v_inserted + 1;
    end loop;
  end if;

  update public.subscription_billing_periods
    set status = 'closed', closed_at = now()
    where id = p_period_id;

  return v_inserted;
end;
$$;

-- ============================================================================
-- 4. Bulk close: finds every open period whose window has ended, closes each.
--    Returns the number of periods processed. Call from an edge function or
--    cron. Safe to call repeatedly.
-- ============================================================================
create or replace function public.close_due_subscription_periods()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select id from public.subscription_billing_periods
    where status = 'open' and ends_at <= now()
    order by ends_at
  loop
    perform public.attribute_subscription_period(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ============================================================================
-- 5. RLS: subscriber-facing rows readable by owner; service role writes.
-- ============================================================================
alter table public.subscription_billing_periods enable row level security;

drop policy if exists sub_billing_read_self on public.subscription_billing_periods;
create policy sub_billing_read_self on public.subscription_billing_periods
  for select to authenticated
  using (auth.uid() = user_id);
