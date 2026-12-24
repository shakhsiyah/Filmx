import React, { useEffect, useState } from 'react';
import { Linking, Platform, Text, View, ScrollView } from 'react-native';
import { isTVDevice } from '@/utils/isTV';
import { Stack, router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import { ThemeProvider, useTheme } from '@/theme/ThemeContext';
import { onAuthStateChange, getSession } from '@/services/auth';
import { configurePurchases, logOutPurchases, onVipChange } from '@/services/purchases';
import { registerForPushNotifications, onNotificationTapped, unregisterPushNotifications } from '@/services/pushNotifications';
import { logNotificationTemplatesOnStartup } from '@/services/notificationDebug';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMock } from '@/lib/env';
import Video from 'react-native-video';
import { useWarmupStore } from '@/services/playerWarmup';
import { useOTAUpdate } from '@/hooks/useOTAUpdate';
import { UpdateBanner } from '@/components/ui/UpdateBanner';

// --- Debug: surface uncaught errors + unhandled promise rejections -----------
// Remove once the crash is diagnosed.
if (__DEV__) {
  const prev = ErrorUtils.getGlobalHandler?.();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    // eslint-disable-next-line no-console
    console.error(
      `[GLOBAL ${isFatal ? 'FATAL' : 'ERROR'}] ${error?.name}: ${error?.message}\n${error?.stack ?? '(no stack)'}`,
    );
    prev?.(error, isFatal);
  });
  const rejectionTracking = require('promise/setimmediate/rejection-tracking');
  rejectionTracking.enable({
    allRejections: true,
    onUnhandled: (id: number, error: any) => {
      // eslint-disable-next-line no-console
      console.error(
        `[UNHANDLED PROMISE] ${error?.name}: ${error?.message ?? error}\n${error?.stack ?? '(no stack)'}`,
      );
    },
    onHandled: () => {},
  });
}

// expo-router picks up this named export and renders it in place of the route
// when any descendant throws during render. The crash text will show in-app.
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  if (__DEV__) {
    // eslint-disable-next-line no-console
    console.error(`[ROUTE ERROR] ${error?.name}: ${error?.message}\n${error?.stack ?? ''}`);
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000', padding: 24, paddingTop: 64 }}>
      <Text style={{ color: '#f55', fontSize: 20, fontWeight: '700', marginBottom: 12 }}>
        App crashed
      </Text>
      <Text style={{ color: '#fff', fontSize: 14, marginBottom: 12 }}>
        {error?.name}: {error?.message}
      </Text>
      <ScrollView style={{ flex: 1 }}>
        <Text selectable style={{ color: '#aaa', fontFamily: 'Courier', fontSize: 11 }}>
          {error?.stack ?? '(no stack)'}
        </Text>
      </ScrollView>
      <Text
        onPress={retry}
        style={{ color: '#4af', fontSize: 16, marginTop: 16, textAlign: 'center' }}
      >
        Tap to retry
      </Text>
    </View>
  );
}

export default function RootLayout() {
  useEffect(() => {
    // Diagnostic: dump EXPO_PUBLIC_* vars as the running binary sees them.
    // Helps catch build-time env-inlining failures (e.g. TestFlight showing
    // "mock mode on" when the eas.json env block should have set it false).
    // Visible in Console.app on a Mac with the device connected.
    console.log('[env-boot]', JSON.stringify({
      mock: String(process.env.EXPO_PUBLIC_USE_MOCK_DATA),
      payloadUrl: String(process.env.EXPO_PUBLIC_PAYLOAD_URL),
      supabaseUrl: String(process.env.EXPO_PUBLIC_SUPABASE_URL),
      supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ? 'set' : 'MISSING',
    }));
    // (SystemUI background is now set reactively in ThemedRoot so it tracks
    // the active theme.)
    // Dev-only: dump the full notification template table to Metro on reload
    // so you can see what's armed, when it fires, last fire time, etc.
    logNotificationTemplatesOnStartup();
  }, []);

  // Subscribe to auth state. When a session appears (restored from SecureStore
  // on cold start, or after sign-in), hydrate the Zustand store from services.
  // In mock mode this still fires once with the mock session so the store
  // gets its initial state.
  useEffect(() => {
    const hydrate = useAppStore.getState().hydrateFromServices;
    // Also pull the profiles list at boot. Without this, a warm launch
    // that routes straight to /(tabs)/home (because activeProfileId was
    // persisted) leaves the `profiles` array empty — the Profile tab
    // can't find the active profile and falls through to the account's
    // Google avatar ("S").
    const hydrateProfiles = useAppStore.getState().hydrateProfiles;
    const setAuthed = useAppStore.setState;

    // Prime from existing SecureStore session on launch.
    getSession()
      .then((s) => {
        console.log('[auth] getSession resolved:', s ? 'session found' : 'no session');
        if (!s) return;
        setAuthed((st) => ({ authed: true, user: { ...st.user, email: s.email ?? st.user.email } }));
        if (!shouldUseMock()) {
          try {
            hydrate(s.userId);
            hydrateProfiles(s.userId).catch((e) => console.error('[auth] hydrateProfiles failed', e));
          } catch (e) { console.error('[auth] hydrate failed', e); }
          configurePurchases(s.userId).catch((e) => console.error('[auth] configurePurchases failed', e));
          registerForPushNotifications().catch((e) => console.error('[auth] registerForPushNotifications failed', e));
        }
      })
      .catch((e) => console.error('[auth] getSession failed', e));

    const unsub = onAuthStateChange((session) => {
      try {
        console.log('[auth] state change:', session ? 'signed in' : 'signed out');
        if (session) {
          setAuthed((st) => ({ authed: true, user: { ...st.user, email: session.email ?? st.user.email } }));
          if (!shouldUseMock()) {
            hydrate(session.userId);
            hydrateProfiles(session.userId).catch((e) => console.error('[auth] hydrateProfiles (onChange) failed', e));
            configurePurchases(session.userId).catch((e) => console.error('[auth] configurePurchases (onChange) failed', e));
            registerForPushNotifications().catch((e) => console.error('[auth] registerForPushNotifications (onChange) failed', e));
          }
        } else if (!shouldUseMock()) {
          setAuthed({ authed: false });
          logOutPurchases().catch((e) => console.error('[auth] logOutPurchases failed', e));
          unregisterPushNotifications().catch((e) => console.error('[auth] unregisterPushNotifications failed', e));
        }
      } catch (e) {
        console.error('[auth] onAuthStateChange handler threw', e);
      }
    });
    // VIP purchases / restores / renewals reported by RevenueCat. Only turns VIP
    // on: VIP can also be granted server-side (profiles.is_vip), so a "not VIP"
    // from RevenueCat must not override that. Expiry arrives via the webhook
    // (EXPIRATION → is_vip=false) and the next hydrate.
    const unsubVip = onVipChange((v) => {
      if (v.active) useAppStore.getState().setVipFromStore(true, v.expiresAt);
    });
    return () => { unsub(); unsubVip(); };
  }, []);

  // Handle notification taps — deep-link based on payload.
  // Must stay in sync with the `action` enum in
  // Filmx-cms/src/collections/NotificationTemplates.ts → deepLink.action.
  //
  // Cold-start timing matters: splash.tsx runs a 1300ms setTimeout that
  // `router.replace`s to /(tabs)/home, which blows away any push.push we
  // make earlier. So we park the tap payload in state and only navigate
  // once the user is authenticated + has an active profile — the same
  // signals splash waits for before handing off. That guarantees our
  // navigation lands AFTER splash's replace.
  const [pendingTap, setPendingTap] = useState<Record<string, unknown> | null>(null);
  const authed = useAppStore((s) => s.authed);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  // Current route — needed because splash.tsx does an unconditional
  // router.replace('/(tabs)/home') on a 1300ms timer that wipes any push we
  // make while we're still on /splash. Waiting until pathname has moved
  // past /splash guarantees our router.push lands on top of home instead
  // of getting replaced out from under us.
  const pathname = usePathname();

  // On TV builds, the tablet landscape UI is the right experience — every
  // `app/(tabs)/<x>.tsx` already renders `<TabletX />` when `useIsTablet()`
  // returns true, and a 1080p TV has `shortestSide >= 600`, so it does.
  // Nothing to redirect: the mobile Stack is what we want. The one
  // TV-specific nuance is auth — typing on a remote is painful, so send
  // unauth users to the TV activation-code screen at /(tv)/login instead
  // of the mobile /(auth)/login.
  useEffect(() => {
    if (!isTVDevice()) return;
    if (!pathname) return;
    if (authed) return;
    if (pathname.includes('/login')) return;
    router.replace('/(tv)/login');
  }, [pathname, authed]);

  // TV auto-selects the first profile after login. Mobile users pick from
  // the profile-picker screen; on TV that's extra friction, and without an
  // activeProfileId `hydrateFromServices` can't call `hydrateProfileData`,
  // which leaves Continue Watching + favourites empty until the user
  // manually opens the picker. Fire-and-forget — selecting a profile
  // triggers hydrateProfileData which pulls cross-device watch history.
  const profiles = useAppStore((s) => s.profiles);
  const setActiveProfile = useAppStore((s) => s.setActiveProfile);
  useEffect(() => {
    if (!isTVDevice()) return;
    if (!authed) {
      if (__DEV__) console.log('[tv-auto-profile] skip: not authed');
      return;
    }
    if (activeProfileId) {
      if (__DEV__) console.log('[tv-auto-profile] already set:', activeProfileId);
      return;
    }
    if (profiles.length === 0) {
      if (__DEV__) console.log('[tv-auto-profile] waiting for profiles to hydrate');
      return;
    }
    if (__DEV__) console.log('[tv-auto-profile] picking', profiles[0].id, 'of', profiles.length);
    setActiveProfile(profiles[0].id);
  }, [authed, activeProfileId, profiles, setActiveProfile]);

  useEffect(() => {
    const unsub = onNotificationTapped((data) => setPendingTap(data));
    return unsub;
  }, []);

  // Widget deep-link handler — cold start only.
  //
  // On a cold start, expo-router sees the initial filmx://drama/{id}?autoplay=1
  // URL and tries to navigate to the drama detail screen. But splash.tsx calls
  // router.replace('/(tabs)/home') after its animation, wiping that navigation
  // before the autoplay useEffect in drama detail ever fires.
  //
  // Fix: intercept the initial URL here with Linking.getInitialURL(), extract
  // the dramaId/episodeId, and store it as a pendingTap using the same guard
  // the notification handler uses (waits for authed + activeProfileId + past
  // splash). The existing 'episode' case then pushes directly to /player after
  // the splash hand-off, same as the continue_watching notification type.
  //
  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      if (!url) return;
      const m = url.match(/^filmx:\/\/drama\/([^?#]+)\?(.*)$/);
      if (!m) return;
      const qs = m[2];
      const get = (key: string) => {
        const hit = qs.match(new RegExp(`(?:^|&)${key}=([^&]*)`));
        return hit ? decodeURIComponent(hit[1]) : undefined;
      };
      if (get('autoplay') !== '1') return;
      const dramaId = decodeURIComponent(m[1]);
      const episodeId = get('episodeId');
      const episodeNumber = get('episodeNumber');
      setPendingTap({
        kind: 'episode',
        dramaId,
        ...(episodeId && { episodeId }),
        ...(episodeNumber && { episodeNumber }),
      });
    });
  }, []); // run once on mount — cold start only


  useEffect(() => {
    if (!pendingTap) return;
    // Wait for the same gates splash waits for AND the actual handoff.
    if (!authed || !activeProfileId) return;
    if (!pathname || pathname.startsWith('/splash') || pathname === '/') return;

    const data = pendingTap;
    setPendingTap(null);
    const kind = String(data.kind ?? '');
    const target = data.target ? String(data.target) : undefined;

    switch (kind) {
      case 'drama':
        if (target) router.push({ pathname: '/drama/[id]', params: { id: target } });
        break;
      case 'episode': {
        // The CMS dispatcher includes `dramaId` and `episodeId` as top-level
        // data fields on every episode.published event (see Filmx-cms
        // Episodes.ts → dispatchOnEpisodePublish). Prefer those over parsing
        // `target`, which some older templates ship as just `{{episodeId}}`
        // and break the dramaId/episodeId split.
        let dramaId = data.dramaId ? String(data.dramaId) : undefined;
        let episodeId = data.episodeId ? String(data.episodeId) : undefined;
        if ((!dramaId || !episodeId) && target) {
          const parts = target.split('/').filter(Boolean);
          if (parts.length >= 2) {
            dramaId = dramaId ?? parts[0];
            episodeId = episodeId ?? parts[1];
          } else if (parts.length === 1) {
            // Bare target — could be either. Prefer treating it as episodeId
            // since the player can resolve the drama from the episode.
            episodeId = episodeId ?? parts[0];
          }
        }
        if (!dramaId && !episodeId) break;
        // On warm start expo-router has already navigated to drama detail from
        // the deep-link URL — pushing it again creates a duplicate. Only push
        // drama detail when we're NOT already on a drama route (cold start:
        // splash replaced to home, so pathname is home at this point).
        // Only navigate when expo-router left us on a tab screen (home,
        // discover, etc.) — meaning splash replaced before drama could mount
        // its own autoplay. If pathname is already /drama/… or /player, expo-
        // router handled it and drama detail's autoplay already fired; pushing
        // again creates duplicates.
        if (dramaId && pathname.startsWith('/(tabs)/')) {
          router.push({ pathname: '/drama/[id]', params: { id: dramaId } });
          setTimeout(() => {
            router.push({
              pathname: '/player',
              params:
                dramaId && episodeId
                  ? { dramaId, episodeId }
                  : dramaId
                    ? { dramaId }
                    : { episodeId: episodeId! },
            });
          }, 80);
        }
        break;
      }
      case 'continue_watching':
        if (target && pathname.startsWith('/(tabs)/')) {
          router.push({ pathname: '/drama/[id]', params: { id: target } });
          setTimeout(() => {
            router.push({ pathname: '/player', params: { dramaId: target } });
          }, 80);
        }
        break;
      case 'home':
        router.push('/');
        break;
      case 'rewards':
        router.push('/(tabs)/rewards');
        break;
      case 'coins':
        router.push('/coin-store');
        break;
      case 'vip':
        router.push('/vip');
        break;
      case 'profile':
        router.push('/(tabs)/profile');
        break;
      case 'url':
        if (target) router.push(target as any);
        break;
      case 'none':
      default:
        // No navigation — notification was informational only.
        break;
    }
  }, [pendingTap, authed, activeProfileId, pathname]);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedRoot />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

// Split out so the Stack's screenOptions can consume the live palette via
// useTheme(). Without this nested component the screenOptions evaluate at
// the parent render — before ThemeProvider wraps anything — and the status
// bar / backgrounds won't react to theme changes.
function ThemedRoot() {
  const { colors: themed, resolvedMode } = useTheme();
  const otaUpdate = useOTAUpdate();

  // Keep SystemUI (the native background behind React Native) in sync with
  // the theme so swipe-away areas / modal backdrops stay the right colour.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(themed.bg).catch(() => {});
  }, [themed.bg]);

  // Global decoder warm-up. See services/playerWarmup.ts — prepareForPlayback
  // publishes a signed URL to this slot before router.push('/player'). The
  // hidden <Video> below mounts an AVPlayer/ExoPlayer for that URL, which
  // boots the decoder + fills the HLS disk cache. When the player screen
  // mounts moments later with the same URL, its own Video serves from the
  // cache instead of re-fetching → shaves ~300-500ms off tap-to-first-frame.
  // Rendered at root so every nav path (home / hero / discover / mylist /
  // notifications / drama-detail) gets the same benefit.
  const warmupUrl = useWarmupStore((s) => s.url);

  return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: themed.bg }}>
        <StatusBar style={resolvedMode === 'light' ? 'dark' : 'light'} />
        <UpdateBanner update={otaUpdate} />
        {warmupUrl ? (
          <Video
            source={{
              uri: warmupUrl,
              type: /\/hls-playlist(\?|$)|\.m3u8(\?|$)/.test(warmupUrl) ? 'm3u8' : undefined,
            }}
            paused
            muted
            repeat={false}
            playInBackground={false}
            playWhenInactive={false}
            ignoreSilentSwitch="ignore"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
            pointerEvents="none"
          />
        ) : null}
        {/* One shared Stack for mobile + tablet + TV. On TV the auth-redirect
            effect above pushes to /(tv)/login when unauthed; everything else
            flows through /(tabs) which already renders Tablet<X /> components
            in landscape (TV is landscape with shortestSide >= 600). */}
        {true ? (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: themed.bg },
              animation: 'fade',
            }}
          >
            <Stack.Screen name="(tv)" />
            <Stack.Screen name="splash" />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="drama/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="player" options={{ animation: 'fade', presentation: 'fullScreenModal' }} />
            <Stack.Screen
              name="coin-store"
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="vip"
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen name="purchase-history" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="search" options={{ animation: 'fade' }} />
            <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="profile-picker" options={{ animation: 'fade', headerShown: false }} />
            <Stack.Screen name="profile-edit" options={{ animation: 'slide_from_right' }} />
          </Stack>
        ) : null}
      </GestureHandlerRootView>
  );
}
