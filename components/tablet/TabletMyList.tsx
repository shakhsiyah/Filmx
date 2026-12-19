import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import { useVideoThumbnail } from '@/hooks/useVideoThumbnail';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import * as offline from '@/services/offline';
import { useAppStore } from '@/store/useAppStore';
import { tablet } from './tokens';
import { useTabletFrame, openDrama, playDrama } from './TabletParts';

const TABS = ['Favourites', 'Downloaded', 'Continue', 'History'] as const;
type TabKey = typeof TABS[number];

const TAB_FROM_PARAM: Record<string, TabKey> = {
  favourites: 'Favourites',
  favorites: 'Favourites',
  downloaded: 'Downloaded',
  continue: 'Continue',
  history: 'History',
};

type Item = {
  key: string;
  drama: Drama;
  caption: string;
  progress?: number;
  episodeNumber?: number;
  episodeId?: string;
  videoUrl?: string;
  progressSeconds?: number;
};

const EMPTY: Record<TabKey, string> = {
  Favourites: 'Tap the heart on any drama or episode to add it here.',
  Downloaded: 'Downloaded episodes will appear here for offline viewing.',
  Continue: 'Start watching and we will track your progress.',
  History: 'Your watch history will appear here.',
};

/**
 * Tablet My List: the list on the left, the selected drama on the right.
 * Same five tabs and the same data sources as the phone screen.
 */
export function TabletMyList() {
  const { colors } = useTheme();
  const { topInset } = useTabletFrame();
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab = (params.tab && TAB_FROM_PARAM[params.tab.toLowerCase()]) || 'Favourites';
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    const t = params.tab ? TAB_FROM_PARAM[params.tab.toLowerCase()] : undefined;
    if (t) setTab(t);
  }, [params.tab]);

  const favorites = useAppStore((s) => s.favorites);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const watchlist = useAppStore((s) => s.watchlist);

  const [loading, setLoading] = useState(true);
  const [dramasById, setDramasById] = useState<Record<string, Drama>>({});
  const [historyRows, setHistoryRows] = useState<viewing.WatchHistoryRow[]>([]);
  const [downloadEntries, setDownloadEntries] = useState<offline.OfflineEntry[]>([]);
  const [continueEpMap, setContinueEpMap] = useState<Record<string, Episode>>({});

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        offline.listDownloads().then((d) => { if (!cancelled) setDownloadEntries(d); }).catch(() => {});
        try {
          const [allDramas, hist] = await Promise.all([
            content.listDramas({ limit: 200 }),
            activeProfileId ? viewing.listWatchHistory(activeProfileId, 50) : Promise.resolve([]),
          ]);
          if (cancelled) return;
          setDramasById(Object.fromEntries(allDramas.map((d) => [d.id, d])));
          setHistoryRows(hist);
          // Fetch episodes for continue-watching items to get videoUrl for thumbnail generation.
          const continueIds = [...new Set(Object.values(watchProgressMap).map((v) => v.dramaId))];
          if (continueIds.length > 0) {
            Promise.all(continueIds.map((id) => content.listEpisodes(id).catch(() => [] as Episode[])))
              .then((lists) => {
                if (cancelled) return;
                const map: Record<string, Episode> = {};
                for (const list of lists) for (const ep of list) map[ep.id] = ep;
                setContinueEpMap(map);
              })
              .catch(() => {});
          }
        } catch (e) {
          if (__DEV__) console.warn('Tablet MyList load failed', e);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
    }, [activeProfileId]),
  );

  const items = useMemo<Item[]>(() => {
    switch (tab) {
      case 'Favourites':
        return favorites
          .map((id) => dramasById[id])
          .filter(Boolean)
          .map((d) => ({ key: d.id, drama: d, caption: `${d.episodeCount} episodes` }));
      case 'Downloaded': {
        const byDrama = new Map<string, offline.OfflineEntry[]>();
        for (const e of downloadEntries) {
          const list = byDrama.get(e.dramaId) ?? [];
          list.push(e);
          byDrama.set(e.dramaId, list);
        }
        return Array.from(byDrama.entries()).map(([dramaId, eps]) => {
          const portraitUrl = eps[0].dramaPortraitUrl ?? '';
          const d: Drama = dramasById[dramaId] ?? {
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
          const count = eps.length;
          return { key: dramaId, drama: d, caption: count === 1 ? `Ep ${eps[0].episodeNumber} · Downloaded` : `${count} episodes downloaded` };
        });
      }
      case 'Continue':
        return Object.entries(watchProgressMap)
          .filter(([, v]) => !v.completed && v.progress > 0)
          .sort((a, b) => b[1].ts.localeCompare(a[1].ts))
          .map(([episodeId, v]): Item | null => {
            const d = dramasById[v.dramaId];
            if (!d) return null;
            const ep = continueEpMap[episodeId];
            return {
              key: episodeId,
              drama: d,
              caption: `Ep ${v.episodeNumber} of ${d.episodeCount} · ${Math.round(v.progress * 100)}%`,
              progress: v.progress,
              episodeNumber: v.episodeNumber,
              episodeId,
              videoUrl: typeof ep?.videoUrl === 'string' ? ep.videoUrl : undefined,
              progressSeconds: v.progressSeconds ?? 0,
            };
          })
          .filter(Boolean) as Item[];
      case 'History':
        return historyRows
          .map((h): Item | null => {
            const d = dramasById[h.drama_id];
            if (!d) return null;
            const progress = h.duration_seconds > 0 ? h.progress_seconds / h.duration_seconds : 0;
            return {
              key: h.episode_id,
              drama: d,
              caption: h.completed ? `Ep ${h.episode_number} · Completed` : `Ep ${h.episode_number} · ${Math.round(progress * 100)}%`,
              progress: h.completed ? undefined : progress,
              episodeNumber: h.episode_number,
              episodeId: h.episode_id,
            };
          })
          .filter(Boolean) as Item[];
    }
  }, [tab, favorites, dramasById, downloadEntries, watchProgressMap, historyRows, continueEpMap]);

  // Keep a valid selection: default to the first row of the current tab.
  useEffect(() => {
    if (!items.some((i) => i.key === selectedKey)) setSelectedKey(items[0]?.key ?? null);
  }, [items, selectedKey]);

  const selected = items.find((i) => i.key === selectedKey) ?? null;

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      {/* List pane */}
      <View style={[styles.listPane, { borderRightColor: colors.border, paddingTop: topInset + spacing.xl }]}>
        <Text variant="h1" style={{ marginBottom: spacing.lg }}>My List</Text>
        <View style={[styles.segment, { backgroundColor: colors.surface }]}>
          {TABS.map((t) => {
            const on = tab === t;
            return (
              <Pressable
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(t)}
                style={[styles.segmentBtn, { backgroundColor: on ? colors.brand : 'transparent' }]}
              >
                <Text variant="caption" style={{ fontWeight: '700', color: on ? colors.textInverse : colors.textMuted }}>{t}</Text>
              </Pressable>
            );
          })}
        </View>

        {loading ? (
          <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.huge }} />
        ) : items.length === 0 ? (
          <Text variant="body" muted align="center" style={{ marginTop: spacing.huge, paddingHorizontal: spacing.lg }}>{EMPTY[tab]}</Text>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 4, paddingBottom: spacing.massive }}>
            {items.map((it) => (
              <ItemRow
                key={it.key}
                item={it}
                selected={it.key === selectedKey}
                onPress={() => setSelectedKey(it.key)}
              />
            ))}
          </ScrollView>
        )}
      </View>

      {/* Detail pane */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.xxl, paddingTop: topInset + spacing.xl }}>
        {selected ? (
          <SelectedDetail
            item={selected}
            inWatchlist={watchlist.includes(selected.drama.id)}
            onToggleWatchlist={() => toggleWatchlist(selected.drama.id)}
          />
        ) : (
          <View style={{ alignItems: 'center', marginTop: spacing.massive }}>
            <Ionicons name="heart-outline" size={40} color={colors.textMuted} />
            <Text variant="h3" style={{ marginTop: spacing.md }}>Nothing selected</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function ItemRow({ item, selected, onPress }: { item: Item; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const generatedThumb = useVideoThumbnail(item.videoUrl, item.episodeId ?? item.key, item.progressSeconds ?? 0);
  const thumbUri = generatedThumb || item.drama.posterUrl || item.drama.portraitUrl || item.drama.backdropUrl;
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.row,
        { backgroundColor: selected ? colors.surfaceAlt : 'transparent', borderColor: selected ? 'rgba(245,182,58,0.45)' : 'transparent' },
      ]}
    >
      <View style={[styles.thumbPortrait, { backgroundColor: colors.surface }]}>
        <Image source={{ uri: thumbUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        {item.progress !== undefined ? (
          <View style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${Math.round(item.progress * 100)}%`, backgroundColor: colors.brand }} />
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyBold" numberOfLines={1}>{item.drama.title}</Text>
        <Text variant="small" muted numberOfLines={1} style={{ marginTop: 4 }}>{item.caption}</Text>
      </View>
    </Pressable>
  );
}

function SelectedDetail({ item, inWatchlist, onToggleWatchlist }: { item: Item; inWatchlist: boolean; onToggleWatchlist: () => void }) {
  const { colors } = useTheme();
  const d = item.drama;
  const resume = item.episodeNumber !== undefined;
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ aspectRatio: 16 / 9, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surface }}>
        <Image source={{ uri: d.backdropUrl || d.portraitUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
        <View style={{ position: 'absolute', left: spacing.xl, right: spacing.xl, bottom: spacing.lg }}>
          {resume ? <Text variant="overline" style={{ color: colors.brand }}>Continue watching</Text> : null}
          <Text variant="h2" numberOfLines={2} style={{ color: colors.onMedia, marginTop: 4 }}>{d.title}</Text>
        </View>
      </View>

      {item.progress !== undefined ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border }}>
            <View style={{ height: 4, borderRadius: 2, width: `${Math.round(item.progress * 100)}%`, backgroundColor: colors.brand }} />
          </View>
          <Text variant="caption" muted>{item.caption}</Text>
        </View>
      ) : (
        <Text variant="caption" muted>{`${d.genres.slice(0, 3).join(' · ')}  ·  ${d.episodeCount} episodes`}</Text>
      )}

      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => playDrama(d.id, item.episodeNumber ?? 1, item.episodeId)}
          style={[styles.primary, { backgroundColor: colors.brand }]}
        >
          <Ionicons name="play" size={16} color={colors.textInverse} />
          <Text variant="bodyBold" style={{ color: colors.textInverse }}>{resume ? `Resume Ep ${item.episodeNumber}` : 'Play'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => openDrama(d.id)} style={[styles.primary, { backgroundColor: colors.surfaceAlt }]}>
          <Text variant="bodyBold">View details</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={inWatchlist ? 'Remove from My List' : 'Add to My List'}
          onPress={onToggleWatchlist}
          style={[styles.square, { backgroundColor: colors.surfaceAlt }]}
        >
          <Ionicons name={inWatchlist ? 'bookmark' : 'bookmark-outline'} size={20} color={inWatchlist ? colors.brand : colors.text} />
        </Pressable>
      </View>

      {d.synopsis ? <Text variant="body" muted>{d.synopsis}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  listPane: {
    width: tablet.listPaneWidth,
    paddingHorizontal: spacing.xl,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  segment: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 4, borderRadius: radius.lg, marginBottom: spacing.lg },
  segmentBtn: { height: 34, paddingHorizontal: 14, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: 10, borderRadius: radius.lg, borderWidth: 1 },
  thumb: { width: 104, height: 62, borderRadius: radius.md, overflow: 'hidden' },
  thumbPortrait: { width: 62, height: 110, borderRadius: radius.md, overflow: 'hidden' },
  primary: { flex: 1, height: 48, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  square: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
