import React, { useEffect } from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
} from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeContext';
import { radius } from '@/theme/spacing';

type Props = {
  width?: number | `${number}%`;
  height?: number;
  rounded?: keyof typeof radius | number;
  style?: ViewStyle;
};

export function Skeleton({ width = '100%', height = 16, rounded = 'sm', style }: Props) {
  const { colors } = useTheme();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withRepeat(withTiming(1, { duration: 1100 }), -1, false);
  }, [progress]);

  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.5, 1], [0.35, 0.65, 0.35]),
  }));

  const r = typeof rounded === 'number' ? rounded : radius[rounded];

  return (
    <View style={[{ width, height, borderRadius: r, overflow: 'hidden' }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceAlt }, animated]} />
    </View>
  );
}
