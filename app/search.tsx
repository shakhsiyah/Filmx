import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { SearchBar } from '@/components/drama/SearchBar';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import { GENRES } from '@/data';
import * as content from '@/services/content';
import * as search from '@/services/search';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const COLUMNS = 3;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (COLUMNS - 1)) / COLUMNS;

export default function SearchScreen() {
  const { colors } = useTheme();
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(q ?? '');
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center',
      paddingLeft: spacing.sm, paddingRight: 0,
      paddingBottom: spacing.sm,
    },
    sectionLabel: {
      paddingHorizontal: spacing.lg,
      marginTop: spacing.xl,
      marginBottom: spacing.sm,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      marginTop: spacing.xl,
      marginBottom: spacing.sm,
    },
    tagRow: {
      flexDirection: 'row', flexWrap: 'wrap',
      paddingHorizontal: spacing.lg, gap: spacing.xs,
    },
    tag: {
      flexDirection: 'row', alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md, paddingVertical: 6,
    },
    genreTag: {
      backgroundColor: 'rgba(255,255,255,0.06)',
      borderWidth: 1, borderColor: colors.border,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.md, paddingVertical: 8,
    },
    empty: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.huge,
      paddingHorizontal: spacing.xl,
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: GRID_PADDING },
  }), [colors]);
  const [results, setResults] = useState<Drama[]>([]);
  const [trending, setTrending] = useState<string[]>([]);
  const [popular, setPopular] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => { if (q) setQuery(q); }, [q]);

  // Load all three suggestion lists from Supabase in parallel. Failures leave
  // the respective list empty so the section just hides.
  const loadSuggestions = useCallback(async () => {
    try {
      const [t, p, r] = await Promise.all([
        search.listTrendingSearches(3).catch(() => [] as string[]),
        search.listPopularSearches(6).catch(() => [] as string[]),
        search.listRecentSearches(6).catch(() => [] as string[]),
      ]);
      setTrending(t);
      setPopular(p);
      setRecent(r);
    } catch { /* noop */ }
  }, []);

  useEffect(() => { loadSuggestions(); }, [loadSuggestions]);

  const clearRecent = useCallback(() => {
    setRecent([]);
    search.clearRecentSearches().catch(() => {});
  }, []);

  // Debounced search — 300ms after the user stops typing. Logs successful
  // searches so they bubble up into Trending / Popular / Recent on next load.
  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      content.searchDramas(query)
        .then((r) => {
          if (cancelled) return;
          setResults(r);
          if (r.length > 0) {
            search.logSearch(query).then(loadSuggestions).catch(() => {});
          }
        })
        .catch(() => {});
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, loadSuggestions]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={{ marginRight: spacing.sm }}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <SearchBar
            value={query}
            onChangeText={setQuery}
            onClear={() => setQuery('')}
            autoFocus
          />
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={Keyboard.dismiss}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        {query.length === 0 ? (
          <View>
            {trending.length > 0 && (
              <>
                <Text variant="overline" muted style={styles.sectionLabel}>TRENDING</Text>
                <View style={styles.tagRow}>
                  {trending.map((term, i) => (
                    <Pressable key={term} onPress={() => setQuery(term)} style={styles.tag}>
                      <Text variant="small" style={{ color: colors.brand, fontWeight: '700', marginRight: 6 }}>#{i + 1}</Text>
                      <Text variant="caption">{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            {popular.length > 0 && (
              <>
                <Text variant="overline" muted style={styles.sectionLabel}>POPULAR SEARCHES</Text>
                <View style={styles.tagRow}>
                  {popular.map((term) => (
                    <Pressable key={term} onPress={() => setQuery(term)} style={styles.tag}>
                      <Ionicons name="trending-up" size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                      <Text variant="caption">{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            {recent.length > 0 && (
              <>
                <View style={styles.sectionHeaderRow}>
                  <Text variant="overline" muted>RECENT</Text>
                  <Pressable onPress={clearRecent} hitSlop={8}>
                    <Text variant="caption" muted>Clear</Text>
                  </Pressable>
                </View>
                <View style={styles.tagRow}>
                  {recent.map((term) => (
                    <Pressable key={term} onPress={() => setQuery(term)} style={styles.tag}>
                      <Ionicons name="time" size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                      <Text variant="caption">{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            <Text variant="overline" muted style={styles.sectionLabel}>BROWSE GENRES</Text>
            <View style={[styles.tagRow, { marginBottom: spacing.xxl }]}>
              {GENRES.map((g) => (
                <Pressable key={g} onPress={() => setQuery(g)} style={styles.genreTag}>
                  <Text variant="caption">{g}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : results.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="search" size={40} color={colors.textMuted} />
            <Text variant="h3" style={{ marginTop: spacing.md }}>No results</Text>
            <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
              Try searching by genre, cast, or a different title.
            </Text>
          </View>
        ) : (
          <View>
            <Text variant="caption" muted style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.sm }}>
              {results.length} result{results.length === 1 ? '' : 's'} for "{query}"
            </Text>
            <View style={styles.grid}>
              {results.map((d, i) => (
                <View key={d.id} style={{ marginRight: (i + 1) % COLUMNS === 0 ? 0 : GRID_GAP, marginBottom: GRID_GAP }}>
                  <DramaCard drama={d} width={CARD_WIDTH} />
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

