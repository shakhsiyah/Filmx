-- Real App Store / Google Play coin purchases.
--
-- The revenuecat-webhook Edge Function calls credit_iap_coin_purchase() for
-- every NON_RENEWING_PURCHASE of a coin pack. It writes one coin_transactions
-- row (reason 'purchase'), which the apply_coin_transaction trigger turns into
-- a wallet balance + purchased_balance bump, exactly like other purchases.
--
-- RevenueCat retries webhooks and can deliver an event more than once, so the
-- store transaction id is stored as reference_id = 'iap:<transaction id>' and a
-- partial unique index makes the credit idempotent: a repeat delivery inserts
-- nothing and the function returns false.

create unique index if not exists coin_tx_iap_reference_uidx
  on public.coin_transactions (reference_id)
  where reason = 'purchase' and reference_id like 'iap:%';

create or replace function public.credit_iap_coin_purchase(
  p_user_id        uuid,
  p_transaction_id text,
  p_product_id     text,
  p_coins          int,
  p_store          text default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_inserted int;
begin
  if p_user_id is null or coalesce(p_transaction_id, '') = '' then
    raise exception 'invalid_arguments';
  end if;
  if coalesce(p_coins, 0) <= 0 then
    raise exception 'invalid_amount';
  end if;

  insert into public.coin_transactions (user_id, delta, reason, reference_id, metadata)
  values (
    p_user_id,
    p_coins,
    'purchase',
    'iap:' || p_transaction_id,
    jsonb_build_object('product_id', p_product_id, 'store', p_store, 'source', 'revenuecat')
  )
  on conflict (reference_id) where reason = 'purchase' and reference_id like 'iap:%'
  do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$func$;

-- Server-only: called by the webhook with the service role key. Clients must
-- never be able to credit themselves.
revoke all on function public.credit_iap_coin_purchase(uuid, text, text, int, text) from public;
revoke all on function public.credit_iap_coin_purchase(uuid, text, text, int, text) from anon, authenticated;
grant execute on function public.credit_iap_coin_purchase(uuid, text, text, int, text) to service_role;

-- The demo credit RPC let any signed-in user add coins to themselves without
-- paying. The app no longer calls it now that real purchases are wired, so
-- take it away from clients.
-- Functions are executable by PUBLIC by default, so revoke that too.
revoke execute on function public.credit_demo_coin_purchase(text, int, int) from public, anon, authenticated;
