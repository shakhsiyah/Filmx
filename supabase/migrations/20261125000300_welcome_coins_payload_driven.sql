-- Make the welcome-coins value Payload-driven. Admins change it in the
-- Monetization Settings global; the next signup picks up the new value
-- with no deploy. 0 disables the bonus.
--
-- Why this works: Payload's Postgres data lives in the same database as
-- the app (schema=payload), so the public.handle_new_auth_user trigger
-- can read the global's row directly. No cross-service call needed.

-- Ensure the column exists even when Payload's dev-push hasn't run yet.
-- 100 matches the previous hardcoded bonus so behavior is unchanged until
-- an admin edits the value in the CMS.
alter table payload.monetization_settings
  add column if not exists welcome_coins int not null default 100;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_welcome_coins int;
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

  -- Read the current welcome-coins value from Payload. Fallback to 100 if
  -- the row is missing or the SELECT errors so a misconfigured CMS never
  -- stops signups from completing.
  begin
    select coalesce(welcome_coins, 100) into v_welcome_coins
      from payload.monetization_settings
      limit 1;
  exception when others then
    v_welcome_coins := 100;
  end;
  if v_welcome_coins is null then
    v_welcome_coins := 100;
  end if;

  -- 0 → explicitly disabled; skip the insert entirely.
  if v_welcome_coins > 0 then
    begin
      insert into public.coin_transactions (user_id, delta, reason, reference_id)
      values (new.id, v_welcome_coins, 'promo', 'signup_bonus');
    exception when others then
      raise notice 'signup coins insert failed for %: %', new.id, sqlerrm;
    end;
  end if;

  return new;
end;
$$;

-- Grant the trigger function read access to the Payload table. public
-- already owns both schemas in Supabase, but be explicit so this works
-- when installed against a new project or after a role shuffle.
grant usage on schema payload to postgres;
grant select on payload.monetization_settings to postgres;
