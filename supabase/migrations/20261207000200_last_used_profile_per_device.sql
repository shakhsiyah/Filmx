-- Fix: last_used_profile_id was stored on public.profiles (account-wide),
-- which breaks the family-shared-account case:
--   Mom's iPhone picks Mom → server stores "last = Mom"
--   Kid's iPad picks Kid → server stores "last = Kid" (overwrites Mom)
--   Mom reopens iPhone → lands on Kid ❌
--
-- Netflix stores this per-device. We do the same with a dedicated table
-- keyed on (user_id, device_id). Coupling it to public.user_devices was
-- tempting but that table has many required columns (platform, push token,
-- etc.) that this feature doesn't need — a separate table is cleaner.

create table if not exists public.device_last_profile (
  user_id     uuid not null references auth.users(id) on delete cascade,
  device_id   text not null,
  profile_id  uuid not null references public.account_profiles(id) on delete cascade,
  updated_at  timestamptz not null default now(),
  primary key (user_id, device_id)
);

create index if not exists device_last_profile_user_idx
  on public.device_last_profile (user_id);

alter table public.device_last_profile enable row level security;

drop policy if exists device_last_profile_crud_self on public.device_last_profile;
create policy device_last_profile_crud_self on public.device_last_profile for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- Replace the account-wide RPC with a device-scoped one. Same name so
-- the client service keeps the same shape, but the signature grows.
drop function if exists public.set_last_used_profile(uuid);

create or replace function public.set_last_used_profile(
  p_device_id text,
  p_profile_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'auth required'; end if;
  if p_device_id is null or length(trim(p_device_id)) = 0 then
    raise exception 'device_id required';
  end if;

  -- Validate the profile belongs to the caller — defence in depth even
  -- though RLS already restricts to auth.uid().
  if not exists (
    select 1 from public.account_profiles
    where id = p_profile_id and user_id = v_user
  ) then
    raise exception 'profile_not_owned';
  end if;

  insert into public.device_last_profile (user_id, device_id, profile_id)
    values (v_user, p_device_id, p_profile_id)
  on conflict (user_id, device_id) do update
    set profile_id = excluded.profile_id,
        updated_at = now();
end;
$$;

revoke all on function public.set_last_used_profile(text, uuid) from public;
grant execute on function public.set_last_used_profile(text, uuid) to authenticated;


-- Drop the account-wide column from public.profiles. It's unused by any
-- live code path after this migration (the mobile client still points at
-- the old column until the next JS reload, but reads/writes to it fail
-- silently — getLastUsedProfileId returns null, setLastUsedProfileId
-- throws "function does not exist" and the catch swallows it).
alter table public.profiles
  drop column if exists last_used_profile_id;
