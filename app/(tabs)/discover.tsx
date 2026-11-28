import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { SearchBar } from '@/components/drama/SearchBar';
import { Chip } from '@/components/ui/Chip';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Carousel } from '@/components/drama/Carousel';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { GENRES, SEARCH_SUGGESTIONS } from '@/data';
import type { Drama, Genre } from '@/data/types';
import { posterFor } from '@/data/images';
import * as content from '@/services/content';

const SORTS = ['Popular', 'Latest', 'Top Rated', 'Completed', 'Free'] as const;
type SortKey = typeof SORTS[number];

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const GRID_CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;

export default function DiscoverScreen() {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [activeGenre, setActiveGenre] = useState<Genre | 'All'>('All');
  const [sort, setSort] = useState<SortKey>('Popular');
  const [all, setAll] = useState<Drama[] | null>(null);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.md,
    },
    suggestBlock: { marginTop: spacing.lg },
    tagRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.sm },
    tag: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    genreCard: {
      width: '48%',
      height: 76,
      borderRadius: radius.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    genreCardActive: {
      borderWidth: 2,
      borderColor: colors.brand,
    },
    resultsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: GRID_PADDING,
    },
  }), [colors]);

  useEffect(() => {
    let cancelled = false;
    content.listDramas({ limit: 100 })
      .then((list) => { if (!cancelled) setAll(list); })
      .catch(() => { if (!cancelled) setAll([]); });
    return () => { cancelled = true; };
  }, []);

  const trending = useMemo(() => (all ?? []).filter((d) => d.trending), [all]);
  const newReleases = useMemo(() => [...(all ?? [])].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 12), [all]);
  const popular = useMemo(() => [...(all ?? [])].sort((a, b) => b.popularity - a.popularity).slice(0, 12), [all]);
  const completedList = useMemo(() => (all ?? []).filter((d) => d.isCompleted), [all]);

  const filtered = useMemo(() => {
    if (!all) return [];
    let items = all;
    if (activeGenre !== 'All') items = items.filter((d) => d.genres.includes(activeGenre));
    switch (sort) {
      case 'Latest':
        items = [...items].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));
        break;
      case 'Top Rated':
        items = [...items].sort((a, b) => b.rating - a.rating);
        break;
      case 'Completed':
        items = items.filter((d) => d.isCompleted);
        break;
      case 'Free':
        items = items.slice();
        break;
      default:
        items = [...items].sort((a, b) => b.popularity - a.popularity);
    }
    return items;
  }, [all, activeGenre, sort]);

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <Text variant="h2">Discover</Text>
        <Pressable onPress={() => router.push('/notifications')} hitSlop={8}>
          <Ionicons name="notifications-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      <Pressable onPress={() => router.push('/search')}>
        <View pointerEvents="none">
          <SearchBar value="" onChangeText={() => {}} editable={false} />
        </View>
      </Pressable>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {/* Suggestions */}
        <View style={styles.suggestBlock}>
          <Text variant="caption" muted style={{ marginBottom: spacing.sm, paddingHorizontal: spacing.lg }}>
            TRENDING SEARCHES
          </Text>
          <View style={styles.tagRow}>
            {SEARCH_SUGGESTIONS.filter((s) => s.type === 'trending').map((s, i) => (
              <Pressable key={s.id} onPress={() => router.push({ pathname: '/search', params: { q: s.label } })} style={styles.tag}>
                <Text variant="small" style={{ color: colors.brand, fontWeight: '700', marginRight: 6 }}>#{i + 1}</Text>
                <Text variant="caption">{s.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Genre grid */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Browse by genre" />
          <View style={styles.grid}>
            {GENRES.map((g) => (
              <Pressable
                key={g}
                onPress={() => setActiveGenre(g)}
                style={[styles.genreCard, activeGenre === g && styles.genreCardActive]}
              >
                <Image source={{ uri: posterFor(`genre-${g}`, 320, 200) }} style={StyleSheet.absoluteFill} contentFit="cover" />
                <LinearGradient colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0.75)']} style={StyleSheet.absoluteFill} />
                <Text variant="bodyBold" style={{ zIndex: 2, textAlign: 'center', color: colors.onMedia }}>{g}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Filters */}
        <View style={{ marginTop: spacing.xxl, marginBottom: spacing.md }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
            {(['All', ...GENRES] as const).map((g) => (
              <Chip key={g} label={g} active={activeGenre === g} onPress={() => setActiveGenre(g as Genre | 'All')} />
            ))}
          </ScrollView>
        </View>

        <View style={{ marginBottom: spacing.lg }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
            {SORTS.map((s) => (
              <Chip key={s} label={s} active={sort === s} onPress={() => setSort(s)} />
            ))}
          </ScrollView>
        </View>

        {/* Filtered grid */}
        <View style={styles.resultsGrid}>
          {filtered.map((d, i) => (
            <View key={d.id} style={{ marginRight: (i + 1) % GRID_COLUMNS === 0 ? 0 : GRID_GAP, marginBottom: GRID_GAP }}>
              <DramaCard drama={d} width={GRID_CARD_WIDTH} />
            </View>
          ))}
        </View>

        {/* Curated rows — derived locally from the dramas fetched above. */}
        {trending.length > 0 && (
          <View style={{ marginTop: spacing.xxxl }}>
            <SectionHeader title="Trending" />
            <Carousel data={trending} keyExtractor={(d) => d.id} renderItem={(d) => <DramaCard drama={d} />} />
          </View>
        )}
        {newReleases.length > 0 && (
          <View style={{ marginTop: spacing.xxl }}>
            <SectionHeader title="Latest releases" />
            <Carousel data={newReleases} keyExtractor={(d) => d.id} renderItem={(d) => <DramaCard drama={d} />} />
          </View>
        )}
        {popular.length > 0 && (
          <View style={{ marginTop: spacing.xxl }}>
            <SectionHeader title="Popular" />
            <Carousel data={popular} keyExtractor={(d) => d.id} renderItem={(d) => <DramaCard drama={d} />} />
          </View>
        )}
        {completedList.length > 0 && (
          <View style={{ marginTop: spacing.xxl }}>
            <SectionHeader title="Completed series" />
            <Carousel data={completedList} keyExtractor={(d) => d.id} renderItem={(d) => <DramaCard drama={d} />} />
          </View>
        )}
        {all === null && (
          <View style={{ paddingVertical: spacing.huge, alignItems: 'center' }}>
            <ActivityIndicator color={colors.brand} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

