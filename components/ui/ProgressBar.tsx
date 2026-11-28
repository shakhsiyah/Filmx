import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';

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
  color,
  trackColor = 'rgba(255,255,255,0.18)',
  rounded = true,
  style,
}: Props) {
  const { colors } = useTheme();
  const resolvedColor = color ?? colors.brand;
  const clamped = Math.max(0, Math.min(1, progress));
  const br = rounded ? height / 2 : 0;
  return (
    <View style={[{ height, backgroundColor: trackColor, borderRadius: br, overflow: 'hidden' }, style]}>
      <View style={{ height, width: `${clamped * 100}%`, backgroundColor: resolvedColor, borderRadius: br }} />
    </View>
  );
}

export const progressStyles = StyleSheet.create({});
