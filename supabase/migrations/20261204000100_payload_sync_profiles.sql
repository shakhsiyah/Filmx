-- Extend the Payload app-users sync to carry the Netflix-style sub-profiles.
-- Admins viewing an app-user in Payload now see a nested array of the
-- viewing profiles the user has created (name, avatar, is_kids), without
-- needing a separate CMS collection.
--
-- Payload side (manual, do in the Filmx-cms repo):
--   Add an array field named `profiles` on the app-users collection with:
--     id          (text)   — supabase account_profiles.id
--     name        (text)
--     avatarKey   (text)
--     avatarUrl   (text, optional)
--     isKids      (checkbox)
--     sortOrder   (number)
--     createdAt   (date, optional)
--     updatedAt   (date, optional)
--   The upsert endpoint already accepts arbitrary body keys, so no code
--   change is strictly required there — Payload will store them.

-- -------------------------------------------------------------------------
-- Rebuild the payload body to include the profiles array.
-- -------------------------------------------------------------------------
create or replace function public.payload_app_user_payload(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'supabaseUserId', u.id::text,
    'email', u.email,
    'displayName', coalesce(p.display_name, split_part(u.email, '@', 1)),
    'avatarUrl', p.avatar_url,
    'countryCode', p.country_code,
    'signedUpAt', to_char(u.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'lastActiveAt', case when u.last_sign_in_at is not null
      then to_char(u.last_sign_in_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    end,
    'profiles', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', ap.id::text,
            'name', ap.name,
            'avatarKey', ap.avatar_key,
            'avatarUrl', ap.avatar_url,
            'isKids', ap.is_kids,
            'sortOrder', ap.sort_order,
            'createdAt', to_char(ap.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(ap.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          )
          order by ap.sort_order, ap.created_at
        )
        from public.account_profiles ap
        where ap.user_id = u.id
      ),
      '[]'::jsonb
    )
  )
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;
$$;


-- -------------------------------------------------------------------------
-- Keep the Payload mirror in sync with profile mutations. Any create /
-- rename / avatar change / delete on account_profiles triggers a re-post
-- of the owning user's full body (including the refreshed profiles array).
-- Fire-and-forget: errors in payload_post_app_user are swallowed.
-- -------------------------------------------------------------------------
create or replace function public.notify_payload_profile_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  if tg_op = 'DELETE' then
    v_user_id := old.user_id;
  else
    v_user_id := new.user_id;
  end if;
  perform public.payload_post_app_user(v_user_id);
  return coalesce(new, old);
end $$;

drop trigger if exists account_profiles_payload_sync on public.account_profiles;
create trigger account_profiles_payload_sync
  after insert or update or delete on public.account_profiles
  for each row execute function public.notify_payload_profile_changed();
