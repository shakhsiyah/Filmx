import React, { useMemo } from 'react';
import {
  Pressable,
  PressableProps,
  StyleSheet,
  View,
  ActivityIndicator,
  ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'gold';
export type ButtonSize = 'sm' | 'md' | 'lg';

type Props = Omit<PressableProps, 'style'> & {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: keyof typeof Ionicons.glyphMap;
  iconRight?: boolean;
  fullWidth?: boolean;
  loading?: boolean;
  style?: ViewStyle;
};

const sizeMap: Record<ButtonSize, { paddingV: number; paddingH: number; iconSize: number; variant: 'body' | 'bodyBold' | 'title' }> = {
  sm: { paddingV: 8, paddingH: 14, iconSize: 16, variant: 'bodyBold' },
  md: { paddingV: 12, paddingH: 20, iconSize: 18, variant: 'bodyBold' },
  lg: { paddingV: 16, paddingH: 24, iconSize: 20, variant: 'title' },
};

export function Button({
  title,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  fullWidth,
  loading,
  disabled,
  style,
  onPress,
  ...rest
}: Props) {
  const { colors } = useTheme();
  const s = sizeMap[size];
  const isGradient = variant === 'primary' || variant === 'gold';
  const variantStyles = useMemo(() => StyleSheet.create({
    primary: {
      overflow: 'hidden',
    },
    gold: {
      overflow: 'hidden',
    },
    secondary: {
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    outline: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: 'rgba(255,255,255,0.04)',
    },
    ghost: {
      backgroundColor: 'transparent',
    },
  }), [colors]);

  const containerStyle: ViewStyle = {
    paddingVertical: s.paddingV,
    paddingHorizontal: s.paddingH,
    borderRadius: radius.md,
    alignSelf: fullWidth ? 'stretch' : 'flex-start',
    opacity: disabled ? 0.5 : 1,
  };

  const content = (
    <View style={styles.row}>
      {icon && !iconRight && !loading && (
        <Ionicons name={icon} size={s.iconSize} color={textColorFor(variant, colors)} style={{ marginRight: spacing.sm }} />
      )}
      {loading ? (
        <ActivityIndicator color={textColorFor(variant, colors)} size="small" />
      ) : (
        <Text variant={s.variant} color={textColorFor(variant, colors)}>
          {title}
        </Text>
      )}
      {icon && iconRight && !loading && (
        <Ionicons name={icon} size={s.iconSize} color={textColorFor(variant, colors)} style={{ marginLeft: spacing.sm }} />
      )}
    </View>
  );

  return (
    <Pressable
      {...rest}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        containerStyle,
        variantStyles[variant],
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {isGradient ? (
        <LinearGradient
          colors={variant === 'primary' ? colors.brandGradient : colors.goldGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {content}
    </Pressable>
  );
}

function textColorFor(variant: ButtonVariant, colors: AppColors): string {
  switch (variant) {
    case 'gold':
      return '#0A0A0C';
    case 'outline':
    case 'ghost':
    case 'secondary':
      return colors.text;
    default:
      return colors.text;
  }
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
