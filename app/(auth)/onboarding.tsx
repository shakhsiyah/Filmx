import React, { useMemo, useState, useRef } from 'react';
import { View, StyleSheet, FlatList, Pressable, Dimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { posterFor } from '@/data/images';
import { useAppStore } from '@/store/useAppStore';
import { useBranding } from '@/services/branding';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const SLIDES = [
  {
    title: 'Binge-worthy short dramas',
    body: 'Hundreds of vertical dramas — new episodes drop every day.',
    image: posterFor('onboarding-1', 720, 1280),
  },
  {
    title: 'Unlock any way you want',
    body: 'Earn coins daily, collect rewards, or go VIP for unlimited access.',
    image: posterFor('onboarding-2', 720, 1280),
  },
  {
    title: 'Made for how you watch',
    body: 'Swipe up for the next episode. Pick up right where you left off.',
    image: posterFor('onboarding-3', 720, 1280),
  },
];

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList>(null);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);
  const styles = useMemo(() => StyleSheet.create({
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
    },
    imageWrap: {
      width: '100%',
      height: '62%',
    },
    textBlock: {
      paddingHorizontal: spacing.xl,
      marginTop: spacing.xxl,
      alignItems: 'center',
    },
    dots: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 6,
      marginBottom: spacing.lg,
    },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
    dotActive: { width: 20, backgroundColor: colors.brand },
    footer: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },
  }), [colors]);

  const next = () => {
    if (index === SLIDES.length - 1) {
      completeOnboarding();
      router.replace('/(auth)/login');
      return;
    }
    const n = index + 1;
    setIndex(n);
    listRef.current?.scrollToOffset({ offset: n * SCREEN_WIDTH, animated: true });
  };

  const skip = () => {
    completeOnboarding();
    router.replace('/(auth)/login');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Text variant="title" style={{ color: colors.brand }}>{branding.appDisplayName}</Text>
        <Pressable onPress={skip} hitSlop={10}>
          <Text variant="caption" muted>Skip</Text>
        </Pressable>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(_, i) => `slide-${i}`}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH))}
        renderItem={({ item }) => (
          <View style={{ width: SCREEN_WIDTH, flex: 1 }}>
            <View style={styles.imageWrap}>
              <Image source={{ uri: item.image }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <LinearGradient colors={['transparent', 'rgba(0,0,0,0.6)', '#000']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
            </View>
            <View style={styles.textBlock}>
              <Text variant="h1" align="center" style={{ marginBottom: spacing.md }}>{item.title}</Text>
              <Text variant="body" muted align="center">{item.body}</Text>
            </View>
          </View>
        )}
      />

      <View style={styles.dots}>
        {SLIDES.map((_, i) => (
          <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
        ))}
      </View>

      <View style={styles.footer}>
        <Button
          title={index === SLIDES.length - 1 ? 'Get started' : 'Continue'}
          onPress={next}
          fullWidth
          size="lg"
        />
      </View>
    </Screen>
  );
}

