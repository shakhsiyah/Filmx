import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import type { ThemeMode } from '@/theme/palettes';

/**
 * Appearance picker. Writes through useTheme().setMode which persists to
 * public.user_preferences.theme_mode via the store action.
 */
export default function AppearanceScreen() {
  const { colors, mode, setMode } = useTheme();

  const options: Array<{ value: ThemeMode; label: string; hint: string }> = [
    { value: 'system', label: 'Use Device Theme', hint: 'Follows your OS setting.' },
    { value: 'dark',   label: 'Dark Theme',       hint: 'Best for watching dramas late.' },
    { value: 'light',  label: 'Light Theme',      hint: 'Easier to read in bright sunlight.' },
  ];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Appearance</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm }}>
        {options.map((opt) => {
          const selected = mode === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => setMode(opt.value)}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: colors.surface,
                  borderColor: selected ? colors.brand : colors.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold" style={{ color: colors.text }}>{opt.label}</Text>
                <Text variant="small" style={{ color: colors.textMuted, marginTop: 2 }}>{opt.hint}</Text>
              </View>
              {selected ? (
                <Ionicons name="checkmark-circle" size={22} color={colors.brand} />
              ) : (
                <View style={[styles.radio, { borderColor: colors.borderStrong }]} />
              )}
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
