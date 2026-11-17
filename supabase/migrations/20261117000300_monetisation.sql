-- Monetisation: coin wallets, coin ledger, subscriptions, purchases.
--
-- The coin wallet balance is DERIVED from the coin_transactions ledger —
-- we never update coin_wallets.balance directly from client code. A trigger
-- on coin_transactions keeps coin_wallets.balance in sync.

-- === coin_wallets =======================================================
create table if not exists public.coin_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  lifetime_spent integer not null default 0 check (lifetime_spent >= 0),
  updated_at timestamptz not null default now()
);

-- === coin_transactions (append-only ledger) =============================
create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in (
    'purchase','reward_task','daily_checkin','referral_bonus',
    'episode_unlock','admin_adjustment','refund','gift','promo'
  )),
  reference_id text,            -- SKU, episode id, reward task id, promo id, etc.
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists coin_tx_user_created_idx on public.coin_transactions (user_id, created_at desc);
create index if not exists coin_tx_reason_idx on public.coin_transactions (reason);

-- Keep coin_wallets.balance in sync whenever a ledger entry is inserted.
create or replace function public.apply_coin_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.coin_wallets (user_id, balance, lifetime_earned, lifetime_spent)
  values (
    new.user_id,
    greatest(0, new.delta),
    greatest(0, new.delta),
    greatest(0, -new.delta)
  )
  on conflict (user_id) do update
    set balance = coin_wallets.balance + new.delta,
        lifetime_earned = coin_wallets.lifetime_earned + greatest(0, new.delta),
        lifetime_spent = coin_wallets.lifetime_spent + greatest(0, -new.delta),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists coin_tx_apply on public.coin_transactions;
create trigger coin_tx_apply after insert on public.coin_transactions
  for each row execute function public.apply_coin_transaction();

-- === subscription_products ==============================================
-- A thin reference table so Supabase can validate purchase receipts.
-- The authoritative product catalog lives in Payload (CoinPackages/Campaigns),
-- but subscription SKUs are duplicated here for FK integrity.
create table if not exists public.subscription_products (
  sku text primary key,
  name text not null,
  period text not null check (period in ('monthly','yearly','weekly','lifetime')),
  price_cents integer not null,
  currency text not null,
  created_at timestamptz not null default now(),
  active boolean not null default true
);

-- === subscriptions ======================================================
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_sku text not null references public.subscription_products(sku),
  status text not null check (status in ('active','grace','paused','cancelled','expired','refunded')),
  started_at timestamptz not null default now(),
  renews_at timestamptz,
  expires_at timestamptz,
  platform text not null check (platform in ('ios','android','web','promo')),
  platform_transaction_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_idx on public.subscriptions (user_id);
create index if not exists subscriptions_active_idx on public.subscriptions (user_id, status) where status in ('active','grace');

drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- === purchase_transactions ==============================================
-- Raw receipts from App Store / Play Store / Stripe. Reconciliation source
-- for coin_transactions and subscriptions.
create table if not exists public.purchase_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_sku text not null,
  platform text not null check (platform in ('ios','android','web')),
  platform_transaction_id text not null,
  price_cents integer,
  currency text,
  status text not null check (status in ('pending','verified','failed','refunded')),
  receipt jsonb,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  unique (platform, platform_transaction_id)
);

create index if not exists purchase_tx_user_idx on public.purchase_transactions (user_id, created_at desc);
