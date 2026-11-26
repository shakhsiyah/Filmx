-- Make the daily check-in coin curve admin-tunable.
--
-- Previously daily_check_in_reward(day) was a pure SQL CASE with hardcoded
-- values (10/10/15/20/20/30/80). Admins asking for tweaks required a code
-- change. Now the 7 values live on payload.monetization_settings (editable
-- in the Payload Monetization global) and this function reads them live,
-- falling back to the old curve if the global is empty or missing.
--
-- Pattern mirrors welcome_coins (migration 20261125000300): same DB,
-- same schema, no cross-service HTTP hop.

-- Ensure the columns exist even if Payload's dev-push hasn't run yet.
-- Defaults match the previous hardcoded curve so behaviour is unchanged
-- until an admin edits them.
alter table payload.monetization_settings
  add column if not exists daily_check_in_reward1 numeric not null default 10,
  add column if not exists daily_check_in_reward2 numeric not null default 10,
  add column if not exists daily_check_in_reward3 numeric not null default 15,
  add column if not exists daily_check_in_reward4 numeric not null default 20,
  add column if not exists daily_check_in_reward5 numeric not null default 20,
  add column if not exists daily_check_in_reward6 numeric not null default 30,
  add column if not exists daily_check_in_reward7 numeric not null default 80;

create or replace function public.daily_check_in_reward(p_day integer)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coins integer;
begin
  -- Guard against out-of-range inputs — the caller clamps to 1..7, but
  -- defend in depth since this function is callable via RPC.
  if p_day < 1 or p_day > 7 then
    return 10;
  end if;

  begin
    select case p_day
      when 1 then coalesce(daily_check_in_reward1, 10)::integer
      when 2 then coalesce(daily_check_in_reward2, 10)::integer
      when 3 then coalesce(daily_check_in_reward3, 15)::integer
      when 4 then coalesce(daily_check_in_reward4, 20)::integer
      when 5 then coalesce(daily_check_in_reward5, 20)::integer
      when 6 then coalesce(daily_check_in_reward6, 30)::integer
      when 7 then coalesce(daily_check_in_reward7, 80)::integer
    end into v_coins
    from payload.monetization_settings
    limit 1;
  exception when others then
    -- Payload schema missing / inaccessible — fall through to defaults.
    v_coins := null;
  end;

  if v_coins is null then
    v_coins := case p_day
      when 1 then 10 when 2 then 10 when 3 then 15 when 4 then 20
      when 5 then 20 when 6 then 30 when 7 then 80
      else 10 end;
  end if;

  return v_coins;
end;
$$;

grant select on payload.monetization_settings to postgres;
