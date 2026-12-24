// TV-specific routes. Only two screens live here now:
//
//   login  — centred activation-code card, shown when a TV viewer isn't
//            signed in. See app/(tv)/login.tsx.
//   player — full-screen video with D-pad scrubbing. See app/(tv)/player.tsx.
//
// Every OTHER screen (home, discover, rewards, my list, profile, settings,
// drama detail) uses the regular app/(tabs)/* routes, which already render
// the TabletHome / TabletDiscover / TabletMyList / TabletSettings components
// in landscape — exactly the 10-foot experience we want on TV.

import React, { useEffect } from 'react';
import { Stack, router, usePathname } from 'expo-router';
import { useTheme } from '@/theme/ThemeContext';
import { useAppStore } from '@/store/useAppStore';

export default function TVLayout() {
  const { colors } = useTheme();
  const authed = useAppStore((s) => s.authed);
  const pathname = usePathname();

  // Once the activation code is accepted, pop straight into the tablet
  // landscape home — no bespoke TV home screen needed.
  useEffect(() => {
    if (!authed) return;
    if (!pathname?.includes('/login')) return;
    router.replace('/(tabs)/home');
  }, [authed, pathname]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="player" options={{ animation: 'fade' }} />
    </Stack>
  );
}
