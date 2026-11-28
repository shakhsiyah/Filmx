import React, { useMemo, useState } from 'react';
import { View, TextInput, TextInputProps, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

type Props = TextInputProps & {
  label?: string;
  leftIcon?: keyof typeof Ionicons.glyphMap;
  error?: string;
  passwordToggle?: boolean;
};

export function TextField({ label, leftIcon, error, passwordToggle, style, secureTextEntry, ...rest }: Props) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const isSecure = passwordToggle ? !visible : !!secureTextEntry;
  const styles = useMemo(() => StyleSheet.create({
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      height: 48,
      borderWidth: 1,
      borderColor: colors.border,
    },
    focused: { borderColor: colors.brand },
    errored: { borderColor: colors.danger },
    input: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  }), [colors]);

  return (
    <View style={{ marginBottom: spacing.md }}>
      {label ? (
        <Text variant="caption" muted style={{ marginBottom: 6, fontWeight: '600' }}>
          {label}
        </Text>
      ) : null}
      <View style={[styles.field, focused && styles.focused, !!error && styles.errored]}>
        {leftIcon ? <Ionicons name={leftIcon} size={18} color={colors.textMuted} /> : null}
        <TextInput
          {...rest}
          secureTextEntry={isSecure}
          placeholderTextColor={colors.textMuted}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          selectionColor={colors.brand}
          style={[styles.input, style]}
        />
        {passwordToggle ? (
          <Pressable onPress={() => setVisible((v) => !v)} hitSlop={8}>
            <Ionicons name={visible ? 'eye-off' : 'eye'} size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="small" style={{ color: colors.danger, marginTop: 4 }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
