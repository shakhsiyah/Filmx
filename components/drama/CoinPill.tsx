import React from 'react';
import { View, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';

type Props = {
  coins: number;
  onPress?: () => void;
  size?: 'sm' | 'md';
  style?: ViewStyle;
};

export function CoinPill({ coins, onPress, size = 'md', style }: Props) {
  const Container: any = onPress ? Pressable : View;
  return (
    <Container onPress={onPress} style={[styles.pill, size === 'sm' && styles.pillSm, style]}>
      <Ionicons name="logo-usd" size={size === 'sm' ? 12 : 14} color={colors.coin} style={{ marginRight: 4 }} />
      <Text variant="caption" style={{ fontWeight: '700', color: colors.coin }}>
        {coins.toLocaleString()}
      </Text>
      {onPress ? (
        <Ionicons name="add-circle" size={size === 'sm' ? 14 : 16} color={colors.coin} style={{ marginLeft: 6 }} />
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
});
