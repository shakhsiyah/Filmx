-- The original handle_new_auth_user trigger throws "Database error saving new
-- user" during signup if any INSERT it does fails (e.g. a referral_code
-- collision, a NOT NULL constraint added later, a missing extension).
--
-- That failure aborts the entire auth.users insert, which blocks the user from
-- signing up at all — bad UX for what should be a non-critical side-effect.
--
-- Rewrite with:
--   * EXCEPTION block: swallow errors so signup always succeeds
--   * NULL referral_code to start (app generates one later)
--   * RAISE NOTICE instead of throwing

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

  return new;
end;
$$;
