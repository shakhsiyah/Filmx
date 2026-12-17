import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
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

// Four chips, driven by the heart (Favourites), the download button,
// in-player progress (Continue) and watch history. Everything else moved
// into the drama detail screen where the relevant action lives.
const TABS = ['Favourites', 'Downloaded', 'Continue', 'History'] as const;
type TabKey = typeof TABS[number];

// Deep link `filmx://mylist?tab=history` from the Quick Access widget
// opens this screen with the given tab pre-selected. Map of accepted
// param → canonical tab name, case-insensitive.
const TAB_FROM_PARAM: Record<string, TabKey> = {
  favourites: 'Favourites',
  favorites: 'Favourites',
  downloaded: 'Downloaded',
  continue: 'Continue',
  history: 'History',
};

function MyListScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab = (params.tab && TAB_FROM_PARAM[params.tab.toLowerCase()]) || 'Favourites';
  const [tab, setTab] = useState<TabKey>(initialTab);

  // Re-apply the deep-link tab when params change while the screen is
  // already mounted (e.g. user taps History on the Quick Access widget
  // while the Favourites tab is open — without this, the first mount wins
  // and subsequent taps would be no-ops).
  useEffect(() => {
    const t = params.tab ? TAB_FROM_PARAM[params.tab.toLowerCase()] : undefined;
    if (t) setTab(t);
  }, [params.tab]);
  const favorites = useAppStore((s) => s.favorites);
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
  // Episode number/title for saved-episode cards shown under Favourites.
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
          // History + saved episodes are per-profile (Phase 2/3). If no
          // profile has been picked yet, show empty rather than mixing
          // accounts. Saved episodes feed into the Favourites tab alongside
          // drama-level favourites.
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

          // One listEpisodes() per drama covers both Continue cards (need
          // full Episode for videoUrl → useVideoThumbnail) and saved-episode
          // cards shown under Favourites (need number + title).
          const savedDramaIds = Array.from(new Set(saved.map((r) => r.drama_id)));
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

  // Drama cards for the Favourites tab, in the order the user hearted them.
  const favoriteDramas = useMemo(() => {
    return favorites.map((id) => dramasById[id]).filter(Boolean) as Drama[];
  }, [favorites, dramasById]);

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

  const gridFromSavedEpisodes = (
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
          key: `ep-${r.episode_id}`,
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
      case 'Favourites': {
        // Dramas (hearted on detail) first, then individual favourited
        // episodes (hearted in the player). Same card layout, different key
        // prefix + caption so the two kinds don't collide.
        const items = [
          ...gridFromDramas(favoriteDramas),
          ...gridFromSavedEpisodes(savedRows, dramasById, episodeById),
        ];
        return items.length
          ? renderCardGrid(items)
          : renderEmpty('Tap the heart on any drama or episode to add it here.', 'heart-outline');
      }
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
      case 'Downloaded': {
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
