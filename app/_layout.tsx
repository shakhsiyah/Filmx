import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import { colors } from '@/theme/colors';
import { onAuthStateChange, getSession } from '@/services/auth';
import { configurePurchases, logOutPurchases } from '@/services/purchases';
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
      }
    });

    const unsub = onAuthStateChange((session) => {
      if (session) {
        setAuthed({ authed: true });
        if (!shouldUseMock()) {
          hydrate(session.userId);
          configurePurchases(session.userId);
        }
      } else if (!shouldUseMock()) {
        // Real sign-out — flip local auth flag and clear RC user mapping.
        setAuthed({ authed: false });
        logOutPurchases();
      }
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
