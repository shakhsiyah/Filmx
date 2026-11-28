import React from 'react';
import { View, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

type Props = {
  coins: number;
  onPress?: () => void;
  size?: 'sm' | 'md';
  style?: ViewStyle;
  /** When provided, a balance strictly below this value is rendered in a muted
   *  "low" style with a warning ring — a hint that the user can't actually
   *  unlock anything with what they have. Sourced from
   *  MonetizationSettings.minEpisodeCost. */
  lowThreshold?: number;
};

export function CoinPill({ coins, onPress, size = 'md', style, lowThreshold }: Props) {
  const { colors } = useTheme();
  const Container: any = onPress ? Pressable : View;
  const isLow = typeof lowThreshold === 'number' && coins < lowThreshold;
  return (
    <Container
      onPress={onPress}
      style={[
        styles.pill,
        size === 'sm' && styles.pillSm,
        isLow && styles.pillLow,
        style,
      ]}
    >
      <Ionicons
        name="logo-usd"
        size={size === 'sm' ? 12 : 14}
        color={isLow ? colors.textMuted : colors.coin}
        style={{ marginRight: 4 }}
      />
      <Text
        variant="caption"
        style={{ fontWeight: '700', color: isLow ? colors.textMuted : colors.coin }}
      >
        {coins.toLocaleString()}
      </Text>
      {onPress ? (
        <Ionicons
          name="add-circle"
          size={size === 'sm' ? 14 : 16}
          color={isLow ? colors.brand : colors.coin}
          style={{ marginLeft: 6 }}
        />
      ) : null}
    </Container>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,184,0,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,184,0,0.35)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  pillSm: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  // "Low balance" treatment: desaturated yellow + hinting red add icon so the
  // call-to-action (tap to buy more) still reads as the next step.
  pillLow: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderColor: 'rgba(229,9,20,0.35)',
  },
});
