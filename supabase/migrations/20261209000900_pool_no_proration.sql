-- Simplify the subscription pool: no duration proration.
-- Each billing period's FULL price contributes to the pool for the month
-- the period STARTED in. Watch-time aggregation is unchanged (still filtered
-- to the sub's own active window + 30s threshold).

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
  v_month_start_ts timestamptz := p_month_start::timestamptz;
  v_month_end_ts timestamptz := (p_month_start + interval '1 month')::timestamptz;
begin
  -- Pool: full price of every billing period that STARTED in this month.
  -- No proration by overlap. Each payment lives in exactly one month.
  for v_row in
    select sbp.price_cents, sbp.currency
    from public.subscription_billing_periods sbp
    where sbp.starts_at >= v_month_start_ts
      and sbp.starts_at <  v_month_end_ts
      and sbp.price_cents is not null
      and sbp.status in ('open','closed')
  loop
    v_pool_gross := v_pool_gross + v_row.price_cents;
    v_currency := coalesce(v_row.currency, v_currency);
  end loop;

  v_pool_net := floor(v_pool_gross * (1 - public.revenue_rule('store_fee')))::bigint;
  v_creator_pool := floor(v_pool_net * public.revenue_rule('subscription_creator_share'))::bigint;
  v_platform_retained := v_pool_net - v_creator_pool;

  select coalesce(sum(seconds), 0) into v_total_seconds
  from public.pool_creator_seconds_for_month(p_month_start);

  delete from public.creator_earnings ce
   where ce.source = 'subscription'
     and (ce.metadata->>'pool_month')::date = p_month_start;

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
        NULL,
        0,
        0,
        floor(v_pool_gross * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_pool_net   * (v_row.seconds::numeric / v_total_seconds))::bigint,
        floor(v_creator_pool * (v_row.seconds::numeric / v_total_seconds))::bigint,
        v_currency,
        'pending',
        jsonb_build_object(
          'pool_month',          p_month_start,
          'pool_gross_minor',    v_pool_gross,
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
