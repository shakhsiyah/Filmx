import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Share, Dimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Chip } from '@/components/ui/Chip';
import { Carousel } from '@/components/drama/Carousel';
import { DramaCard } from '@/components/drama/DramaCard';
import { EpisodeRow } from '@/components/drama/EpisodeRow';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletDramaDetails } from '@/components/tablet/TabletDramaDetails';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

function DramaDetailsScreen() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [episodeTab, setEpisodeTab] = useState<'episodes' | 'cast' | 'more'>('episodes');
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    center: { alignItems: 'center', justifyContent: 'center' },
    hero: { width: '100%', position: 'relative' },
    topBar: {
      paddingHorizontal: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: spacing.sm,
    },
    iconBtn: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: 'rgba(0,0,0,0.45)',
      alignItems: 'center', justifyContent: 'center',
    },
    heroBottom: {
      position: 'absolute',
      left: 0, right: 0, bottom: spacing.lg,
      paddingHorizontal: spacing.lg,
    },
    title: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8 },
    metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
    dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textDim, marginHorizontal: 8 },
    actionsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
    actionBtn: {
      width: 64,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.1)',
    },
    block: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    genreRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },
    genreTag: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.sm,
    },
    tabsRow: { flexDirection: 'row', paddingHorizontal: spacing.lg, marginBottom: spacing.lg, gap: spacing.xs },
    castRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    castAvatar: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: colors.surface },
    castBio: { marginTop: spacing.xs },
    detailRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
  }), [colors]);

  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [similar, setSimilar] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  // Downloads live in their own Zustand store so progress ticks only
  // re-render the subscribing EpisodeRow — the whole drama detail page
  // stays still while a download runs.
  const hydrateDownloads = useDownloadsStore((s) => s.hydrate);
  const startDownload = useDownloadsStore((s) => s.start);
  const removeDownload = useDownloadsStore((s) => s.remove);
  useEffect(() => { hydrateDownloads(); }, [hydrateDownloads]);

  const dramaIdForDownload = drama?.id ?? '';
  const dramaTitleForDownload = drama?.title ?? '';
  const handleToggleDownload = useCallback((ep: Episode) => {
    const state = useDownloadsStore.getState().states[ep.id];
    if (state === 'downloading') return;
    if (state === 'done') { removeDownload(ep.id); return; }
    startDownload({
      episode: ep,
      dramaId: dramaIdForDownload,
      dramaTitle: dramaTitleForDownload,
      // Pass the ordered episode list so smart-downloads can chain the
      // next undownloaded episode after this one finishes.
      siblings: episodes,
    });
  }, [dramaIdForDownload, dramaTitleForDownload, startDownload, removeDownload, episodes]);
  const handlePlayEpisode = useCallback((n: number) => {
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(dramaIdForDownload, target?.id);
    router.push({
      pathname: '/player',
      params: { dramaId: dramaIdForDownload, episodeNumber: String(n) },
    });
  }, [dramaIdForDownload, episodes]);
  const unlockedSet = useMemo(() => new Set(unlockedEpisodes), [unlockedEpisodes]);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let seeded = false;

    (async () => {
      setError(null);

      // --- Cache seed: drama + episodes from the shared player cache
      // (written below after a successful network refresh), then similar
      // dramas from the home-screen list cache. This path is what keeps
      // the Episodes tab populated in airplane mode and on cold-start
      // return visits.
      try {
        const rawPlayer = await AsyncStorage.getItem(`@filmx/player_${id}_v1`);
        if (rawPlayer && !cancelled) {
          const parsed = JSON.parse(rawPlayer) as { drama: Drama; episodes: Episode[] };
          if (parsed?.drama) {
            setDrama(parsed.drama);
            setEpisodes(parsed.episodes ?? []);
            setLoading(false);
            seeded = true;
          }
        }
      } catch {}

      try {
        const raw = await AsyncStorage.getItem('@filmx/home_dramas_v1');
        if (raw && !cancelled) {
          const all = JSON.parse(raw) as Drama[];
          const d = all.find((x) => x.id === id);
          if (d) {
            if (!seeded) {
              setDrama(d);
              setLoading(false);
              seeded = true;
            }
            setSimilar(
              all.filter((x) => x.id !== d.id && x.genres.some((g) => d.genres.includes(g))).slice(0, 10),
            );
          }
        }
      } catch {}

      // Fall back to a spinner only when we had no cached drama to show.
      if (!seeded) setLoading(true);

      // --- Background refresh: pull fresh drama, episodes, and similar list.
      try {
        const d = await content.getDrama(id);
        if (cancelled) return;
        if (!d) {
          if (!seeded) setError('Drama not found');
          setLoading(false);
          return;
        }
        setDrama(d);
        const [eps, all] = await Promise.all([
          content.listEpisodes(d.id),
          content.listDramas({ limit: 50 }),
        ]);
        if (cancelled) return;
        setEpisodes(eps);
        // Prime the player's cache so Play opens instantly without the black
        // loading state. The player reads this key first, then refreshes in
        // the background.
        AsyncStorage.setItem(
          `@filmx/player_${d.id}_v1`,
          JSON.stringify({ drama: d, episodes: eps }),
        ).catch(() => {});
        // Fire the global decoder warm-up so the hidden <Video> at the root
        // layout starts buffering episode 1. User doesn't even need to tap
        // Play yet — by the time they do, the first segments are cached.
        prepareForPlayback(d.id);
        setSimilar(all.filter((x) => x.id !== d.id && x.genres.some((g) => d.genres.includes(g))).slice(0, 10));
      } catch (e) {
        if (!cancelled && !seeded) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  const inFavorites = drama ? favorites.includes(drama.id) : false;
  const inWatchlist = drama ? watchlist.includes(drama.id) : false;

  if (loading) {
    // Black screen instead of a spinner — the cache read (from the home
    // screen's dramas list) resolves in a few ms and seeds the drama, so a
    // spinner would only ever flash briefly and look like an error.
    return <View style={styles.container} />;
  }

  if (!drama || error) {
    return (
      <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: spacing.lg }}>
        <Text variant="h3" align="center">{error ?? 'Drama not found'}</Text>
        <Button title="Go back" variant="outline" onPress={() => router.back()} style={{ marginTop: spacing.md }} />
      </SafeAreaView>
    );
  }

  const play = (episodeNumber?: number) => {
    const n = episodeNumber ?? 1;
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(drama.id, target?.id);
    router.push({
      pathname: '/player',
      params: { dramaId: drama.id, episodeNumber: String(n) },
    });
  };

  const share = () =>
    Share.share({ title: drama.title, message: `Watching "${drama.title}" on Origin Max. ${drama.tagline ?? ''}` });

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Cinematic hero */}
        <View style={[styles.hero, { height: SCREEN_HEIGHT * 0.65 }]}>
          <Image source={{ uri: drama.backdropUrl || drama.portraitUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient
            colors={['rgba(0,0,0,0.35)', 'transparent', 'rgba(0,0,0,0.9)', '#000']}
            locations={[0, 0.35, 0.82, 1]}
            style={StyleSheet.absoluteFill}
          />
          <SafeAreaView edges={['top']} style={styles.topBar}>
            <Pressable onPress={() => router.back()} hitSlop={10} style={styles.iconBtn}>
              <Ionicons name="chevron-back" size={22} color={colors.onMedia} />
            </Pressable>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable onPress={share} hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="share-social-outline" size={20} color={colors.onMedia} />
              </Pressable>
            </View>
          </SafeAreaView>

          <View style={styles.heroBottom}>
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md }}>
              {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
              {drama.isNew ? <Badge tone="default" label="New" /> : null}
              {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
              {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
            </View>
            <Text variant="display" style={[styles.title, { color: colors.onMedia }]}>{drama.title}</Text>
            {drama.tagline ? <Text variant="body" style={{ marginTop: 4, color: colors.onMediaMuted }}>{drama.tagline}</Text> : null}
            <View style={styles.metaRow}>
              <Ionicons name="star" size={12} color={colors.gold} />
              <Text variant="small" style={{ fontWeight: '700', marginLeft: 4, color: colors.onMedia }}>{drama.rating.toFixed(1)}</Text>
              <View style={styles.dot} />
              <Text variant="small" style={{ color: colors.onMediaMuted }}>{new Date(drama.releasedAt).getFullYear()}</Text>
              <View style={styles.dot} />
              <Text variant="small" style={{ color: colors.onMediaMuted }}>{episodes.length || drama.episodeCount} eps</Text>
              <View style={styles.dot} />
              <Text variant="small" style={{ color: colors.onMediaMuted }}>{drama.language}</Text>
            </View>

            <View style={styles.actionsRow}>
              <Button
                title="Play Now"
                icon="play"
                size="md"
                onPress={() => play()}
                style={{ flex: 1 }}
              />
              <Pressable onPress={() => toggleFavorite(drama.id)} style={styles.actionBtn}>
                <Ionicons name={inFavorites ? 'heart' : 'heart-outline'} size={20} color={inFavorites ? colors.brand : colors.onMedia} />
                <Text variant="small" style={{ marginTop: 2, color: inFavorites ? colors.brand : colors.onMedia }}>Favorite</Text>
              </Pressable>
              <Pressable onPress={() => toggleWatchlist(drama.id)} style={styles.actionBtn}>
                <Ionicons name={inWatchlist ? 'checkmark-circle' : 'add'} size={20} color={colors.onMedia} />
                <Text variant="small" style={{ marginTop: 2, color: colors.onMedia }}>{inWatchlist ? 'In List' : 'My List'}</Text>
              </Pressable>
              <Pressable onPress={share} style={styles.actionBtn}>
                <Ionicons name="share-social-outline" size={20} color={colors.onMedia} />
                <Text variant="small" style={{ marginTop: 2, color: colors.onMedia }}>Share</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.block}>
          <Text variant="body">{drama.synopsis}</Text>
          <View style={styles.genreRow}>
            {drama.genres.map((g) => (
              <View key={g} style={styles.genreTag}>
                <Text variant="small" muted>{g}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.tabsRow}>
          <Chip label={`Episodes (${episodes.length})`} active={episodeTab === 'episodes'} onPress={() => setEpisodeTab('episodes')} />
          <Chip label={`Cast (${drama.cast.length})`} active={episodeTab === 'cast'} onPress={() => setEpisodeTab('cast')} />
          <Chip label="Details" active={episodeTab === 'more'} onPress={() => setEpisodeTab('more')} />
        </View>

        {episodeTab === 'episodes' ? (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {episodes.slice(0, 20).map((ep) => (
              <EpisodeRow
                key={ep.id}
                episode={ep}
                isUnlocked={ep.access === 'free' || unlockedSet.has(ep.id)}
                isPlaying={false}
                onPress={() => handlePlayEpisode(ep.number)}
                onToggleDownload={() => handleToggleDownload(ep)}
              />
            ))}
            {episodes.length > 20 ? (
              <Button
                title={`Show all ${episodes.length} episodes`}
                variant="outline"
                onPress={() => play(1)}
                fullWidth
                style={{ marginTop: spacing.md }}
              />
            ) : null}
          </View>
        ) : null}

        {episodeTab === 'cast' ? (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            {drama.cast.map((c, i) => {
              const imageUri = c.headshotUrl || c.thumbnailUrl || c.avatarUrl;
              const subtitle = [c.role ? `as ${c.role}` : null, c.country]
                .filter(Boolean)
                .join(' · ');
              return (
                <View key={`${c.id || 'cast'}-${i}`} style={styles.castRow}>
                  {imageUri ? (
                    <Image source={{ uri: imageUri }} style={styles.castAvatar} />
                  ) : (
                    <View style={styles.castAvatar} />
                  )}
                  <View style={{ flex: 1 }}>
                    {c.name ? <Text variant="bodyBold">{c.name}</Text> : null}
                    {subtitle ? <Text variant="small" muted>{subtitle}</Text> : null}
                    {c.bio ? (
                      <Text variant="small" muted style={styles.castBio}>{c.bio}</Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {episodeTab === 'more' ? (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            <DetailRow styles={styles} label="Release date" value={new Date(drama.releasedAt).toLocaleDateString()} />
            <DetailRow styles={styles} label="Country" value={drama.countryOfOrigin ?? 'Unknown'} />
            <DetailRow styles={styles} label="Language" value={drama.language} />
            <DetailRow styles={styles} label="Total episodes" value={String(episodes.length || drama.episodeCount)} />
            <DetailRow styles={styles} label="Rating" value={`${drama.rating.toFixed(1)} / 10`} />
            <DetailRow styles={styles} label="Status" value={drama.isCompleted ? 'Completed' : 'Ongoing'} />
          </View>
        ) : null}

        {similar.length > 0 && (
          <View style={{ marginTop: spacing.xxl }}>
            <SectionHeader title="More like this" />
            <Carousel
              data={similar}
              keyExtractor={(d) => d.id}
              renderItem={(d) => <DramaCard drama={d} />}
            />
          </View>
        )}

        <View style={{ height: 120 }} />
      </ScrollView>
    </View>
  );
}

function DetailRow({ label, value, styles }: { label: string; value: string; styles: any }) {
  return (
    <View style={styles.detailRow}>
      <Text variant="caption" muted>{label}</Text>
      <Text variant="bodyBold">{value}</Text>
    </View>
  );
}

/**
 * Tablets (iPad + Android tablets) get a split-view layout; phones get the
 * original screen above, unchanged.
 */
export default function DramaDetailsRoute() {
  const isTablet = useIsTablet();
  const { id } = useLocalSearchParams<{ id: string }>();
  return isTablet ? <TabletDramaDetails id={id} /> : <DramaDetailsScreen />;
}
