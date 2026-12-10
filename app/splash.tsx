import React, { useEffect, useState } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import * as content from '@/services/content';
import { shouldUseMockContent } from '@/lib/env';
import { resolveLaunchDestination, type LaunchDestination } from '@/lib/launch';
import {
  AnimatedSplashLogo,
  SplashBackdrop,
  SPLASH_LOGO_DURATION,
  SPLASH_LOGO_DURATION_REDUCED,
} from '@/components/splash/AnimatedSplashLogo';

const FADE_OUT_MS = 280;
// Total splash time ≈ 4500ms. Animation plays at its native pace, then we
// hold the final logo frame so the full experience lasts 4.5s before the
// fade-out and navigation to login/home.
//   SPLASH_LOGO_DURATION (2100) + SPLASH_HOLD_MS (2120) + FADE_OUT_MS (280) = 4500
const SPLASH_HOLD_MS = 2120;

/**
 * The one screen before Login or Home.
 *
 * While the logo animates (about 2 s) the app checks the sign-in and warms
 * the Home catalogue. When both the animation and the check are done it fades
 * out and replaces itself with Login (signed out) or Home (signed in). If the
 * check takes longer than the animation, the finished logo simply holds.
 */
export default function SplashScreen() {
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [destination, setDestination] = useState<LaunchDestination | null>(null);
  const [animationDone, setAnimationDone] = useState(false);
  const opacity = useSharedValue(1);
  // The native splash is plain black; bring the charcoal glow in gently.
  const backdrop = useSharedValue(0);
  useEffect(() => {
    backdrop.value = withTiming(1, { duration: reducedMotion ? 200 : 700 });
  }, [backdrop, reducedMotion]);
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  // Prefetch the drama catalogue while the splash is visible, so Home (and
  // the first tap on its hero) open instantly.
  useEffect(() => {
    if (shouldUseMockContent()) return;
    content.listDramas({ limit: 100 })
      .then(async (dramas) => {
        await AsyncStorage.setItem('@filmx/home_dramas_v1', JSON.stringify(dramas));
        if (dramas.length > 0) {
          const featured = dramas[0];
          const episodes = await content.listEpisodes(featured.id);
          await AsyncStorage.setItem(`@filmx/player_${featured.id}_v1`, JSON.stringify({ drama: featured, episodes }));
        }
      })
      .catch(() => {});
  }, []);

  // Work out where to go, in parallel with the animation.
  useEffect(() => {
    let cancelled = false;
    resolveLaunchDestination()
      .then((d) => { if (!cancelled) setDestination(d); })
      .catch(() => { if (!cancelled) setDestination('/(auth)/login'); });
    return () => { cancelled = true; };
  }, []);

  // The animation runs on the UI thread; a JS timer of the same length tells
  // us when it has finished.
  useEffect(() => {
    const ms = reducedMotion ? SPLASH_LOGO_DURATION_REDUCED : SPLASH_LOGO_DURATION + SPLASH_HOLD_MS;
    const timer = setTimeout(() => setAnimationDone(true), ms);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  useEffect(() => {
    if (!destination || !animationDone) return;
    opacity.value = withTiming(0, { duration: FADE_OUT_MS });
    const timer = setTimeout(() => router.replace(destination), FADE_OUT_MS);
    return () => clearTimeout(timer);
  }, [destination, animationDone, opacity]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  // About 60% of the short side on phones, capped so it stays elegant on tablets.
  const logoWidth = Math.min(Math.min(width, height) * 0.6, 300);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, fadeStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
          <SplashBackdrop />
        </Animated.View>
        <AnimatedSplashLogo width={logoWidth} reducedMotion={reducedMotion} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
});
