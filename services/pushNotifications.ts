import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMockUser } from '@/lib/env';
import { getSession } from './auth';

// expo-notifications requires a native dev build (ExpoPushTokenManager is absent
// in Expo Go). try/catch around require() does NOT work in Metro — the module
// registry marks the module as failed and re-emits synchronously, bypassing the
// catch block. Instead we probe the native module with requireOptionalNativeModule
// (which returns null instead of throwing) before ever calling require().
function getNotifications() {
  if (!requireOptionalNativeModule('ExpoPushTokenManager')) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications') as typeof import('expo-notifications');
}

export const registerForPushNotifications = async (): Promise<string | null> => {
  if (shouldUseMockUser()) return null;

  const Notifications = getNotifications();
  if (!Notifications) return null;

  // Configure foreground notification display (once per session).
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    status = req.status;
  }
  if (status !== 'granted') return null;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#F5B63A',
    });
    // One-shot cleanup: the previous build of this channel was created with
    // `sound: 'default'`, which Android cached permanently in its channel
    // registry. The expo-notifications native side logs a "Custom sound
    // 'default' not found" warning at every startup for devices where that
    // old definition is still present. Deleting the channel lets the
    // setNotificationChannelAsync call below recreate it with the corrected
    // (omitted) sound. Idempotent — delete of a missing channel is a no-op.
    await Notifications.deleteNotificationChannelAsync('time-sensitive');
    // Dedicated channel for urgent pushes. The Edge Function sets
    // channelId: 'time-sensitive' on messages where the notification-template's
    // interruptionLevel is 'time-sensitive' or 'critical'. Without this channel
    // registered, Android silently drops the channelId and falls back to default
    // — which respects Do Not Disturb and defeats the whole point.
    await Notifications.setNotificationChannelAsync('time-sensitive', {
      name: 'Time Sensitive',
      description: 'Urgent alerts — new episodes, VIP expiry, security events.',
      importance: Notifications.AndroidImportance.HIGH,
      bypassDnd: true,
      // `sound` omitted intentionally. 'default' makes expo-notifications look
      // for a custom WAV file literally named 'default.wav' in the plugin's
      // sounds array, which produces the "Custom sound 'default' not found"
      // warning. Omitting it uses the OS's own default notification tone.
      enableVibrate: true,
      lightColor: '#F5B63A',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  // getExpoPushTokenAsync requires a real device + EAS project id.
  // On a simulator or Expo Go it throws — we catch and return null gracefully.
  let token: string;
  try {
    const projectId = getEasProjectId();
    const res = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    token = res.data;
  } catch (e) {
    if (__DEV__) console.warn('getExpoPushTokenAsync failed (simulator / Expo Go?)', e);
    return null;
  }

  try {
    const session = await getSession();
    if (session) {
      // Derive a stable device id without expo-device (not available in Expo Go).
      const deviceId = `${Platform.OS}:${Platform.Version ?? 'unknown'}`;
      // Conflict on expo_push_token: the token uniquely identifies the
      // physical device, so re-registering (different user on the same phone,
      // or the same user after a token refresh) must UPDATE the existing row,
      // not insert a new one. Without this, every login on the same device
      // created another row and every push notification got fanned out N
      // times to the same phone. Requires the unique index on
      // user_devices.expo_push_token (see Supabase migrations).
      await supabase().from('user_devices').upsert(
        {
          user_id: session.userId,
          device_id: deviceId,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          expo_push_token: token,
          model: null,
          os_version: String(Platform.Version ?? ''),
          app_version: getAppVersion(),
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'expo_push_token' },
      );
    }
  } catch (e) {
    if (__DEV__) console.warn('user_devices upsert failed', e);
  }

  return token;
};

// Guards against the cold-start response firing both via getLastNotificationResponseAsync
// AND addNotificationResponseReceivedListener on the same relaunch. Different SDK /
// platform combos have delivered one, the other, or both — dedupe by the notification
// request's identifier so the callback never routes twice for the same tap.
const seenResponses = new Set<string>();

export const onNotificationTapped = (
  callback: (data: { kind?: string; target?: string } & Record<string, unknown>) => void,
): (() => void) => {
  const Notifications = getNotifications();
  if (!Notifications) return () => {};

  const deliver = (resp: any) => {
    const reqId = resp?.notification?.request?.identifier;
    if (reqId && seenResponses.has(reqId)) return;
    if (reqId) seenResponses.add(reqId);
    const data = (resp?.notification?.request?.content?.data ?? {}) as any;
    // Short defer so Expo Router's initial navigation has finished rendering
    // the first screen before we push on top of it — without this, on cold
    // start the push gets fired while the Stack is still mounting and the
    // destination screen flashes then gets popped by the splash→tabs nav.
    setTimeout(() => callback(data), 300);
  };

  // --- Cold-start path: the notification that launched the app. The live
  // listener below does NOT fire for this case (it only sees taps that
  // happen while the app process is already running).
  Notifications.getLastNotificationResponseAsync()
    .then((resp) => { if (resp) deliver(resp); })
    .catch(() => {});

  // --- Warm path: foreground / background taps while the app is alive.
  const sub = Notifications.addNotificationResponseReceivedListener((resp) => deliver(resp));
  return () => sub.remove();
};

export const unregisterPushNotifications = async (): Promise<void> => {
  if (shouldUseMockUser()) return;
  const client = getSupabase();
  if (!client) return;
  try {
    // Null out the token for THIS physical device only — not every row the
    // user owns. The row is keyed by expo_push_token (not user_id), so a
    // user with the same account signed in on another device must stay
    // reachable after they log out here.
    const Notifications = getNotifications();
    if (!Notifications) return;
    let currentToken: string | null = null;
    try {
      const projectId = getEasProjectId();
      const res = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined,
      );
      currentToken = res?.data ?? null;
    } catch {
      currentToken = null;
    }
    if (!currentToken) return;
    await client
      .from('user_devices')
      .update({ expo_push_token: null })
      .eq('expo_push_token', currentToken);
  } catch {
    // ignore
  }
};

// ---------------------------------------------------------------------------
// Helpers that read Expo config without importing expo-constants/expo-device
// as top-level static imports (those packages require native modules absent
// in Expo Go and cannot be safely require()'d in a try/catch either).
// ---------------------------------------------------------------------------

function getEasProjectId(): string | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const C = require('expo-constants') as typeof import('expo-constants');
    const cfg = (C.default ?? C) as any;
    return cfg?.expoConfig?.extra?.eas?.projectId ?? cfg?.easConfig?.projectId ?? undefined;
  } catch {
    return undefined;
  }
}

function getAppVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const C = require('expo-constants') as typeof import('expo-constants');
    const cfg = (C.default ?? C) as any;
    return cfg?.expoConfig?.version ?? null;
  } catch {
    return null;
  }
}
