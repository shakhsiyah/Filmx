import React, { useEffect } from 'react';
import { Text, View, ScrollView } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import { colors } from '@/theme/colors';
import { onAuthStateChange, getSession } from '@/services/auth';
import { configurePurchases, logOutPurchases } from '@/services/purchases';
import { registerForPushNotifications, onNotificationTapped, unregisterPushNotifications } from '@/services/pushNotifications';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMock } from '@/lib/env';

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
    SystemUI.setBackgroundColorAsync(colors.bg).catch((e) =>
      console.error('[SystemUI] setBackgroundColorAsync failed', e),
    );
  }, []);

  // Subscribe to auth state. When a session appears (restored from SecureStore
  // on cold start, or after sign-in), hydrate the Zustand store from services.
  // In mock mode this still fires once with the mock session so the store
  // gets its initial state.
  useEffect(() => {
    const hydrate = useAppStore.getState().hydrateFromServices;
    const setAuthed = useAppStore.setState;

    // Prime from existing SecureStore session on launch.
    getSession()
      .then((s) => {
        console.log('[auth] getSession resolved:', s ? 'session found' : 'no session');
        if (!s) return;
        setAuthed({ authed: true });
        if (!shouldUseMock()) {
          try {
            hydrate(s.userId);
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
          setAuthed({ authed: true });
          if (!shouldUseMock()) {
            hydrate(session.userId);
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
    return unsub;
  }, []);

  // Handle notification taps — deep-link based on payload.
  useEffect(() => {
    const unsub = onNotificationTapped((data) => {
      const kind = String(data.kind ?? '');
      const target = data.target ? String(data.target) : undefined;
      if (kind === 'drama' && target) router.push({ pathname: '/drama/[id]', params: { id: target } });
      else if (kind === 'episode' && target) router.push({ pathname: '/player', params: { dramaId: target } });
      else if (kind === 'vip') router.push('/vip');
      else if (kind === 'coins') router.push('/coin-store');
      else if (kind === 'url' && target) router.push(target as any);
    });
    return unsub;
  }, []);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: 'fade',
          }}
        >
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
        </Stack>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
