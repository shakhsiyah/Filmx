import React from 'react';
import { View, ViewStyle, StyleSheet } from 'react-native';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';

type Props = { style?: ViewStyle; inset?: number };

export function Divider({ style, inset = 0 }: Props) {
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
