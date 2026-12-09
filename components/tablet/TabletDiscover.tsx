import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { GENRES } from '@/data';
import type { Drama, Genre } from '@/data/types';
import * as content from '@/services/content';
import { tablet, gridItemWidth } from './tokens';
import { useTabletFrame, useTabletDramas, SectionTitle, PosterGrid } from './TabletParts';

const FILTERS = ['Trending', 'Popular', 'New', 'Completed'] as const;
type Filter = typeof FILTERS[number];
const SORTS = ['Most popular', 'Newest', 'Top rated'] as const;
type Sort = typeof SORTS[number];

/**
 * Tablet Discover: a browse screen (search, filters, genre tiles, poster
 * grid). The phone keeps its full-screen vertical trailer feed.
 */
export function TabletDiscover() {
  const { colors } = useTheme();
  const { isLandscape, topInset, contentWidth } = useTabletFrame();
  const { dramas } = useTabletDramas();
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Drama[] | null>(null);
  const [filter, setFilter] = useState<Filter>('Trending');
  const [genre, setGenre] = useState<Genre | null>(null);
  const [sort, setSort] = useState<Sort>('Most popular');

  // Debounced server search; an empty box goes back to browsing.
  useEffect(() => {
    const q = query.trim();
    if (!q) { setSearchResults(null); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      content.searchDramas(q)
        .then((r) => { if (!cancelled) setSearchResults(r); })
        .catch(() => { if (!cancelled) setSearchResults([]); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  const results = useMemo(() => {
    let list = searchResults ?? dramas;
    if (!searchResults) {
      if (filter === 'Trending') list = list.filter((d) => d.trending).length > 0 ? list.filter((d) => d.trending) : list;
      if (filter === 'New') list = list.filter((d) => d.isNew).length > 0 ? list.filter((d) => d.isNew) : list;
      if (filter === 'Completed') list = list.filter((d) => d.isCompleted);
    }
    if (genre) list = list.filter((d) => d.genres.includes(genre));
    const sorted = [...list];
    if (sort === 'Most popular') sorted.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    if (sort === 'Newest') sorted.sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));
    if (sort === 'Top rated') sorted.sort((a, b) => b.rating - a.rating);
    return sorted;
  }, [dramas, searchResults, filter, genre, sort]);

  const columns = isLandscape ? tablet.browseColumns.landscape : tablet.browseColumns.portrait;
  const tileW = gridItemWidth(contentWidth, columns, spacing.md);
  const nextSort = () => setSort((s) => SORTS[(SORTS.indexOf(s) + 1) % SORTS.length]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: topInset + spacing.xl, paddingHorizontal: tablet.pagePadding, paddingBottom: spacing.massive }}
      >
        <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}>
          <Ionicons name="search" size={20} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search dramas, actors, genres"
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            accessibilityLabel="Search"
            style={{ flex: 1, color: colors.text, fontSize: 16 }}
          />
          {query ? (
            <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : (
            <Text variant="caption" muted>{`${results.length} results`}</Text>
          )}
        </View>

        <View style={styles.filterRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
            {FILTERS.map((f) => (
              <Chip key={f} label={f} active={!searchResults && filter === f} onPress={() => { setQuery(''); setFilter(f); }} />
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            onPress={nextSort}
            style={[styles.sort, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}
          >
            <Text variant="caption" style={{ fontWeight: '600' }}>{`Sort: ${sort}`}</Text>
            <Ionicons name="swap-vertical" size={14} color={colors.textMuted} />
          </Pressable>
        </View>

        <View style={{ marginBottom: spacing.xxl }}>
          <SectionTitle title="Browse by genre" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            {GENRES.slice(0, columns * 2).map((g) => {
              const on = genre === g;
              return (
                <Pressable
                  key={g}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setGenre(on ? null : g)}
                  style={[
                    styles.genreTile,
                    {
                      width: tileW,
                      backgroundColor: on ? 'rgba(245,182,58,0.14)' : colors.surface,
                      borderColor: on ? colors.brand : colors.border,
                      borderWidth: on ? 2 : 1,
                    },
                  ]}
                >
                  <Text variant="bodyBold" style={{ color: on ? colors.brand : colors.text }}>{g}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <SectionTitle title={searchResults ? `Results for “${query.trim()}”` : genre ?? filter} />
        {results.length === 0 ? (
          <Text variant="body" muted style={{ paddingVertical: spacing.huge, textAlign: 'center' }}>Nothing matches yet. Try another genre or search.</Text>
        ) : (
          <PosterGrid dramas={results} columns={columns} width={contentWidth} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  search: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: spacing.xl,
  },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl },
  sort: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  genreTile: { height: 80, borderRadius: radius.lg, padding: spacing.md, justifyContent: 'flex-end' },
});
