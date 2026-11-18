-- handle_new_auth_user was updated in 20261118000200 to swallow errors, but
-- it never creates a coin_wallets row. Without a wallet the unlock_episode_server
-- RPC returns "wallet_not_found" for every new user.
--
-- This migration:
--   1. Rewrites the trigger to also create a coin_wallets row on signup.
--   2. Backfills a wallet (balance 0) for every auth user who doesn't have one.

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

  begin
    insert into public.coin_wallets (user_id, balance, lifetime_earned, lifetime_spent)
    values (new.id, 0, 0, 0)
    on conflict (user_id) do nothing;
  exception when others then
    raise notice 'coin_wallets insert failed for %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

-- Backfill: give a zero-balance wallet to every existing user who doesn't have one.
insert into public.coin_wallets (user_id, balance, lifetime_earned, lifetime_spent)
select id, 0, 0, 0
from auth.users
where id not in (select user_id from public.coin_wallets)
on conflict (user_id) do nothing;
