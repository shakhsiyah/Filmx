import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { colors } from '@/theme/colors';

type Props = {
  progress: number; // 0 - 1
  height?: number;
  color?: string;
  trackColor?: string;
  rounded?: boolean;
  style?: ViewStyle;
};

export function ProgressBar({
  progress,
  height = 3,
  color = colors.brand,
  trackColor = 'rgba(255,255,255,0.18)',
  rounded = true,
  style,
}: Props) {
  const clamped = Math.max(0, Math.min(1, progress));
  const br = rounded ? height / 2 : 0;
  return (
    <View style={[{ height, backgroundColor: trackColor, borderRadius: br, overflow: 'hidden' }, style]}>
      <View style={{ height, width: `${clamped * 100}%`, backgroundColor: color, borderRadius: br }} />
    </View>
  );
}

export const progressStyles = StyleSheet.create({});
