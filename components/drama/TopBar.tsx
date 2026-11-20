import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { CoinPill } from './CoinPill';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useMonetizationSettings } from '@/services/monetizationSettings';

type Props = {
  variant?: 'logo' | 'title';
  title?: string;
  showBack?: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
};

export function TopBar({ variant = 'logo', title, showBack, onBack, right }: Props) {
  const coins = useAppStore((s) => s.user.coins);
  const monet = useMonetizationSettings();

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        {showBack ? (
          <Pressable hitSlop={10} onPress={onBack ?? (() => router.back())}>
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
        ) : null}
        {variant === 'logo' ? (
          <Text variant="h3" style={{ color: colors.brand, letterSpacing: 2, fontWeight: '900' }}>
            FILMX
          </Text>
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
});
