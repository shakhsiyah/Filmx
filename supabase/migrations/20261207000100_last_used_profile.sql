-- Remember which account_profile each user picked last. Without this we
-- only know the choice locally (AsyncStorage), so a cache wipe or reinstall
-- forces the user back to the picker. Storing it on the public.profiles row
-- survives both.
--
-- Nullable because a brand-new account hasn't picked anything yet.
alter table public.profiles
  add column if not exists last_used_profile_id uuid
    references public.account_profiles(id) on delete set null;

-- Thin RPC the mobile client calls after setActiveProfile. SECURITY DEFINER
-- so the client doesn't need UPDATE grants on public.profiles. Validates
-- the profile belongs to the caller before writing — defence in depth.
create or replace function public.set_last_used_profile(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'auth required';
  end if;

  if p_profile_id is not null then
    if not exists (
      select 1 from public.account_profiles
      where id = p_profile_id and user_id = v_user
    ) then
      raise exception 'profile_not_owned';
    end if;
  end if;

  update public.profiles
    set last_used_profile_id = p_profile_id,
        updated_at = now()
    where id = v_user;
end;
$$;

revoke all on function public.set_last_used_profile(uuid) from public;
grant execute on function public.set_last_used_profile(uuid) to authenticated;
