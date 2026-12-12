import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from '@/components/ui/Text';
import { SearchBar } from '@/components/drama/SearchBar';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import { GENRES as GENRES_FALLBACK } from '@/data';
import * as content from '@/services/content';
import * as search from '@/services/search';
import { useAppStore } from '@/store/useAppStore';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const COLUMNS = 3;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (COLUMNS - 1)) / COLUMNS;

export default function SearchScreen() {
  const { colors } = useTheme();
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const { q, genre } = useLocalSearchParams<{ q?: string; genre?: string }>();
  const [query, setQuery] = useState(q ?? '');
  // When set, results are filtered by strict (case-insensitive) genre
  // equality — not the free-text match. Set by genre chips on home / the
  // Browse Genres grid, cleared the moment the user starts typing.
  const [genreFilter, setGenreFilter] = useState<string | null>(genre ?? null);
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
  // Pre-fetched full drama catalog. We filter against this in-memory so
  // chip taps and keystrokes feel instant (no network round-trip, no 300ms
  // debounce, no spinner). The cache from splash gives us a warm start —
  // we also refresh in the background so edits in Payload show up.
  const [allDramas, setAllDramas] = useState<Drama[]>([]);
  const [trending, setTrending] = useState<string[]>([]);
  const [popular, setPopular] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  // Live genre list from Payload. Falls back to the static data/GENRES
  // array while the fetch is in flight or if Payload is unreachable.
  const [genres, setGenres] = useState<string[]>(() => [...GENRES_FALLBACK]);

  useEffect(() => { if (q) { setQuery(q); setGenreFilter(null); } }, [q]);
  useEffect(() => { if (genre) { setGenreFilter(genre); setQuery(''); } }, [genre]);

  // Load all three suggestion lists from Supabase in parallel. Failures leave
  // the respective list empty so the section just hides.
  // Trending + Popular are global across all users (deliberate). Recent is
  // per-profile — depends on activeProfileId, so loadSuggestions re-runs
  // when the user switches profiles via the picker.
  const loadSuggestions = useCallback(async () => {
    try {
      const [t, p, r] = await Promise.all([
        search.listTrendingSearches(3).catch(() => [] as string[]),
        search.listPopularSearches(6).catch(() => [] as string[]),
        search.listRecentSearches(activeProfileId, 6).catch(() => [] as string[]),
      ]);
      setTrending(t);
      setPopular(p);
      setRecent(r);
    } catch { /* noop */ }
  }, [activeProfileId]);

  useEffect(() => { loadSuggestions(); }, [loadSuggestions]);

  // Pull the genre chips from Payload so content admins can add / reorder
  // them without an app release. Non-empty response replaces the static
  // fallback; an empty response leaves the fallback in place.
  useEffect(() => {
    content.listGenres()
      .then((list) => { if (list.length > 0) setGenres(list); })
      .catch(() => {});
  }, []);

  const clearRecent = useCallback(() => {
    setRecent([]);
    search.clearRecentSearches(activeProfileId).catch(() => {});
  }, [activeProfileId]);

  // Warm start: read the cached drama catalog written by splash so the
  // user can filter instantly on first open. Then refresh from Payload in
  // the background so recently-published dramas appear.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem('@filmx/home_dramas_v1');
        if (!cancelled && raw) {
          const cached = JSON.parse(raw) as Drama[];
          if (Array.isArray(cached) && cached.length > 0) setAllDramas(cached);
        }
      } catch { /* ignore cache errors */ }
      try {
        const fresh = await content.listDramas({ limit: 200 });
        if (!cancelled) setAllDramas(fresh);
      } catch (e) {
        if (__DEV__) console.warn('[search] listDramas failed:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // In-memory filter — pure, synchronous, instant.
  //   • genreFilter set → strict case-insensitive equality on d.genres.
  //     Used by genre chips so tapping "Historical" never pulls in a drama
  //     whose synopsis merely contains the word "historical".
  //   • otherwise → free-text match across title / synopsis / genres / cast.
  const results = useMemo<Drama[]>(() => {
    if (genreFilter) {
      const g = genreFilter.toLowerCase();
      return allDramas.filter((d) => d.genres.some((x) => x.toLowerCase() === g));
    }
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return allDramas.filter((d) =>
      d.title.toLowerCase().includes(q) ||
      (d.synopsis ?? '').toLowerCase().includes(q) ||
      d.genres.some((x) => x.toLowerCase().includes(q)) ||
      (d.cast ?? []).some((c) => (c?.name ?? '').toLowerCase().includes(q)),
    );
  }, [query, genreFilter, allDramas]);

  // Log successful searches (fire-and-forget) so they bubble into
  // Trending / Popular. Runs AFTER results settle to avoid spamming the
  // server on every keystroke — small debounce is enough.
  useEffect(() => {
    if (!query.trim() || results.length === 0) return;
    const t = setTimeout(() => {
      search.logSearch(query, activeProfileId).then(loadSuggestions).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [query, results.length, activeProfileId, loadSuggestions]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={{ marginRight: spacing.sm }}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <SearchBar
            value={query}
            onChangeText={(t) => { setGenreFilter(null); setQuery(t); }}
            onClear={() => { setGenreFilter(null); setQuery(''); }}
            autoFocus
          />
        </View>
      </View>
      {genreFilter ? (
        <View style={[styles.tagRow, { marginTop: spacing.xs, marginBottom: spacing.sm }]}>
          <Pressable onPress={() => setGenreFilter(null)} style={styles.tag}>
            <Ionicons name="pricetag" size={12} color={colors.brand} style={{ marginRight: 6 }} />
            <Text variant="caption">{genreFilter}</Text>
            <Ionicons name="close" size={14} color={colors.textMuted} style={{ marginLeft: 6 }} />
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={Keyboard.dismiss}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        {query.length === 0 && !genreFilter ? (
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
              {genres.map((g) => (
                <Pressable
                  key={g}
                  onPress={() => { setQuery(''); setGenreFilter(g); }}
                  style={styles.genreTag}
                >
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
              {results.length} result{results.length === 1 ? '' : 's'}
              {genreFilter ? ` in ${genreFilter}` : ` for "${query}"`}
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

