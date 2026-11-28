import React, { useMemo } from 'react';
import { Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Text } from './Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

type Props = {
  label: string;
  active?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
};

export function Chip({ label, active, onPress, style }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    chip: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      marginRight: spacing.sm,
    },
    active: {
      backgroundColor: colors.text,
      // Match inactive's border so both variants have identical dimensions
      // (otherwise active chips are 2px shorter/narrower than inactive).
      borderWidth: 1,
      borderColor: colors.text,
    },
    inactive: {
      // Was hardcoded 'rgba(255,255,255,0.08)' — a white tint that's
      // nearly invisible against a light background. Use the themed
      // surface so the chip reads as a soft fill in both modes.
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
  }), [colors]);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active ? styles.active : styles.inactive,
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      <Text
        variant="caption"
        style={{
          fontWeight: '600',
          // Active chip bg = colors.text (dark in light mode, white in
          // dark mode). textInverse is the opposite, so text always
          // contrasts with the filled background.
          color: active ? colors.textInverse : colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
