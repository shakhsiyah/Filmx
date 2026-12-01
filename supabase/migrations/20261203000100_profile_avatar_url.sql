-- Optional remote avatar on account_profiles. When set, the UI renders the
-- image (e.g. Google OAuth picture) and ignores avatar_key. When null, the
-- preset emoji avatar identified by avatar_key is shown.
alter table public.account_profiles
  add column if not exists avatar_url text;
