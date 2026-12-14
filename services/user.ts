import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import { MOCK_USER } from '@/data/mock/user';
import { User } from '@/data/types';
import { getWallet } from './monetisation';

// --- Profile --------------------------------------------------------------

export type ProfileRow = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  country_code: string | null;
  preferred_language: string | null;
  is_vip: boolean;
  vip_expires_at: string | null;
  referral_code: string | null;
  created_at: string;
};

export const getProfile = async (userId: string): Promise<ProfileRow | null> => {
  if (shouldUseMock()) {
    return {
      id: userId,
      display_name: MOCK_USER.name,
      avatar_url: MOCK_USER.avatarUrl,
      country_code: null,
      preferred_language: null,
      is_vip: MOCK_USER.vipStatus === 'active',
      vip_expires_at: MOCK_USER.vipExpiry ?? null,
      referral_code: null,
      created_at: MOCK_USER.memberSince,
    };
  }
  const { data, error } = await supabase()
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as ProfileRow | null;
};

export const updateProfile = async (
  userId: string,
  patch: Partial<Pick<ProfileRow, 'display_name' | 'avatar_url' | 'country_code' | 'preferred_language'>>,
): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('profiles')
    .upsert({ id: userId, ...patch }, { onConflict: 'id' });
  if (error) throw error;
};

/**
 * Write the device's current IANA timezone to profiles.timezone. Used by
 * the server-side notification scheduler to deliver "9:30pm bedtime" and
 * similar at each user's local time instead of UTC. Call once at boot
 * after hydrate — if the user travels, their next cold start updates it.
 */
export const syncTimezone = async (userId: string): Promise<void> => {
  if (shouldUseMock()) return;
  let tz = 'UTC';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    // Hermes without full Intl falls back to UTC — matches column default.
  }
  try {
    await supabase().from('profiles').update({ timezone: tz }).eq('id', userId);
  } catch {
    // Fire-and-forget; next launch will try again.
  }
};

// Viewing stats driven by the public.app_user_metrics view (same source
// Payload admin reads). Returns zeros when not authed or on any failure so
// the Profile tab never shows a blank number.
export type ViewingStats = {
  dramasCompleted: number;
  episodesWatched: number;
  watchMinutes: number;
};

export const getViewingStats = async (userId: string): Promise<ViewingStats> => {
  if (shouldUseMock()) {
    return { dramasCompleted: 42, episodesWatched: 318, watchMinutes: 0 };
  }
  // RPC wrapper over public.app_user_metrics. The underlying view is
  // locked down (service_role only — see 20261205000200 migration) because
  // it joins auth.users. The RPC is SECURITY DEFINER and returns only
  // auth.uid()'s three stat columns, so it's safe to expose.
  const { data, error } = await supabase().rpc('get_my_viewing_stats');
  if (error || !data || !Array.isArray(data) || data.length === 0) {
    return { dramasCompleted: 0, episodesWatched: 0, watchMinutes: 0 };
  }
  const row = data[0] as any;
  return {
    dramasCompleted: Number(row?.dramas_completed ?? 0),
    episodesWatched: Number(row?.episodes_watched ?? 0),
    watchMinutes: Number(row?.watch_minutes ?? 0),
  };
};

/**
 * Uploads a local image to the public `avatars` bucket under
 * `{userId}/avatar-{timestamp}.{ext}` and returns its public URL. Storage
 * RLS prevents writing outside the user's own folder, so a service role is
 * not needed — the regular user-scoped Supabase client is enough.
 *
 * The file is read via fetch(blob) because React Native's FormData and
 * supabase-js play together in a way that silently uploads 0-byte files on
 * iOS — the ArrayBuffer path is reliable.
 */
export const uploadAvatar = async (
  userId: string,
  localUri: string,
  mimeType = 'image/jpeg',
): Promise<string> => {
  if (shouldUseMock()) return localUri;
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
  const path = `${userId}/avatar-${Date.now()}.${ext}`;

  const res = await fetch(localUri);
  const arrayBuffer = await res.arrayBuffer();

  const { error: upErr } = await supabase().storage
    .from('avatars')
    .upload(path, arrayBuffer, {
      contentType: mimeType,
      upsert: false,
    });
  if (upErr) throw upErr;

  const { data } = supabase().storage.from('avatars').getPublicUrl(path);
  return data.publicUrl;
};

// --- Combined User-for-UI helper ------------------------------------------

/**
 * Builds the shape the mobile UI already expects (data/types.User) by combining
 * profiles + coin_wallets in one call.
 */
export const getCurrentUser = async (userId: string): Promise<User> => {
  if (shouldUseMock()) return MOCK_USER;
  const [profile, wallet] = await Promise.all([getProfile(userId), getWallet(userId)]);
  return {
    id: userId,
    name: profile?.display_name ?? 'Member',
    email: '',
    avatarUrl: profile?.avatar_url ?? '',
    memberSince: profile?.created_at ?? new Date().toISOString(),
    coins: wallet?.balance ?? 0,
    vipStatus: profile?.is_vip ? 'active' : 'none',
    vipExpiry: profile?.vip_expires_at ?? undefined,
    streakDays: 0,
    totalDramasWatched: 0,
    totalEpisodesWatched: 0,
  };
};

// --- Preferences ----------------------------------------------------------

export type UserPreferences = {
  autoplay_next: boolean;
  default_quality: 'auto' | '480p' | '720p' | '1080p';
  default_subtitle_language: string | null;
  content_languages: string[];
  mature_content_enabled: boolean;
  theme_mode: 'dark' | 'light' | 'system';
};

export const getPreferences = async (profileId: string): Promise<UserPreferences | null> => {
  if (shouldUseMock()) {
    return {
      autoplay_next: true,
      default_quality: 'auto',
      default_subtitle_language: 'English',
      content_languages: ['English'],
      mature_content_enabled: false,
      theme_mode: 'system',
    };
  }
  const { data, error } = await supabase()
    .from('user_preferences')
    .select('*')
    .eq('profile_id', profileId)
    .maybeSingle();
  if (error) throw error;
  return data as UserPreferences | null;
};

export const updatePreferences = async (profileId: string, patch: Partial<UserPreferences>): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase().from('user_preferences').update(patch).eq('profile_id', profileId);
  if (error) throw error;
};

// --- Devices --------------------------------------------------------------

export const registerDevice = async (device: {
  deviceId: string;
  platform: 'ios' | 'android' | 'web';
  expoPushToken?: string;
  model?: string;
  osVersion?: string;
  appVersion?: string;
}): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('user_devices')
    .upsert(
      {
        device_id: device.deviceId,
        platform: device.platform,
        expo_push_token: device.expoPushToken,
        model: device.model,
        os_version: device.osVersion,
        app_version: device.appVersion,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,device_id' },
    );
  if (error) throw error;
};
