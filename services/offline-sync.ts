/**
 * Server-side mirror of the local downloads index.
 *
 * Isolates every Supabase-specific call for the downloads-mirror feature
 * into this one file. Swapping to a different backend later means
 * replacing this module, not editing download flow code throughout the
 * app. The mobile-side offline.ts calls these functions fire-and-forget;
 * if the network's down or the RPC errors, the local sandbox download
 * still succeeds and everything keeps working.
 *
 * Playback does NOT read from this mirror — the local index on disk is
 * still authoritative for "can I play this offline". The mirror is for
 * admin visibility and (future) cross-device "your downloads" UI.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';

const DEVICE_ID_KEY = '@filmx/device_id_v1';
let cachedDeviceId: string | null = null;

/**
 * Stable per-install device identifier. Not a hardware ID — just a UUID
 * we generate once and keep in AsyncStorage. Wiped on uninstall or on
 * app-data clear, which is the right granularity for "this device's
 * downloads".
 */
export const getDeviceId = async (): Promise<string> => {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing) {
      cachedDeviceId = existing;
      return existing;
    }
  } catch {}
  const fresh = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  try { await AsyncStorage.setItem(DEVICE_ID_KEY, fresh); } catch {}
  cachedDeviceId = fresh;
  return fresh;
};

export type RecordArgs = {
  episodeId: string;
  dramaId: string;
  dramaTitle: string;
  episodeNumber: number;
  sizeBytes: number;
  licenseReason: string;
};

/** Upsert a download row for this user/device/episode. Silent on failure. */
export const recordDownload = async (args: RecordArgs): Promise<void> => {
  if (shouldUseMock()) return;
  try {
    const deviceId = await getDeviceId();
    await supabase().rpc('offline_record_download', {
      p_episode_id: args.episodeId,
      p_drama_id: args.dramaId,
      p_drama_title: args.dramaTitle,
      p_episode_number: args.episodeNumber,
      p_size_bytes: args.sizeBytes,
      p_device_id: deviceId,
      p_license_reason: args.licenseReason,
    });
  } catch {}
};

/** Delete the row for this user/device/episode. Silent on failure. */
export const forgetDownload = async (episodeId: string): Promise<void> => {
  if (shouldUseMock()) return;
  try {
    const deviceId = await getDeviceId();
    await supabase().rpc('offline_forget_download', {
      p_episode_id: episodeId,
      p_device_id: deviceId,
    });
  } catch {}
};

/** Wipe every row for this device (called on logout/clearAll). */
export const forgetDevice = async (): Promise<void> => {
  if (shouldUseMock()) return;
  try {
    const deviceId = await getDeviceId();
    await supabase().rpc('offline_forget_device', { p_device_id: deviceId });
  } catch {}
};
