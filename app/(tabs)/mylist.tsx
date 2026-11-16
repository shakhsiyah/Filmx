import React, { useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { DramaCard } from '@/components/drama/DramaCard';
import { ContinueWatchingCard } from '@/components/drama/ContinueWatchingCard';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import {
  getContinueWatching,
  getDramaById,
  getEpisodesForDrama,
  getUnlockedDramas,
  getWatchHistoryEnriched,
} from '@/data';
import { useAppStore } from '@/store/useAppStore';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;

const TABS = ['Favorites', 'Watchlist', 'Continue', 'History', 'Purchased', 'Unlocked'] as const;
type TabKey = typeof TABS[number];

export default function MyListScreen() {
  const [tab, setTab] = useState<TabKey>('Favorites');
  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const continueWatching = getContinueWatching();
  const unlockedDramas = getUnlockedDramas();
  const watchHistory = getWatchHistoryEnriched();

  const favoriteDramas = useMemo(() => favorites.map(getDramaById).filter(Boolean) as any[], [favorites]);
  const watchlistDramas = useMemo(() => watchlist.map(getDramaById).filter(Boolean) as any[], [watchlist]);

  const renderEmpty = (label: string, icon: keyof typeof Ionicons.glyphMap) => (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={30} color={colors.textMuted} /></View>
      <Text variant="h3" style={{ marginTop: spacing.md }}>Nothing here yet</Text>
      <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>{label}</Text>
    </View>
  );

  const renderGrid = (items: any[]) => (
    <View style={styles.grid}>
      {items.map((d, i) => (
        <View key={d.id} style={{ marginRight: (i + 1) % GRID_COLUMNS === 0 ? 0 : GRID_GAP, marginBottom: GRID_GAP }}>
          <DramaCard drama={d} width={CARD_WIDTH} />
        </View>
      ))}
    </View>
  );

  const content = (() => {
    switch (tab) {
      case 'Favorites':
        return favoriteDramas.length ? renderGrid(favoriteDramas) : renderEmpty('Tap the heart on any drama to save it here.', 'heart-outline');
      case 'Watchlist':
        return watchlistDramas.length ? renderGrid(watchlistDramas) : renderEmpty('Build a watchlist of dramas to catch up on.', 'bookmark-outline');
      case 'Continue':
        return (
          <View style={{ paddingHorizontal: GRID_PADDING, gap: spacing.md }}>
            {continueWatching.length === 0 ? renderEmpty('Start watching and we will track your progress.', 'play-circle-outline') : continueWatching.map((c) => (
              <View key={c.episodeId} style={{ flexDirection: 'row', gap: spacing.md }}>
                <ContinueWatchingCard drama={c.drama} episode={c.episode} progress={c.progress} width={180} />
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <Text variant="bodyBold" numberOfLines={1}>{c.drama.title}</Text>
                  <Text variant="small" muted>Episode {c.episode.number}</Text>
                  <Text variant="small" muted style={{ marginTop: 4 }}>{Math.round(c.progress * 100)}% watched</Text>
                </View>
              </View>
            ))}
          </View>
        );
      case 'History':
        return (
          <View style={{ paddingHorizontal: GRID_PADDING }}>
            {watchHistory.length === 0 ? renderEmpty('Your watch history will appear here.', 'time-outline') : watchHistory.map((h) => (
              <Pressable key={h.episodeId} onPress={() => router.push({ pathname: '/drama/[id]', params: { id: h.drama.id } })} style={styles.historyRow}>
                <Image source={{ uri: h.drama.posterUrl }} style={styles.historyThumb} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold" numberOfLines={1}>{h.drama.title}</Text>
                  <Text variant="small" muted>Ep {h.episode.number} · {new Date(h.watchedAt).toLocaleDateString()}</Text>
                  <Text variant="small" style={{ color: h.completed ? colors.success : colors.textMuted, marginTop: 2 }}>
                    {h.completed ? 'Completed' : 'In progress'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
            ))}
          </View>
        );
      case 'Purchased':
        return (
          <View style={{ paddingHorizontal: GRID_PADDING }}>
            {unlockedEpisodes.length === 0 ? renderEmpty('Episodes you unlock with coins will be here.', 'key-outline') : unlockedEpisodes.map((epId) => {
              const [dramaId] = epId.split('-ep-');
              const drama = getDramaById(dramaId);
              const episode = drama && getEpisodesForDrama(drama.id).find((e) => e.id === epId);
              if (!drama || !episode) return null;
              return (
                <Pressable key={epId} onPress={() => router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: String(episode.number) } })} style={styles.historyRow}>
                  <Image source={{ uri: episode.thumbnailUrl }} style={styles.historyThumb} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyBold" numberOfLines={1}>{drama.title}</Text>
                    <Text variant="small" muted>Ep {episode.number} · {episode.title.replace(`Ep ${episode.number} · `, '')}</Text>
                  </View>
                  <View style={{ backgroundColor: 'rgba(34,197,94,0.14)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm }}>
                    <Text variant="small" style={{ color: colors.success, fontWeight: '700' }}>Unlocked</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        );
      case 'Unlocked':
        return unlockedDramas.length ? renderGrid(unlockedDramas) : renderEmpty('Fully unlocked dramas (via VIP or bundles) will be here.', 'ribbon-outline');
    }
  })();

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <Text variant="h2">My List</Text>
        <Pressable onPress={() => router.push('/search')} hitSlop={8}>
          <Ionicons name="search" size={22} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
        {TABS.map((t) => (
          <Chip key={t} label={t} active={tab === t} onPress={() => setTab(t)} />
        ))}
      </ScrollView>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: 140 }}>
        {content}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  tabsRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: GRID_PADDING },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.huge,
    paddingHorizontal: spacing.xl,
  },
  emptyIcon: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.border,
  },
  historyRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  historyThumb: {
    width: 76, height: 48, borderRadius: radius.sm, backgroundColor: colors.surface,
  },
});
