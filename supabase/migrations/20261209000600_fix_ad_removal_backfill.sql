-- Follow-up: the previous migration's backfill used ON CONFLICT (coin_tx_id)
-- which doesn't match the partial unique index defined in M1
-- (creator_earnings_coin_tx_unique has WHERE coin_tx_id IS NOT NULL).
--
-- Fix: swap ON CONFLICT with an explicit existence check in the loop. Also
-- fix the attribution trigger so it uses the same pattern — both paths were
-- silently broken.

-- ============================================================================
-- 1. Rewrite the trigger to use an existence-check instead of ON CONFLICT.
--    Functionally identical: skip if an earning row already references this
--    coin_tx_id. Compatible with the partial unique index.
-- ============================================================================
create or replace function public.attribute_creator_earnings_on_spend()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_episode_id bigint;
  v_drama_id bigint;
  v_creator_id bigint;
  v_drama_status text;
  v_purchased_consumed integer;
  v_avg_price numeric;
  v_currency text;
  v_gross numeric;
  v_net numeric;
  v_share numeric;
  v_exists boolean;
begin
  if new.reason not in ('episode_unlock', 'ad_removal') or new.delta >= 0 then
    return new;
  end if;

  v_purchased_consumed := coalesce((new.metadata->>'purchased_coins_consumed')::integer, 0);
  if v_purchased_consumed <= 0 then
    return new;
  end if;

  begin
    v_episode_id := new.reference_id::bigint;
  exception when others then
    return new;
  end;

  -- Idempotency: skip if an earning for this coin_tx already exists.
  select exists (
    select 1 from public.creator_earnings where coin_tx_id = new.id
  ) into v_exists;
  if v_exists then return new; end if;

  select e.drama_id, d.creator_id, d.status
    into v_drama_id, v_creator_id, v_drama_status
    from payload.episodes e
    join payload.dramas d on d.id = e.drama_id
    where e.id = v_episode_id;

  if v_drama_status is distinct from 'published' then return new; end if;
  if v_creator_id is null then return new; end if;

  v_avg_price := public.weighted_avg_price_per_coin(new.user_id);
  if v_avg_price is null then
    v_gross := 0;
    v_net := 0;
    v_share := 0;
    v_currency := 'GBP';
  else
    select currency
      into v_currency
      from public.purchase_transactions
      where user_id = new.user_id and status = 'verified' and currency is not null
      order by created_at desc
      limit 1;
    v_currency := coalesce(v_currency, 'GBP');

    v_gross := v_purchased_consumed * v_avg_price;
    v_net := v_gross * (1 - public.revenue_rule('store_fee'));
    v_share := v_net * public.revenue_rule('coin_creator_share');
  end if;

  insert into public.creator_earnings (
    creator_id, source, coin_tx_id, user_id, drama_id, episode_id,
    purchased_coins_consumed, gross_minor_units, net_minor_units,
    creator_share_minor_units, currency, status, metadata
  )
  values (
    v_creator_id, 'coin', new.id, new.user_id, v_drama_id, v_episode_id,
    v_purchased_consumed,
    floor(v_gross)::bigint,
    floor(v_net)::bigint,
    floor(v_share)::bigint,
    v_currency,
    'pending',
    jsonb_build_object(
      'avg_price_per_coin_minor', v_avg_price,
      'spend_reason', new.reason
    )
  );

  return new;
end;
$$;

drop trigger if exists coin_tx_credit_earnings on public.coin_transactions;
create trigger coin_tx_credit_earnings after insert on public.coin_transactions
  for each row execute function public.attribute_creator_earnings_on_spend();

-- ============================================================================
-- 2. Backfill (same logic as M9, minus the broken ON CONFLICT).
--    The LEFT JOIN + "ce.id is null" filter already guarantees idempotency.
--    Covers BOTH ad_removal and episode_unlock spends that pre-date the
--    working trigger.
-- ============================================================================
do $$
declare
  r record;
  v_drama_id bigint;
  v_creator_id bigint;
  v_drama_status text;
  v_avg_price numeric;
  v_currency text;
  v_gross numeric;
  v_net numeric;
  v_share numeric;
  v_purchased integer;
  v_episode_id bigint;
begin
  for r in
    select ct.*
      from public.coin_transactions ct
      left join public.creator_earnings ce on ce.coin_tx_id = ct.id
     where ct.reason in ('episode_unlock', 'ad_removal')
       and ct.delta < 0
       and ce.id is null
  loop
    v_purchased := coalesce((r.metadata->>'purchased_coins_consumed')::integer, 0);
    if v_purchased <= 0 then continue; end if;

    begin
      v_episode_id := r.reference_id::bigint;
    exception when others then
      continue;
    end;

    select e.drama_id, d.creator_id, d.status
      into v_drama_id, v_creator_id, v_drama_status
      from payload.episodes e
      join payload.dramas d on d.id = e.drama_id
     where e.id = v_episode_id;
    if v_drama_status is distinct from 'published' then continue; end if;
    if v_creator_id is null then continue; end if;

    v_avg_price := public.weighted_avg_price_per_coin(r.user_id);
    if v_avg_price is null then
      v_gross := 0; v_net := 0; v_share := 0; v_currency := 'GBP';
    else
      select currency into v_currency
        from public.purchase_transactions
       where user_id = r.user_id and status = 'verified' and currency is not null
       order by created_at desc limit 1;
      v_currency := coalesce(v_currency, 'GBP');
      v_gross := v_purchased * v_avg_price;
      v_net := v_gross * (1 - public.revenue_rule('store_fee'));
      v_share := v_net * public.revenue_rule('coin_creator_share');
    end if;

    insert into public.creator_earnings (
      creator_id, source, coin_tx_id, user_id, drama_id, episode_id,
      purchased_coins_consumed, gross_minor_units, net_minor_units,
      creator_share_minor_units, currency, status, created_at, metadata
    )
    values (
      v_creator_id, 'coin', r.id, r.user_id, v_drama_id, v_episode_id,
      v_purchased,
      floor(v_gross)::bigint,
      floor(v_net)::bigint,
      floor(v_share)::bigint,
      v_currency,
      'pending',
      r.created_at,
      jsonb_build_object(
        'avg_price_per_coin_minor', v_avg_price,
        'spend_reason', r.reason,
        'backfilled', true
      )
    );
  end loop;
end
$$;
