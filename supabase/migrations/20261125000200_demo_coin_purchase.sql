-- Demo-mode coin purchase. Writes a coin_transactions row for the calling
-- user, which the existing apply_coin_transaction trigger converts into a
-- coin_wallets balance bump. This is what makes "Buy coins" in the coin
-- store survive an app reload while real App Store / Play Store IAP is
-- still gated behind validate-iap + IAP_VERIFICATION_ENABLED.
--
-- SECURITY DEFINER so the function bypasses the SELECT-self-only RLS on
-- coin_transactions. The function only credits the auth.uid() caller — a
-- user can't credit someone else.
--
-- This RPC is a stopgap for pre-launch testing. Delete it (or revoke the
-- grant) before production once real IAP goes live.

create or replace function public.credit_demo_coin_purchase(
  p_package_sku text,
  p_coins       int,
  p_bonus       int default 0
) returns bigint
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_user_id uuid := auth.uid();
  v_total   int  := greatest(0, coalesce(p_coins, 0)) + greatest(0, coalesce(p_bonus, 0));
  v_new_balance bigint;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;
  if v_total <= 0 then
    raise exception 'invalid_amount';
  end if;

  insert into public.coin_transactions (user_id, delta, reason, reference_id)
  values (v_user_id, v_total, 'purchase', p_package_sku);

  select balance into v_new_balance from public.coin_wallets where user_id = v_user_id;
  return coalesce(v_new_balance, v_total);
end;
$func$;

grant execute on function public.credit_demo_coin_purchase(text, int, int)
  to authenticated;
