import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from './Text';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';

type Tone = 'default' | 'vip' | 'coin' | 'free' | 'new' | 'top' | 'danger';

type Props = {
  tone?: Tone;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
};

// Helper is called inside the component where colors is available from the hook.
function buildToneMap(colors: AppColors): Record<Tone, { bg: string; fg: string; gradient?: readonly [string, string] }> {
  return {
    default: { bg: 'rgba(255,255,255,0.14)', fg: colors.text },
    vip: { bg: 'transparent', fg: '#0A0A0C', gradient: colors.goldGradient },
    coin: { bg: 'rgba(255,184,0,0.18)', fg: colors.coin },
    free: { bg: 'rgba(34,197,94,0.18)', fg: colors.success },
    new: { bg: 'transparent', fg: colors.text, gradient: colors.brandGradient },
    top: { bg: colors.brand, fg: colors.text },
    danger: { bg: 'rgba(239,68,68,0.18)', fg: colors.danger },
  };
}

export function Badge({ tone = 'default', label, icon, style }: Props) {
  const { colors } = useTheme();
  const toneMap = buildToneMap(colors);
  const t = toneMap[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }, style]}>
      {t.gradient ? (
        <LinearGradient
          colors={t.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {icon ? <Ionicons name={icon} size={11} color={t.fg} style={{ marginRight: 4 }} /> : null}
      <Text variant="small" style={{ color: t.fg, fontWeight: '700' }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.sm,
    alignSelf: 'flex-start',
    overflow: 'hidden',
  },
});
