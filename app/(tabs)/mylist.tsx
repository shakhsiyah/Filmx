import React, { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import { useAppStore } from '@/store/useAppStore';
import { getSession } from '@/services/auth';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_PADDING = 16;
const GRID_GAP = 10;
const GRID_COLUMNS = 3;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;

// 'Series' = dramas the user bookmarked (watchlist). Separate from
// 'Saved' because Saved is episode-level (TikTok-style save on individual
// clips) while Series is drama-level (Netflix-style "add to my list").
// Defaults to 'Series' so a bookmark tap in Discover shows up immediately
// when the user opens this tab.
const TABS = ['Series', 'Saved', 'Continue', 'History', 'Purchased'] as const;
type TabKey = typeof TABS[number];

export default function MyListScreen() {
  const { colors } = useTheme();
  const [tab, setTab] = useState<TabKey>('Series');
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const watchlist = useAppStore((s) => s.watchlist);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    tabsScroll: { flexGrow: 0, flexShrink: 0 },
    tabsRow: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      flexDirection: 'row',
    },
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
  }), [colors]);
  // Subscribe to the live watch-progress map so Continue updates reactively —
  // same source as the Home screen's Continue Watching row.
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);

  const [loading, setLoading] = useState(true);
  const [dramasById, setDramasById] = useState<Record<string, Drama>>({});
  const [historyRows, setHistoryRows] = useState<viewing.WatchHistoryRow[]>([]);
  const [savedRows, setSavedRows] = useState<viewing.SavedEpisodeRow[]>([]);
  // Episode details for the saved rows, keyed by episodeId. Fetched per-drama.
  const [episodeById, setEpisodeById] = useState<Record<string, { number: number; title: string }>>({});

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        try {
          // History + Saved are per-profile (Phase 2/3). If no profile has
          // been picked yet, show empty rather than mixing accounts.
          const [allDramas, hist, saved] = await Promise.all([
            content.listDramas({ limit: 200 }),
            activeProfileId ? viewing.listWatchHistory(activeProfileId, 50) : Promise.resolve([]),
            activeProfileId ? viewing.listSavedEpisodes(activeProfileId) : Promise.resolve([]),
          ]);
          if (cancelled) return;
          setDramasById(Object.fromEntries(allDramas.map((d) => [d.id, d])));
          setHistoryRows(hist);
          setSavedRows(saved);

          // Fetch episodes for each distinct drama in the saved list so we can
          // render episode numbers/titles — one listEpisodes call per drama.
          const dramaIds = Array.from(new Set(saved.map((r) => r.drama_id)));
          if (dramaIds.length > 0) {
            const lists = await Promise.all(dramaIds.map((id) => content.listEpisodes(id).catch(() => [])));
            if (cancelled) return;
            const map: Record<string, { number: number; title: string }> = {};
            for (const list of lists) for (const ep of list) map[ep.id] = { number: ep.number, title: ep.title };
            setEpisodeById(map);
          } else {
            setEpisodeById({});
          }
        } catch (e) {
          if (__DEV__) console.warn('MyList load failed', e);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
    }, [activeProfileId]),
  );

  // Reactively derive Continue items from the store — matches Home exactly, so
  // progress updates while watching show up here without a refetch.
  const continueItems = useMemo(() => {
    return Object.entries(watchProgressMap)
      .filter(([, v]) => !v.completed && v.progress > 0)
      .sort((a, b) => b[1].ts.localeCompare(a[1].ts))
      .map(([episodeId, v]) => ({ episodeId, ...v }));
  }, [watchProgressMap]);

  // Drama cards for the Series tab, in the order the user bookmarked them.
  // Falls back silently when a drama id is in watchlist but hasn't been
  // fetched into dramasById yet.
  const seriesDramas = useMemo(() => {
    return watchlist.map((id) => dramasById[id]).filter(Boolean) as Drama[];
  }, [watchlist, dramasById]);

  const purchasedDramas = useMemo(() => {
    // Group unlocked episodes by drama and surface the drama cards.
    const dramaIds = new Set<string>();
    for (const epId of unlockedEpisodes) {
      // Episode IDs may be formatted like `dr_xxx-ep-N` (mock) or opaque UUID (Payload).
      // When they're opaque we can't infer the drama without a lookup — skip gracefully.
      const [maybeDramaId] = epId.split('-ep-');
      if (maybeDramaId && dramasById[maybeDramaId]) dramaIds.add(maybeDramaId);
    }
    return Array.from(dramaIds).map((id) => dramasById[id]).filter(Boolean) as Drama[];
  }, [unlockedEpisodes, dramasById]);

  const renderEmpty = (label: string, icon: keyof typeof Ionicons.glyphMap) => (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={30} color={colors.textMuted} /></View>
      <Text variant="h3" style={{ marginTop: spacing.md }}>Nothing here yet</Text>
      <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>{label}</Text>
    </View>
  );

  const renderGrid = (items: Drama[]) => (
    <View style={styles.grid}>
      {items.map((d, i) => (
        <View key={d.id} style={{ marginRight: (i + 1) % GRID_COLUMNS === 0 ? 0 : GRID_GAP, marginBottom: GRID_GAP }}>
          <DramaCard drama={d} width={CARD_WIDTH} />
        </View>
      ))}
    </View>
  );

  const renderSavedEpisodes = (
    rows: viewing.SavedEpisodeRow[],
    dramasByIdMap: Record<string, Drama>,
    epMap: Record<string, { number: number; title: string }>,
  ) => (
    <View style={{ paddingHorizontal: GRID_PADDING }}>
      {rows.map((r) => {
        const d = dramasByIdMap[r.drama_id];
        if (!d) return null;
        const ep = epMap[r.episode_id];
        return (
          <Pressable
            key={r.episode_id}
            onPress={() =>
              router.push({
                pathname: '/player',
                params: { dramaId: d.id, episodeNumber: String(ep?.number ?? 1) },
              })
            }
            style={styles.historyRow}
          >
            <Image source={{ uri: d.posterUrl }} style={styles.historyThumb} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyBold" numberOfLines={1}>{d.title}</Text>
              <Text variant="small" muted>
                {ep ? `Ep ${ep.number}${ep.title ? ` · ${ep.title}` : ''}` : 'Episode'}
              </Text>
              <Text variant="small" muted style={{ marginTop: 2 }}>
                Saved {new Date(r.created_at).toLocaleDateString()}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );

  const renderContinueItems = (
    items: { episodeId: string; dramaId: string; episodeNumber: number; progress: number; ts: string }[],
    dramasByIdMap: Record<string, Drama>,
  ) => (
    <View style={{ paddingHorizontal: GRID_PADDING }}>
      {items.map((it) => {
        const d = dramasByIdMap[it.dramaId];
        if (!d) return null;
        return (
          <Pressable
            key={it.episodeId}
            onPress={() =>
              router.push({
                pathname: '/player',
                params: { dramaId: d.id, episodeNumber: String(it.episodeNumber) },
              })
            }
            style={styles.historyRow}
          >
            <Image source={{ uri: d.posterUrl }} style={styles.historyThumb} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyBold" numberOfLines={1}>{d.title}</Text>
              <Text variant="small" muted>Ep {it.episodeNumber} · {new Date(it.ts).toLocaleDateString()}</Text>
              <Text variant="small" muted style={{ marginTop: 2 }}>{Math.round(it.progress * 100)}% watched</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );

  const renderRows = (rows: viewing.WatchHistoryRow[], completedBadge: boolean) => (
    <View style={{ paddingHorizontal: GRID_PADDING }}>
      {rows.map((h) => {
        const d = dramasById[h.drama_id];
        if (!d) return null;
        const progress = h.duration_seconds > 0 ? h.progress_seconds / h.duration_seconds : 0;
        return (
          <Pressable
            key={h.episode_id}
            onPress={() => router.push({ pathname: '/player', params: { dramaId: d.id, episodeNumber: String(h.episode_number) } })}
            style={styles.historyRow}
          >
            <Image source={{ uri: d.posterUrl }} style={styles.historyThumb} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyBold" numberOfLines={1}>{d.title}</Text>
              <Text variant="small" muted>Ep {h.episode_number} · {new Date(h.last_watched_at).toLocaleDateString()}</Text>
              {completedBadge ? (
                <Text variant="small" style={{ color: h.completed ? colors.success : colors.textMuted, marginTop: 2 }}>
                  {h.completed ? 'Completed' : `${Math.round(progress * 100)}% watched`}
                </Text>
              ) : (
                <Text variant="small" muted style={{ marginTop: 2 }}>{Math.round(progress * 100)}% watched</Text>
              )}
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );

  const body = (() => {
    if (loading) {
      return <View style={styles.empty}><ActivityIndicator color={colors.brand} /></View>;
    }
    switch (tab) {
      case 'Series':
        return seriesDramas.length
          ? renderGrid(seriesDramas)
          : renderEmpty('Tap the bookmark on any trailer or drama to add it here.', 'bookmark-outline');
      case 'Saved':
        return savedRows.length
          ? renderSavedEpisodes(savedRows, dramasById, episodeById)
          : renderEmpty('Tap the bookmark on any episode to save it here.', 'bookmark-outline');
      case 'Continue':
        return continueItems.length
          ? renderContinueItems(continueItems, dramasById)
          : renderEmpty('Start watching and we will track your progress.', 'play-circle-outline');
      case 'History':
        return historyRows.length ? renderRows(historyRows, true) : renderEmpty('Your watch history will appear here.', 'time-outline');
      case 'Purchased':
        return purchasedDramas.length ? renderGrid(purchasedDramas) : renderEmpty('Episodes you unlock with coins will be here.', 'key-outline');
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsRow}
      >
        {TABS.map((t) => (
          <Chip key={t} label={t} active={tab === t} onPress={() => setTab(t)} />
        ))}
      </ScrollView>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: 140 }}>
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

