import React from 'react';
import { View, ViewStyle, StyleSheet } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';

type Props = { style?: ViewStyle; inset?: number };

export function Divider({ style, inset = 0 }: Props) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          height: StyleSheet.hairlineWidth,
          backgroundColor: colors.divider,
          marginLeft: inset,
          marginVertical: spacing.xs,
        },
        style,
      ]}
    />
  );
}
