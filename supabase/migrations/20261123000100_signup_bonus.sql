-- Give every existing user a 100-coin welcome bonus and update the signup
-- trigger so new registrations also receive 100 coins on sign-up.
--
-- Background: 20261118000400 backfilled zero-balance coin_wallets for all
-- existing users, but never created any coin_transactions rows, so every
-- user ends up with balance = 0.  Calling unlock_episode_server then
-- returns "insufficient_coins" for a newly-registered user even though the
-- app UI may show stale mock/local coins.
--
-- Strategy: insert a coin_transactions row (not a direct wallet update) so
-- the apply_coin_transaction trigger keeps lifetime_earned accurate and the
-- audit ledger stays correct.

-- 1. Backfill 100 coins for every auth user who has never received any coins.
-- Select from auth.users (not coin_wallets) so users whose wallet was not yet
-- created are also covered — the apply_coin_transaction trigger upserts the
-- wallet automatically when the transaction row is inserted.
insert into public.coin_transactions (user_id, delta, reason, reference_id)
select u.id, 100, 'promo', 'signup_bonus'
from auth.users u
where not exists (
  select 1 from public.coin_transactions t where t.user_id = u.id
);

-- 2. Update the signup trigger to include a 100-coin welcome bonus for new
-- accounts.  Inserting via coin_transactions (rather than directly into
-- coin_wallets) keeps the wallet trigger path canonical and avoids the need
-- to also sync lifetime_earned manually.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    insert into public.profiles (id, display_name)
    values (
      new.id,
      coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1))
    )
    on conflict (id) do nothing;
  exception when others then
    raise notice 'profiles insert failed for %: %', new.id, sqlerrm;
  end;

  begin
    insert into public.user_preferences (user_id)
    values (new.id)
    on conflict (user_id) do nothing;
  exception when others then
    raise notice 'user_preferences insert failed for %: %', new.id, sqlerrm;
  end;

  -- Insert a promo coin transaction.  The coin_tx_apply trigger on
  -- coin_transactions auto-creates the coin_wallets row and sets
  -- balance = 100 (the welcome bonus).
  begin
    insert into public.coin_transactions (user_id, delta, reason, reference_id)
    values (new.id, 100, 'promo', 'signup_bonus');
  exception when others then
    raise notice 'signup coins insert failed for %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;
