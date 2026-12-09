-- Creator earnings foundation (M1).
--
-- Attribution model:
--   * Each coin_transactions row with reason='episode_unlock' (content unlock
--     OR ad removal) attributes a share of the spend to the drama's creator.
--   * Only coins that came from a `purchase` (real money) generate creator
--     earnings. Promo/reward/signup coins contribute zero.
--   * The purchased-vs-promo balance is tracked on coin_wallets and consumed
--     pro-rata at spend time: if the wallet is 60 purchased + 40 promo and the
--     user spends 10 coins, 6 attribute to the purchased bucket.
--   * Dollar value per purchased coin = user's lifetime-weighted-average price,
--     computed as sum(purchase_transactions.price_cents) / sum(coins_credited).
--   * Creator share = purchased_coins_consumed * avg_price × 0.70 (store fee) × 0.50.
--   * Earnings are only recorded for dramas whose Payload row is published.

-- ============================================================================
-- 1. Extend purchase_transactions with coins_credited so the per-coin price is
--    computable from one table alone. price_cents + currency already exist.
-- ============================================================================
alter table public.purchase_transactions
  add column if not exists coins_credited integer check (coins_credited is null or coins_credited > 0);

-- ============================================================================
-- 2. Track the user's purchased-coin subbalance on coin_wallets.
--    balance = purchased_balance + promo_balance (promo tracked as remainder).
-- ============================================================================
alter table public.coin_wallets
  add column if not exists purchased_balance integer not null default 0
    check (purchased_balance >= 0);

-- ============================================================================
-- 3. Creator earnings ledger. Every row represents the creator's share of a
--    single spend event. Status transitions:
--      pending   -> earnings recorded, not yet eligible (within 60-day window)
--      available -> payout-eligible after settlement period
--      paid      -> settled in a creator payout batch
--      adjusted  -> refunded / reversed
-- ============================================================================
create table if not exists public.creator_earnings (
  id uuid primary key default gen_random_uuid(),

  -- Applicant id from Payload (the "creator" relation on dramas).
  -- Payload uses integer ids for its collections — stored as bigint here.
  creator_id bigint not null,

  source text not null check (source in ('coin','subscription')),

  -- References back to the originating transaction / content.
  coin_tx_id uuid references public.coin_transactions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  drama_id bigint not null,
  episode_id bigint,

  -- Money breakdown (all in minor units of `currency`, e.g. pence for GBP).
  purchased_coins_consumed integer not null check (purchased_coins_consumed >= 0),
  gross_minor_units bigint not null check (gross_minor_units >= 0),
  net_minor_units bigint not null check (net_minor_units >= 0),
  creator_share_minor_units bigint not null check (creator_share_minor_units >= 0),
  currency text not null,

  status text not null default 'pending'
    check (status in ('pending','available','paid','adjusted')),

  -- Timing.
  created_at timestamptz not null default now(),
  available_at timestamptz,
  paid_at timestamptz,
  payout_batch_id uuid,  -- filled when a payout batch includes this row

  metadata jsonb not null default '{}'::jsonb
);

create index if not exists creator_earnings_creator_status_idx
  on public.creator_earnings (creator_id, status);
create index if not exists creator_earnings_drama_idx
  on public.creator_earnings (drama_id);
create index if not exists creator_earnings_created_idx
  on public.creator_earnings (created_at desc);
create unique index if not exists creator_earnings_coin_tx_unique
  on public.creator_earnings (coin_tx_id)
  where coin_tx_id is not null;

-- ============================================================================
-- 4. Store fee + split ratios. Centralised so M4 admin can tweak later.
--    Returned as numeric fractions (0..1).
-- ============================================================================
create or replace function public.revenue_rule(p_key text)
returns numeric
language sql
immutable
as $$
  select case p_key
    when 'store_fee' then 0.30::numeric      -- Apple/Google take 30%
    when 'coin_creator_share' then 0.50::numeric
    when 'subscription_creator_share' then 0.50::numeric
    else null::numeric
  end
$$;

-- ============================================================================
-- 5. Weighted-average price per purchased coin for a given user.
--    Returns minor units per coin (numeric for precision). NULL if no priced
--    purchases exist yet.
-- ============================================================================
create or replace function public.weighted_avg_price_per_coin(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
    when sum(coalesce(coins_credited, 0)) > 0
      then sum(price_cents)::numeric / sum(coins_credited)::numeric
    else null
  end
  from public.purchase_transactions
  where user_id = p_user_id
    and status = 'verified'
    and price_cents is not null
    and coins_credited is not null
$$;

-- ============================================================================
-- 6. Replace the existing coin_transactions trigger to ALSO maintain
--    purchased_balance (credit on reason='purchase', deduct pro-rata on spend).
-- ============================================================================
create or replace function public.apply_coin_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchased_before integer;
  v_balance_before integer;
  v_purchased_delta integer;
begin
  -- Load wallet state BEFORE this row is applied (the row was inserted
  -- after-trigger-equivalent; we recompute from stored balance).
  select coalesce(balance, 0), coalesce(purchased_balance, 0)
    into v_balance_before, v_purchased_before
    from public.coin_wallets
    where user_id = new.user_id;

  -- Default: this row changes purchased_balance only if it's a purchase credit.
  -- Promo/reward/signup credits do NOT bump purchased_balance.
  if new.delta > 0 then
    v_purchased_delta := case
      when new.reason in ('purchase','refund') then new.delta
      else 0
    end;
  else
    -- Spend: deduct from purchased pro-rata to the existing wallet composition.
    -- If balance_before is 0 (first-ever row is a spend; shouldn't happen but
    -- defensive) we attribute nothing to the purchased bucket.
    if coalesce(v_balance_before, 0) = 0 then
      v_purchased_delta := 0;
    else
      -- round((spend × purchased/total)); use trunc so we never over-attribute.
      v_purchased_delta := -1 * least(
        coalesce(v_purchased_before, 0),
        (-new.delta * coalesce(v_purchased_before, 0)) / v_balance_before
      );
    end if;
  end if;

  insert into public.coin_wallets (
    user_id, balance, purchased_balance, lifetime_earned, lifetime_spent
  )
  values (
    new.user_id,
    greatest(0, new.delta),
    greatest(0, v_purchased_delta),
    greatest(0, new.delta),
    greatest(0, -new.delta)
  )
  on conflict (user_id) do update
    set balance = coin_wallets.balance + new.delta,
        purchased_balance = greatest(0, coin_wallets.purchased_balance + v_purchased_delta),
        lifetime_earned = coin_wallets.lifetime_earned + greatest(0, new.delta),
        lifetime_spent = coin_wallets.lifetime_spent + greatest(0, -new.delta),
        updated_at = now();

  -- Expose the purchased consumption downstream (attribution trigger reads it).
  new.metadata := coalesce(new.metadata, '{}'::jsonb) ||
    jsonb_build_object('purchased_coins_consumed', case when new.delta < 0 then -v_purchased_delta else 0 end);

  return new;
end;
$$;

-- Switch the existing trigger to BEFORE INSERT so metadata mutation sticks.
drop trigger if exists coin_tx_apply on public.coin_transactions;
create trigger coin_tx_apply before insert on public.coin_transactions
  for each row execute function public.apply_coin_transaction();

-- ============================================================================
-- 7. Attribution trigger: for every episode_unlock spend, write a
--    creator_earnings row IF the drama is published AND has a creator.
--    Runs AFTER insert so coin_tx.id exists for the FK.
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
begin
  -- Only spends on episode unlocks attribute.
  if new.reason <> 'episode_unlock' or new.delta >= 0 then
    return new;
  end if;

  -- How many of the spent coins came from the purchased bucket? Set by the
  -- apply_coin_transaction BEFORE trigger.
  v_purchased_consumed := coalesce((new.metadata->>'purchased_coins_consumed')::integer, 0);
  if v_purchased_consumed <= 0 then
    return new;  -- All promo coins — no creator earnings.
  end if;

  -- reference_id is the Payload episode id (text per the column type).
  begin
    v_episode_id := new.reference_id::bigint;
  exception when others then
    return new;  -- Malformed reference — skip silently.
  end;

  -- Resolve drama + creator + published status from Payload. Payload's
  -- postgres adapter generates <relationName>_id columns for hasMany:false
  -- relations, so episodes.drama_id and dramas.creator_id exist.
  select e.drama_id, d.creator_id, d.status
    into v_drama_id, v_creator_id, v_drama_status
    from payload.episodes e
    join payload.dramas d on d.id = e.drama_id
    where e.id = v_episode_id;

  if v_drama_status is distinct from 'published' then
    return new;  -- Only published dramas earn.
  end if;
  if v_creator_id is null then
    return new;  -- Unassigned drama (e.g. staff upload) — platform retains 100%.
  end if;

  -- Price per coin + currency from the user's lifetime weighted average.
  v_avg_price := public.weighted_avg_price_per_coin(new.user_id);
  if v_avg_price is null then
    -- No priced purchase on record yet. Emit a zero-value pending row so the
    -- event is still audit-visible; a reconciliation job can re-price later.
    v_gross := 0;
    v_net := 0;
    v_share := 0;
    v_currency := 'GBP';
  else
    -- Pick the most-recently-used currency across the user's verified purchases.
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
    jsonb_build_object('avg_price_per_coin_minor', v_avg_price)
  )
  on conflict (coin_tx_id) do nothing;

  return new;
end;
$$;

drop trigger if exists coin_tx_credit_earnings on public.coin_transactions;
create trigger coin_tx_credit_earnings after insert on public.coin_transactions
  for each row execute function public.attribute_creator_earnings_on_spend();

-- ============================================================================
-- 8. RLS: creators can read their own earnings; nobody writes from the client.
--    `creator_id` is a Payload applicant id — mapping to auth.users happens
--    in the CMS layer (the creator dashboard queries with the service role
--    after resolving the applicant from the logged-in session).
-- ============================================================================
alter table public.creator_earnings enable row level security;

-- No public policies: all reads/writes go through the service role (edge
-- functions + Next.js server components with SUPABASE_SERVICE_ROLE_KEY).
-- When we build the creator-facing dashboard (M3), we'll add a policy that
-- joins creator_id → applicant → auth.uid via a view.
