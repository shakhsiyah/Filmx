import React, { useState, useEffect } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { SearchBar } from '@/components/drama/SearchBar';
import { DramaCard } from '@/components/drama/DramaCard';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import { SEARCH_SUGGESTIONS, GENRES } from '@/data';
import * as content from '@/services/content';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const COLUMNS = 3;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (COLUMNS - 1)) / COLUMNS;

export default function SearchScreen() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(q ?? '');
  const [results, setResults] = useState<Drama[]>([]);

  useEffect(() => { if (q) setQuery(q); }, [q]);

  // Debounced search — 300ms after the user stops typing.
  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      content.searchDramas(query).then((r) => { if (!cancelled) setResults(r); }).catch(() => {});
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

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
            <Text variant="overline" muted style={styles.sectionLabel}>TRENDING</Text>
            <View style={styles.tagRow}>
              {SEARCH_SUGGESTIONS.filter((s) => s.type === 'trending').map((s, i) => (
                <Pressable key={s.id} onPress={() => setQuery(s.label)} style={styles.tag}>
                  <Text variant="small" style={{ color: colors.brand, fontWeight: '700', marginRight: 6 }}>#{i + 1}</Text>
                  <Text variant="caption">{s.label}</Text>
                </Pressable>
              ))}
            </View>

            <Text variant="overline" muted style={styles.sectionLabel}>POPULAR SEARCHES</Text>
            <View style={styles.tagRow}>
              {SEARCH_SUGGESTIONS.filter((s) => s.type === 'popular').map((s) => (
                <Pressable key={s.id} onPress={() => setQuery(s.label)} style={styles.tag}>
                  <Ionicons name="trending-up" size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                  <Text variant="caption">{s.label}</Text>
                </Pressable>
              ))}
            </View>

            <Text variant="overline" muted style={styles.sectionLabel}>RECENT</Text>
            <View style={styles.tagRow}>
              {SEARCH_SUGGESTIONS.filter((s) => s.type === 'recent').map((s) => (
                <Pressable key={s.id} onPress={() => setQuery(s.label)} style={styles.tag}>
                  <Ionicons name="time" size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                  <Text variant="caption">{s.label}</Text>
                </Pressable>
              ))}
            </View>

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

const styles = StyleSheet.create({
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
});
