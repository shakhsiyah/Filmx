import React from 'react';
import { View, Pressable, StyleSheet, Image } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { CoinPill } from './CoinPill';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useMonetizationSettings } from '@/services/monetizationSettings';
import { useBranding } from '@/services/branding';

type Props = {
  variant?: 'logo' | 'title';
  title?: string;
  showBack?: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
};

export function TopBar({ variant = 'logo', title, showBack, onBack, right }: Props) {
  const { colors, resolvedMode } = useTheme();
  const coins = useAppStore((s) => s.user.coins);
  const monet = useMonetizationSettings();
  const branding = useBranding();
  // Pick the logo that matches the ACTIVE theme (so dark pixels on light BG,
  // light pixels on dark BG). Falls back to the other variant if only one is
  // uploaded — a single-upload setup still shows a logo in both themes.
  const logoUri = resolvedMode === 'dark'
    ? branding.inAppLogoDarkUrl ?? branding.inAppLogoUrl
    : branding.inAppLogoUrl ?? branding.inAppLogoDarkUrl;

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        {showBack ? (
          <Pressable hitSlop={10} onPress={onBack ?? (() => router.back())}>
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
        ) : null}
        {variant === 'logo' ? (
          logoUri ? (
            <Image source={{ uri: logoUri }} style={styles.logoImg} resizeMode="contain" />
          ) : (
            <Text variant="h3" style={{ color: colors.brand, letterSpacing: 2, fontWeight: '900' }}>
              {branding.appDisplayName}
            </Text>
          )
        ) : (
          <Text variant="h3">{title}</Text>
        )}
      </View>
      <View style={styles.right}>
        {right ?? (
          <>
            <CoinPill
              coins={coins}
              size="sm"
              lowThreshold={monet?.minEpisodeCost}
              onPress={() => router.push('/coin-store')}
            />
            <Pressable hitSlop={8} onPress={() => router.push('/notifications')}>
              <Ionicons name="notifications-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable hitSlop={8} onPress={() => router.push('/search')}>
              <Ionicons name="search" size={22} color={colors.text} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  // Match the uploaded logo asset's intrinsic 128 × 28 dimensions exactly so
  // `resizeMode: contain` has nothing to letterbox — the logo fills the box
  // pixel-for-pixel at 1x without the ~2 px of empty space top/bottom that
  // the earlier 128 × 32 box introduced.
  logoImg: { width: 128, height: 28 },
});
