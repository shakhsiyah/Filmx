import React, { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { DramaCard } from '@/components/drama/DramaCard';
import { ContinueWatchingCard } from '@/components/drama/ContinueWatchingCard';
import { Carousel } from '@/components/drama/Carousel';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import * as offline from '@/services/offline';
import { useAppStore } from '@/store/useAppStore';
import { getSession } from '@/services/auth';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletMyList } from '@/components/tablet/TabletMyList';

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
const TABS = ['Series', 'Saved', 'Downloads', 'Continue', 'History', 'Purchased'] as const;
type TabKey = typeof TABS[number];

function MyListScreen() {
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
  }), [colors]);
  // Subscribe to the live watch-progress map so Continue updates reactively —
  // same source as the Home screen's Continue Watching row.
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);

  const [loading, setLoading] = useState(true);
  const [dramasById, setDramasById] = useState<Record<string, Drama>>({});
  const [historyRows, setHistoryRows] = useState<viewing.WatchHistoryRow[]>([]);
  const [savedRows, setSavedRows] = useState<viewing.SavedEpisodeRow[]>([]);
  const [downloadEntries, setDownloadEntries] = useState<offline.OfflineEntry[]>([]);
  // Episode details for the saved rows, keyed by episodeId. Fetched per-drama.
  const [episodeById, setEpisodeById] = useState<Record<string, { number: number; title: string }>>({});
  // Full Episode objects for continue items — needed so ContinueWatchingCard
  // has the real videoUrl to pass into useVideoThumbnail.
  const [continueEpById, setContinueEpById] = useState<Record<string, import('@/data/types').Episode>>({});

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        // Downloads live in AsyncStorage — always load them first, independent
        // of any network call so the Downloads tab works in airplane mode.
        offline.listDownloads().then((d) => { if (!cancelled) setDownloadEntries(d); }).catch(() => {});
        try {
          // History + Saved are per-profile (Phase 2/3). If no profile has
          // been picked yet, show empty rather than mixing accounts.
          const [allDramas, hist, saved] = await Promise.all([
            content.listDramas({ limit: 200 }),
            activeProfileId ? viewing.listWatchHistory(activeProfileId, 50) : Promise.resolve([]),
            activeProfileId ? viewing.listSavedEpisodes(activeProfileId) : Promise.resolve([]),
          ]);
          if (cancelled) return;
          const dramasByIdMap = Object.fromEntries(allDramas.map((d) => [d.id, d]));
          setDramasById(dramasByIdMap);
          setHistoryRows(hist);
          setSavedRows(saved);

          // Backfill portrait URLs for downloaded dramas that aren't in the
          // bulk list (e.g. pre-dramaPortraitUrl downloads or dramas beyond
          // the limit:200 result). Fetch individually and patch AsyncStorage so
          // the card is visible next time the user is offline.
          const currentDownloads = await offline.listDownloads();
          if (!cancelled) setDownloadEntries(currentDownloads);
          const unresolvedDramaIds = Array.from(new Set(
            currentDownloads
              .filter((e) => !dramasByIdMap[e.dramaId])
              .map((e) => e.dramaId),
          ));
          if (unresolvedDramaIds.length > 0) {
            const fetched = await Promise.all(
              unresolvedDramaIds.map((id) => content.getDrama(id).catch(() => null)),
            );
            if (!cancelled) {
              const patchMap: Record<string, import('@/data/types').Drama> = {};
              for (const d of fetched) { if (d) patchMap[d.id] = d; }
              setDramasById((prev) => ({ ...prev, ...patchMap }));
              // Backfill portrait on the stored entry so it survives offline next time.
              for (const e of currentDownloads) {
                if (!e.dramaPortraitUrl && patchMap[e.dramaId]?.portraitUrl) {
                  void offline.patchDownloadPortrait(e.episodeId, patchMap[e.dramaId].portraitUrl);
                }
              }
            }
          }

          // Fetch episodes for each distinct drama in the saved list so we can
          // render episode numbers/titles — one listEpisodes call per drama.
          const savedDramaIds = Array.from(new Set(saved.map((r) => r.drama_id)));
          // Fetch full Episode objects for continue dramas so ContinueWatchingCard
          // gets the real videoUrl → useVideoThumbnail can generate a frame capture.
          const continueDramaIds = Array.from(new Set(
            Object.values(watchProgressMap)
              .filter((v) => !v.completed && v.progress > 0)
              .map((v) => v.dramaId),
          ));
          const allFetchIds = Array.from(new Set([...savedDramaIds, ...continueDramaIds]));
          if (allFetchIds.length > 0) {
            const lists = await Promise.all(allFetchIds.map((id) => content.listEpisodes(id).catch(() => [])));
            if (cancelled) return;
            const savedMap: Record<string, { number: number; title: string }> = {};
            const continueMap: Record<string, import('@/data/types').Episode> = {};
            for (const list of lists) {
              for (const ep of list) {
                savedMap[ep.id] = { number: ep.number, title: ep.title };
                continueMap[ep.id] = ep;
              }
            }
            setEpisodeById(savedMap);
            setContinueEpById(continueMap);
          } else {
            setEpisodeById({});
            setContinueEpById({});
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

  // Single grid renderer used for every tab so the card layout is identical
  // (9:16 poster via DramaCard). Optional caption + onPress let the
  // episode-level tabs (Saved / Continue / History) keep their per-episode
  // info without introducing a second card variant.
  type GridItem = { key: string; drama: Drama; caption?: string; captionColor?: string; onPress?: () => void };
  const renderCardGrid = (items: GridItem[]) => (
    <View style={styles.grid}>
      {items.map((it, i) => (
        <View
          key={it.key}
          style={{
            width: CARD_WIDTH,
            marginRight: (i + 1) % GRID_COLUMNS === 0 ? 0 : GRID_GAP,
            marginBottom: GRID_GAP,
          }}
        >
          <DramaCard drama={it.drama} width={CARD_WIDTH} onPress={it.onPress} />
          {it.caption ? (
            <Text
              variant="small"
              numberOfLines={1}
              style={{ marginTop: 6, color: it.captionColor ?? colors.textMuted }}
            >
              {it.caption}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );

  const gridFromDramas = (items: Drama[]): GridItem[] =>
    items.map((d) => ({ key: d.id, drama: d }));

  const gridFromSaved = (
    rows: viewing.SavedEpisodeRow[],
    dramasByIdMap: Record<string, Drama>,
    epMap: Record<string, { number: number; title: string }>,
  ): GridItem[] =>
    rows
      .map((r): GridItem | null => {
        const d = dramasByIdMap[r.drama_id];
        if (!d) return null;
        const ep = epMap[r.episode_id];
        return {
          key: r.episode_id,
          drama: d,
          caption: ep ? `Ep ${ep.number}` : 'Episode',
          onPress: () => {
            prepareForPlayback(d.id, r.episode_id);
            router.push({
              pathname: '/player',
              params: { dramaId: d.id, episodeNumber: String(ep?.number ?? 1) },
            });
          },
        };
      })
      .filter(Boolean) as GridItem[];

  const gridFromDownloads = (entries: offline.OfflineEntry[], dramasByIdMap: Record<string, Drama>): GridItem[] => {
    // Group episodes by drama, keeping the drama's most recent download order.
    const byDrama = new Map<string, offline.OfflineEntry[]>();
    for (const e of entries) {
      const list = byDrama.get(e.dramaId) ?? [];
      list.push(e);
      byDrama.set(e.dramaId, list);
    }
    const items: GridItem[] = [];
    for (const [dramaId, eps] of byDrama) {
      // Use fetched drama when online; fall back to a stub built from the
      // OfflineEntry so the Downloads tab stays visible in airplane mode.
      const portraitUrl = eps[0].dramaPortraitUrl ?? '';
      const d: Drama = dramasByIdMap[dramaId] ?? {
        id: dramaId,
        title: eps[0].dramaTitle,
        synopsis: '',
        genres: [],
        language: 'English',
        episodeCount: eps.length,
        totalDurationMin: 0,
        rating: 0,
        popularity: 0,
        portraitUrl,
        backdropUrl: portraitUrl,
        posterUrl: portraitUrl,
        releasedAt: '',
      } as unknown as Drama;
      const epNums = eps.map((e) => e.episodeNumber).sort((a, b) => a - b);
      const caption = epNums.length === 1
        ? `Ep ${epNums[0]} · Downloaded`
        : `${epNums.length} episodes downloaded`;
      items.push({ key: dramaId, drama: d, caption });
    }
    return items;
  };

  const gridFromHistory = (rows: viewing.WatchHistoryRow[]): GridItem[] =>
    rows
      .map((h): GridItem | null => {
        const d = dramasById[h.drama_id];
        if (!d) return null;
        const progress = h.duration_seconds > 0 ? h.progress_seconds / h.duration_seconds : 0;
        return {
          key: h.episode_id,
          drama: d,
          caption: h.completed ? `Ep ${h.episode_number} · Completed` : `Ep ${h.episode_number} · ${Math.round(progress * 100)}%`,
          captionColor: h.completed ? colors.success : undefined,
          onPress: () => {
            prepareForPlayback(d.id, h.episode_id);
            router.push({
              pathname: '/player',
              params: { dramaId: d.id, episodeNumber: String(h.episode_number) },
            });
          },
        };
      })
      .filter(Boolean) as GridItem[];

  const body = (() => {
    if (loading) {
      return <View style={styles.empty}><ActivityIndicator color={colors.brand} /></View>;
    }
    switch (tab) {
      case 'Series':
        return seriesDramas.length
          ? renderCardGrid(gridFromDramas(seriesDramas))
          : renderEmpty('Tap the bookmark on any trailer or drama to add it here.', 'bookmark-outline');
      case 'Saved':
        return savedRows.length
          ? renderCardGrid(gridFromSaved(savedRows, dramasById, episodeById))
          : renderEmpty('Tap the bookmark on any episode to save it here.', 'bookmark-outline');
      case 'Continue': {
        if (!continueItems.length) {
          return renderEmpty('Start watching and we will track your progress.', 'play-circle-outline');
        }
        const CARD_W = 140;
        const continueCards = continueItems
          .map((it) => {
            const drama = dramasById[it.dramaId];
            if (!drama) return null;
            const fetched = continueEpById[it.episodeId];
            const episode: import('@/data/types').Episode = fetched ?? {
              id: it.episodeId,
              dramaId: it.dramaId,
              number: it.episodeNumber,
              title: `Episode ${it.episodeNumber}`,
              synopsis: '',
              durationSec: 0,
              thumbnailUrl: drama.backdropUrl ?? drama.portraitUrl ?? '',
              videoUrl: undefined,
              posterUrl: drama.portraitUrl ?? '',
              access: 'free' as const,
              releasedAt: it.ts,
            };
            return { key: it.episodeId, drama, episode, progress: it.progress, progressSeconds: it.progressSeconds ?? 0 };
          })
          .filter(Boolean) as { key: string; drama: import('@/data/types').Drama; episode: import('@/data/types').Episode; progress: number; progressSeconds: number }[];
        return (
          <Carousel
            data={continueCards}
            keyExtractor={(c) => c.key}
            renderItem={(c) => (
              <ContinueWatchingCard
                drama={c.drama}
                episode={c.episode}
                progress={c.progress}
                progressSeconds={c.progressSeconds}
                width={CARD_W}
              />
            )}
          />
        );
      }
      case 'History':
        return historyRows.length
          ? renderCardGrid(gridFromHistory(historyRows))
          : renderEmpty('Your watch history will appear here.', 'time-outline');
      case 'Purchased':
        return purchasedDramas.length
          ? renderCardGrid(gridFromDramas(purchasedDramas))
          : renderEmpty('Episodes you unlock with coins will be here.', 'key-outline');
      case 'Downloads': {
        const dlItems = gridFromDownloads(downloadEntries, dramasById);
        return dlItems.length
          ? renderCardGrid(dlItems)
          : renderEmpty('Downloaded episodes will appear here for offline viewing.', 'cloud-download-outline');
      }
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

/**
 * Tablets (iPad + Android tablets) get their own layout; phones get the
 * original screen above, unchanged.
 */
export default function MyListScreenRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletMyList /> : <MyListScreen />;
}
