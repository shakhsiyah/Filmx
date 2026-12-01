import React, { useEffect, useMemo } from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { useAppStore } from '@/store/useAppStore';
import { useBranding } from '@/services/branding';
import * as content from '@/services/content';
import { shouldUseMockContent } from '@/lib/env';

export default function SplashScreen() {
  const { colors } = useTheme();
  const authed = useAppStore((s) => s.authed);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const branding = useBranding();
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    logoWrap: {
      width: 108,
      height: 108,
      borderRadius: 54,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 20,
      shadowColor: colors.brand,
      shadowOpacity: 0.5,
      shadowRadius: 40,
      shadowOffset: { width: 0, height: 0 },
    },
    logoLetter: { color: colors.text, fontSize: 56, fontWeight: '900' },
    logoAccent: {
      position: 'absolute',
      bottom: -2,
      right: -2,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.gold,
      borderWidth: 3,
      borderColor: '#0A0A0C',
    },
    brand: { letterSpacing: 8, marginBottom: 8 },
    tag: { marginTop: 4 },
    overrideLogo: { width: 180, height: 180, marginBottom: 20 },
  }), [colors]);
  console.log('[splash] render', { authed, onboardingComplete });

  // Prefetch the drama catalogue in the background while the splash is visible.
  // By the time the 1300 ms window expires the cache is usually warm, so the
  // home screen renders instantly with no spinner on every launch including the
  // very first one.
  useEffect(() => {
    if (!shouldUseMockContent()) {
      content.listDramas({ limit: 100 })
        .then(async (dramas) => {
          await AsyncStorage.setItem('@filmx/home_dramas_v1', JSON.stringify(dramas));
          // Warm the player cache for the featured drama (first in list) so the
          // first tap on the hero banner opens instantly with no spinner.
          if (dramas.length > 0) {
            const featured = dramas[0];
            const episodes = await content.listEpisodes(featured.id);
            await AsyncStorage.setItem(
              `@filmx/player_${featured.id}_v1`,
              JSON.stringify({ drama: featured, episodes }),
            );
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    console.log('[splash] effect scheduled');
    const t = setTimeout(() => {
      // Routing order: onboarding → login → profile picker → home. The picker
      // short-circuits when the last-used profile is still valid so a warm
      // launch skips straight to home.
      const dest = !onboardingComplete
        ? '/(auth)/onboarding'
        : !authed
          ? '/(auth)/login'
          : !activeProfileId
            ? '/profile-picker'
            : '/(tabs)/home';
      console.log('[splash] navigating to', dest);
      router.replace(dest as any);
      console.log('[splash] navigate returned (no sync throw)');
    }, 1300);
    return () => clearTimeout(t);
  }, [authed, onboardingComplete, activeProfileId]);

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['#1a0404', '#0A0A0C', '#000']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      {/* CMS-driven overlay logo wins over the built-in F badge when set.
          Fall back to the hand-crafted one so cold-start without network still
          looks like the brand. */}
      {branding.splashLogoOverrideUrl ? (
        <Image
          source={{ uri: branding.splashLogoOverrideUrl }}
          style={styles.overrideLogo}
          resizeMode="contain"
        />
      ) : (
        <View style={styles.logoWrap}>
          <Text variant="display" style={styles.logoLetter}>
            F
          </Text>
          <View style={styles.logoAccent} />
        </View>
      )}
      <View>
        <Text variant="h1" style={styles.brand}>
          {branding.appDisplayName}
        </Text>
      </View>
      <View>
        <Text variant="caption" muted align="center" style={styles.tag}>
          {branding.tagline ?? 'Premium short dramas · All in one place'}
        </Text>
      </View>
    </View>
  );
}

