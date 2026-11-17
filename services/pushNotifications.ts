import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMockUser } from '@/lib/env';
import { getSession } from './auth';

// Behaviour when a notification arrives while the app is in the foreground.
// Users will see a banner + hear sound; tweak per section when needed.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/**
 * Request permission + fetch the Expo push token + register it in
 * public.user_devices so the backend can target this device.
 *
 * Returns the token string, or null if permission was denied / device can't
 * receive push (simulator, missing EAS project id).
 *
 * Idempotent per (user_id, device_id) via upsert on the Supabase side.
 */
export const registerForPushNotifications = async (): Promise<string | null> => {
  if (shouldUseMockUser()) return null;
  if (!Device.isDevice) {
    // Simulators can't receive real push notifications.
    return null;
  }

  // Ask for permission if we don't already have it.
  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    status = req.status;
  }
  if (status !== 'granted') return null;

  // Android needs a named channel before we can target it.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#E50914',
    });
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId ??
    undefined;

  let tokenResponse;
  try {
    tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
  } catch (e) {
    if (__DEV__) console.warn('getExpoPushTokenAsync failed', e);
    return null;
  }
  const token = tokenResponse.data;

  // Persist to Supabase so the send-notification function can target this device.
  try {
    const session = await getSession();
    if (session) {
      const deviceId =
        (Device.osInternalBuildId ?? Device.modelId ?? Device.modelName ?? 'unknown') + ':' + Platform.OS;
      await supabase().from('user_devices').upsert(
        {
          user_id: session.userId,
          device_id: deviceId,
          platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
          expo_push_token: token,
          model: Device.modelName ?? null,
          os_version: Device.osVersion ?? null,
          app_version: Constants.expoConfig?.version ?? null,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,device_id' },
      );
    }
  } catch (e) {
    if (__DEV__) console.warn('user_devices upsert failed', e);
  }

  return token;
};

/**
 * Deep-link handler for notifications tapped while the app is backgrounded.
 * Expects notification data payloads shaped like:
 *   { kind: 'drama' | 'episode' | 'url' | 'vip' | 'coins', target?: string }
 *
 * Call from the root layout with the router instance.
 */
export const onNotificationTapped = (
  callback: (data: { kind?: string; target?: string } & Record<string, unknown>) => void,
): (() => void) => {
  const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
    const data = (resp.notification.request.content.data ?? {}) as any;
    callback(data);
  });
  return () => sub.remove();
};

/** Unregister this device (called on sign-out). */
export const unregisterPushNotifications = async (): Promise<void> => {
  if (shouldUseMockUser()) return;
  const client = getSupabase();
  if (!client) return;
  try {
    const session = await getSession();
    if (!session) return;
    await client
      .from('user_devices')
      .update({ expo_push_token: null })
      .eq('user_id', session.userId);
  } catch {
    // ignore
  }
};
