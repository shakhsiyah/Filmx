import React, { useEffect } from 'react';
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

export default function RootLayout() {
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, []);

  // Subscribe to auth state. When a session appears (restored from SecureStore
  // on cold start, or after sign-in), hydrate the Zustand store from services.
  // In mock mode this still fires once with the mock session so the store
  // gets its initial state.
  useEffect(() => {
    const hydrate = useAppStore.getState().hydrateFromServices;
    const setAuthed = useAppStore.setState;

    // Prime from existing SecureStore session on launch.
    getSession().then((s) => {
      if (!s) return;
      setAuthed({ authed: true });
      if (!shouldUseMock()) {
        hydrate(s.userId);
        configurePurchases(s.userId);
        registerForPushNotifications();
      }
    });

    const unsub = onAuthStateChange((session) => {
      if (session) {
        setAuthed({ authed: true });
        if (!shouldUseMock()) {
          hydrate(session.userId);
          configurePurchases(session.userId);
          registerForPushNotifications();
        }
      } else if (!shouldUseMock()) {
        setAuthed({ authed: false });
        logOutPurchases();
        unregisterPushNotifications();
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
          <Stack.Screen name="coin-store" options={{ presentation: 'modal' }} />
          <Stack.Screen name="vip" options={{ presentation: 'modal' }} />
          <Stack.Screen name="purchase-history" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="search" options={{ animation: 'fade' }} />
          <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
        </Stack>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
