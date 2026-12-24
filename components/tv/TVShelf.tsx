// Horizontal shelf of TV cards. Section header + a focus-aware FlatList row
// of portrait TVDramaCards. Card width + font size come from useTVScale so
// the shelf density is honest across 960 / 1280 / 1920 dp panels.

import React, { useMemo } from 'react';
import { View, FlatList, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { Drama } from '@/data/types';
import { TVDramaCard } from './TVDramaCard';
import { useTVScale } from './tvTokens';

type Props = {
  title: string;
  dramas: Drama[];
  /** Give the first card in this shelf initial focus on mount. */
  autoFocusFirst?: boolean;
};

export function TVShelf({ title, dramas, autoFocusFirst }: Props) {
  const { colors } = useTheme();
  const t = useTVScale();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { marginBottom: t.shelfGap },
        title: {
          color: colors.text,
          fontSize: t.f(15),
          fontWeight: '800',
          marginHorizontal: t.pagePadding,
          marginBottom: t.s(8),
          letterSpacing: 0.3,
        },
        list: {
          paddingHorizontal: t.pagePadding,
          gap: t.cardGap,
        },
      }),
    [colors, t],
  );

  if (dramas.length === 0) return null;

  return (
    <View style={styles.root}>
      <Text style={styles.title}>{title}</Text>
      <FlatList
        horizontal
        data={dramas}
        keyExtractor={(d) => String(d.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        removeClippedSubviews={false}
        renderItem={({ item, index }) => (
          <TVDramaCard
            drama={item}
            width={t.cardWidth}
            hasTVPreferredFocus={autoFocusFirst && index === 0}
          />
        )}
      />
    </View>
  );
}
