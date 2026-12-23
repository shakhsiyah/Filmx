// Shared "Coming soon" layout for TV routes that aren't fully built yet
// (movies, series, search, mylist, profile, settings). Keeps the sidebar
// navigable end-to-end so focus traversal can be tested before Phase 6+.

import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { TVSidebar } from './TVSidebar';

type Props = {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
};

export function TVStubScreen({ title, icon }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { flex: 1, backgroundColor: colors.bg, flexDirection: 'row' },
        center: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.md,
        },
        title: { color: colors.text, fontSize: 36, fontWeight: '800' },
        hint: { color: colors.textMuted, fontSize: 16 },
      }),
    [colors],
  );
  return (
    <View style={styles.root}>
      <TVSidebar />
      <View style={styles.center}>
        <Ionicons name={icon} size={72} color={colors.textMuted} />
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.hint}>Coming next phase.</Text>
      </View>
    </View>
  );
}
