-- Store the user's theme preference so the choice follows them across
-- devices and reinstalls. Three modes:
--   'dark'    — force dark
--   'light'   — force light
--   'system'  — follow the OS (useColorScheme in RN)
--
-- Default 'system' matches iOS/Android convention for new installs.

alter table public.user_preferences
  add column if not exists theme_mode text not null default 'system'
    check (theme_mode in ('dark', 'light', 'system'));
