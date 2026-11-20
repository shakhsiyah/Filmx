-- Daily check-in rewards. One row per user; keeps the current streak + last
-- claim date. Rewards cycle every 7 days matching the on-screen pattern users
-- already see:
--   day 1 → 10 coins
--   day 2 → 10
--   day 3 → 15
--   day 4 → 20
--   day 5 → 20
--   day 6 → 30
--   day 7 → 80  (big payoff for returning all week)
-- After day 7 the counter wraps back to day 1. Users who miss a day lose the
-- streak and restart at day 1 — same retention pattern ReelShort / DramaBox use.

create table if not exists public.daily_check_ins (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  last_claim_date date not null,
  streak          integer not null default 1,
  updated_at      timestamptz not null default now()
);

alter table public.daily_check_ins enable row level security;

drop policy if exists daily_check_ins_select_self on public.daily_check_ins;
create policy daily_check_ins_select_self on public.daily_check_ins for select
  using (auth.uid() = user_id);
-- No insert/update/delete policy — only the RPCs write.

-- Reward amount for a given day in the 7-day cycle.
create or replace function public.daily_check_in_reward(p_day integer)
returns integer
language sql immutable
as $$
  select case
    when p_day = 1 then 10
    when p_day = 2 then 10
    when p_day = 3 then 15
    when p_day = 4 then 20
    when p_day = 5 then 20
    when p_day = 6 then 30
    when p_day = 7 then 80
    else 10
  end;
$$;

-- Read-only status query — used by the Rewards tab to render the 7-day grid
-- without claiming anything. Returns the day-of-cycle that WOULD be claimed if
-- the user tapped claim right now, plus whether they've already claimed today.
create or replace function public.daily_check_in_status()
returns table (
  streak           integer,
  day_of_cycle     integer,
  coins_today      integer,
  claimed_today    boolean
)
language plpgsql security definer
set search_path = public
as $func$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  existing record;
  effective_streak integer;
  this_day integer;
begin
  if uid is null then
    return query select 0, 1, public.daily_check_in_reward(1), false;
    return;
  end if;

  select * into existing from public.daily_check_ins where user_id = uid;

  if existing is null then
    return query select 0, 1, public.daily_check_in_reward(1), false;
    return;
  end if;

  if existing.last_claim_date = today then
    this_day := ((existing.streak - 1) % 7) + 1;
    return query select existing.streak, this_day, public.daily_check_in_reward(this_day), true;
    return;
  end if;

  -- Not yet claimed today — what would the streak be?
  if existing.last_claim_date = today - 1 then
    effective_streak := existing.streak + 1;
  else
    effective_streak := 1;  -- missed a day, reset
  end if;
  this_day := ((effective_streak - 1) % 7) + 1;
  return query select existing.streak, this_day, public.daily_check_in_reward(this_day), false;
end;
$func$;

grant execute on function public.daily_check_in_status() to authenticated;

-- Claim today's check-in. Idempotent — second call on the same day returns
-- already_claimed=true with coins=0. Streak bumps if yesterday was claimed,
-- resets to 1 otherwise.
create or replace function public.claim_daily_check_in()
returns table (
  coins            integer,
  streak           integer,
  already_claimed  boolean,
  day_of_cycle     integer
)
language plpgsql security definer
set search_path = public
as $func$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  existing record;
  new_streak integer := 1;
  this_day integer;
  reward integer;
begin
  if uid is null then
    return query select 0, 0, false, 0;
    return;
  end if;

  select * into existing from public.daily_check_ins where user_id = uid;

  if existing is not null and existing.last_claim_date = today then
    this_day := ((existing.streak - 1) % 7) + 1;
    return query select 0, existing.streak, true, this_day;
    return;
  end if;

  if existing is not null and existing.last_claim_date = today - 1 then
    new_streak := existing.streak + 1;
  end if;

  this_day := ((new_streak - 1) % 7) + 1;
  reward := public.daily_check_in_reward(this_day);

  insert into public.daily_check_ins (user_id, last_claim_date, streak, updated_at)
  values (uid, today, new_streak, now())
  on conflict (user_id) do update
    set last_claim_date = excluded.last_claim_date,
        streak = excluded.streak,
        updated_at = excluded.updated_at;

  insert into public.coin_transactions (user_id, delta, reason, reference_id)
  values (uid, reward, 'reward_task', 'daily_check_in');

  return query select reward, new_streak, false, this_day;
end;
$func$;

grant execute on function public.claim_daily_check_in() to authenticated;
