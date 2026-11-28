import React from 'react';
import { Text as RNText, TextProps as RNTextProps, StyleSheet } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { typography, TypographyVariant } from '@/theme/typography';

export type AppTextProps = RNTextProps & {
  variant?: TypographyVariant;
  color?: keyof AppColors | string;
  align?: 'left' | 'center' | 'right';
  muted?: boolean;
  dim?: boolean;
};

export function Text({
  variant = 'body',
  color,
  align,
  muted,
  dim,
  style,
  children,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme();
  const resolvedColor =
    color && color in colors ? (colors as any)[color] : color ?? (dim ? colors.textDim : muted ? colors.textMuted : colors.text);

  return (
    <RNText
      {...rest}
      style={[
        typography[variant],
        { color: resolvedColor, textAlign: align },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}

export const textStyles = StyleSheet.create({
  truncate: { overflow: 'hidden' },
});
