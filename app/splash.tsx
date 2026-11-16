import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme/colors';
import { useAppStore } from '@/store/useAppStore';

export default function SplashScreen() {
  const { authed, onboardingComplete } = useAppStore();

  useEffect(() => {
    const t = setTimeout(() => {
      if (!onboardingComplete) router.replace('/(auth)/onboarding');
      else if (!authed) router.replace('/(auth)/login');
      else router.replace('/(tabs)/home');
    }, 1300);
    return () => clearTimeout(t);
  }, [authed, onboardingComplete]);

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['#1a0404', '#0A0A0C', '#000']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFillObject}
      />
      <Animated.View entering={FadeIn.duration(600)} style={styles.logoWrap}>
        <Text variant="display" style={styles.logoLetter}>
          F
        </Text>
        <View style={styles.logoAccent} />
      </Animated.View>
      <Animated.View entering={FadeInUp.delay(300).duration(500)}>
        <Text variant="h1" style={styles.brand}>
          FILMX
        </Text>
      </Animated.View>
      <Animated.View entering={FadeInUp.delay(600).duration(500)}>
        <Text variant="caption" muted align="center" style={styles.tag}>
          Premium short dramas · All in one place
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
