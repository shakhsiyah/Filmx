-- Allow an authenticated user to INSERT their own profile row.
--
-- The signup trigger (handle_new_user) normally creates the row, but if it
-- fires before the user's JWT is fully established, or if the user pre-dates
-- the trigger, the row can be missing. The edit-profile screen uses upsert
-- (onConflict: 'id') which requires INSERT permission to create the row when
-- it doesn't yet exist.
--
-- The existing UPDATE policy already covers the update path; this policy
-- covers the insert path only, with the same id = auth.uid() guard.

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert
  with check (auth.uid() = id);
