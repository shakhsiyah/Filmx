import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Share, Dimensions, Modal } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import Video from 'react-native-video';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EpisodeRow } from '@/components/drama/EpisodeRow';
import { SupportCreatorPrompt } from '@/components/drama/SupportCreatorPrompt';
import { Carousel } from '@/components/drama/Carousel';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { GoldPlayButton, GoldCircleButton, GoldChip, GoldTabs, GOLD } from '@/components/ui/GoldButtons';
import { spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { TipCreatorSheet } from '@/components/drama/TipCreatorSheet';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletDramaDetails } from '@/components/tablet/TabletDramaDetails';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = Math.round(SCREEN_WIDTH * (4 / 3));

// Ionicons name per genre — Ionicons is fully loaded at startup so it never
// throws on first render the way a lazily-loaded font can.
const GENRE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  historical:         'diamond-outline',
  romance:            'heart-outline',
  mystery:            'search-outline',
  action:             'flash-outline',
  drama:              'film-outline',
  thriller:           'warning-outline',
  fantasy:            'sparkles-outline',
  comedy:             'happy-outline',
  crime:              'shield-outline',
  horror:             'skull-outline',
  'sci-fi':           'rocket-outline',
  scifi:              'rocket-outline',
  'science fiction':  'rocket-outline',
  adventure:          'compass-outline',
  documentary:        'videocam-outline',
  animation:          'color-palette-outline',
  family:             'people-outline',
  musical:            'musical-notes-outline',
  music:              'musical-notes-outline',
  war:                'shield-half-outline',
  western:            'sunny-outline',
  sport:              'football-outline',
  sports:             'football-outline',
  biography:          'person-outline',
  supernatural:       'eye-outline',
  'martial arts':     'barbell-outline',
  teen:               'school-outline',
  medical:            'medkit-outline',
  legal:              'briefcase-outline',
  political:          'business-outline',
  spy:                'glasses-outline',
  kids:               'balloon-outline',
  reality:            'tv-outline',
  variety:            'grid-outline',
  suspense:           'alert-circle-outline',
  redemption:         'refresh-outline',
};

function GenreIcon({ genre, color, size = 14 }: { genre: string; color: string; size?: number }) {
  const name = GENRE_ICONS[genre.trim().toLowerCase()] ?? 'bookmark-outline';
  return <Ionicons name={name} size={size} color={color} />;
}

type Tab = 'episodes' | 'trailer' | 'more';

function DramaDetailsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { id, autoplay, episodeId, episodeNumber } = useLocalSearchParams<{
    id: string;
    autoplay?: string;
    episodeId?: string;
    episodeNumber?: string;
  }>();
  const [activeTab, setActiveTab] = useState<Tab>('episodes');
  // Auto-forward to player when the route carries ?autoplay=1 (used by the
  // Continue Watching widget tap). The drama detail screen stays mounted
  // in the nav stack, so the back button inside the player returns here
  // instead of jumping all the way to Home.
  // Key-based dedup: stores the last autoplay trigger so a new widget tap
  // for a different episode (or same episode) re-fires even if the component
  // stays mounted. A boolean ref would permanently block re-fires.
  const autoplayedKeyRef = useRef('');
  useEffect(() => {
    if (autoplay !== '1' || !id) return;
    const key = `${id}|${episodeId ?? ''}|${episodeNumber ?? ''}`;
    if (autoplayedKeyRef.current === key) return;
    autoplayedKeyRef.current = key;
    router.push({
      pathname: '/player',
      params: {
        dramaId: id,
        ...(episodeId ? { episodeId } : {}),
        ...(episodeNumber ? { episodeNumber } : {}),
      },
    });
  }, [autoplay, id, episodeId, episodeNumber]);
  // Modal trailer-player: null = closed, otherwise the index of the trailer
  // being played from the Trailer tab's thumbnail grid.
  const [playingTrailer, setPlayingTrailer] = useState<number | null>(null);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },

    // ── Hero ──────────────────────────────────────────────────────
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
    },
    iconBtn: {
      width: 38, height: 38, borderRadius: 19,
      backgroundColor: 'rgba(0,0,0,0.5)',
      alignItems: 'center', justifyContent: 'center',
    },
    heroTitleArea: {
      position: 'absolute',
      left: 0, right: 0, bottom: 0,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
    },

    // ── Meta row ──────────────────────────────────────────────────
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexWrap: 'wrap',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      gap: 4,
    },
    metaDivider: {
      width: 1,
      height: 13,
      backgroundColor: 'rgba(255,255,255,0.25)',
      marginHorizontal: 6,
    },
    hdBadge: {
      borderWidth: 1.5,
      borderColor: colors.gold,
      borderRadius: 3,
      // Asymmetric horizontal padding (total still 10) — compensates for the
      // trailing letter-spacing after "D" so "HD" sits visually centred.
      paddingLeft: 6,
      paddingRight: 4,
      paddingVertical: 1,
    },

    // ── Actions ───────────────────────────────────────────────────
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
      marginTop: spacing.sm,
      marginBottom: spacing.lg,
    },
    // Genre chips row — horizontal ScrollView content container.
    genreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    },

    // Tab bar is rendered by <GoldTabs />.

  }), [colors]);

  // ── Data ─────────────────────────────────────────────────────────────────
  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [similar, setSimilar] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const favorites = useAppStore((s) => s.favorites);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const [tipOpen, setTipOpen] = useState(false);
  const hydrateDownloads = useDownloadsStore((s) => s.hydrate);
  const startDownload = useDownloadsStore((s) => s.start);
  const removeDownload = useDownloadsStore((s) => s.remove);
  const downloadStates = useDownloadsStore((s) => s.states);
  useEffect(() => { hydrateDownloads(); }, [hydrateDownloads]);

  const dramaIdForDownload = drama?.id ?? '';
  const dramaTitleForDownload = drama?.title ?? '';

  const handleToggleDownload = useCallback((ep: Episode) => {
    const state = useDownloadsStore.getState().states[ep.id];
    if (state === 'downloading') return;
    if (state === 'done') { removeDownload(ep.id); return; }
    startDownload({ episode: ep, dramaId: dramaIdForDownload, dramaTitle: dramaTitleForDownload, dramaPortraitUrl: drama?.portraitUrl, siblings: episodes });
  }, [dramaIdForDownload, dramaTitleForDownload, startDownload, removeDownload, episodes]);

  const handleDownloadAll = useCallback(() => {
    const states = useDownloadsStore.getState().states;
    const first = episodes.find((ep) => states[ep.id] !== 'done' && states[ep.id] !== 'downloading');
    if (!first) return;
    startDownload({
      episode: first,
      dramaId: dramaIdForDownload,
      dramaTitle: dramaTitleForDownload,
      dramaPortraitUrl: drama?.portraitUrl,
      siblings: episodes,
      forceChain: true,
    });
  }, [dramaIdForDownload, dramaTitleForDownload, drama, startDownload, episodes]);

  const handlePlayEpisode = useCallback((n: number) => {
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(dramaIdForDownload, target?.id);
    router.push({ pathname: '/player', params: { dramaId: dramaIdForDownload, episodeNumber: String(n) } });
  }, [dramaIdForDownload, episodes]);

  const unlockedSet = useMemo(() => new Set(unlockedEpisodes), [unlockedEpisodes]);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);

  // Set to true once the initial API load for the current id completes.
  // Used by useFocusEffect below to skip the very first focus (which is already
  // covered by the initial useEffect load) and avoid a double fetch.
  const initialLoadDoneRef = useRef(false);

  useEffect(() => {
    if (!id) return;
    initialLoadDoneRef.current = false;
    let cancelled = false;
    let seeded = false;
    (async () => {
      setError(null);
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
            if (!seeded) { setDrama(d); setLoading(false); seeded = true; }
            setSimilar(all.filter((x) => x.id !== d.id && x.genres.some((g) => d.genres.includes(g))).slice(0, 10));
          }
        }
      } catch {}
      if (!seeded) setLoading(true);
      try {
        const d = await content.getDrama(id);
        if (cancelled) return;
        if (!d) { if (!seeded) setError('Drama not found'); setLoading(false); return; }
        setDrama(d);
        const [eps, all] = await Promise.all([content.listEpisodes(d.id), content.listDramas({ limit: 50 })]);
        if (cancelled) return;
        setEpisodes(eps);
        AsyncStorage.setItem(`@filmx/player_${d.id}_v1`, JSON.stringify({ drama: d, episodes: eps })).catch(() => {});
        prepareForPlayback(d.id);
        setSimilar(all.filter((x) => x.id !== d.id && x.genres.some((g) => d.genres.includes(g))).slice(0, 10));
        initialLoadDoneRef.current = true;
      } catch (e) {
        if (!cancelled && !seeded) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  // Silent background re-fetch when the screen regains focus (e.g. user returns
  // from CMS after updating artwork or trailer thumbnail). Skips the first focus
  // since the useEffect above already handles the initial load.
  useFocusEffect(useCallback(() => {
    if (!id || !initialLoadDoneRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const d = await content.getDrama(id);
        if (cancelled || !d) return;
        setDrama(d);
        const eps = await content.listEpisodes(d.id);
        if (cancelled) return;
        setEpisodes(eps);
        AsyncStorage.setItem(`@filmx/player_${d.id}_v1`, JSON.stringify({ drama: d, episodes: eps })).catch(() => {});
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [id]));

  if (loading) return <View style={styles.container} />;

  if (!drama || error) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: spacing.lg }]}>
        <Text variant="h3" align="center">{error ?? 'Drama not found'}</Text>
        <Button title="Go back" variant="outline" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')} style={{ marginTop: spacing.md }} />
      </View>
    );
  }

  const inFavorites = favorites.includes(drama.id);

  const play = (episodeNumber?: number) => {
    const n = episodeNumber ?? 1;
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(drama.id, target?.id);
    router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: String(n) } });
  };

  const share = () =>
    Share.share({ title: drama.title, message: `Watching "${drama.title}" on Origin Max. ${drama.tagline ?? ''}` });

  const epCount = episodes.length || drama.episodeCount;
  // Resolved list of trailers — prefer the CMS array, fall back to the legacy
  // single `trailerUrl`. Plain const (not useMemo) because this lives below
  // early-return guards; adding a hook here would break Rules of Hooks.
  const trailerList: Array<{ url: string; label?: string; thumbnailUrl?: string }> =
    drama.trailers && drama.trailers.length > 0
      ? drama.trailers
      : drama.trailerUrl
        ? [{ url: drama.trailerUrl }]
        : [];
  const TABS: { key: Tab; label: string }[] = [
    { key: 'episodes', label: `Episodes (${epCount})` },
    ...(trailerList.length > 0 ? [{ key: 'trailer' as Tab, label: 'Trailer' }] : []),
    { key: 'more', label: 'More Like This' },
  ];

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false}>

        {/* Status-bar spacer — keeps the hero image from bleeding behind the
            iOS time/signal/battery indicators. */}
        <View style={{ height: insets.top, backgroundColor: '#000' }} />

        {/* ── HERO IMAGE ───────────────────────────────────────────── */}
        <View style={{ width: SCREEN_WIDTH, aspectRatio: 3 / 4 }}>
          <Image
            source={{ uri: drama.portraitUrl || drama.backdropUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
          />
          {/* Top bar — back button on the left, AirPlay + share on the right.
              ORIGIN MAX / ORIGINAL SERIES wordmark intentionally omitted so
              the cover artwork reads cleanly. */}
          <View style={[styles.topBar, { paddingTop: spacing.sm }]}>
            <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')} hitSlop={10} style={styles.iconBtn}>
              <Ionicons name="chevron-back" size={22} color="#fff" />
            </Pressable>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="tv-outline" size={20} color="#fff" />
              </Pressable>
              <Pressable onPress={share} hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="share-social-outline" size={20} color="#fff" />
              </Pressable>
            </View>
          </View>

          {/* Badges only — drama title and tagline intentionally hidden so the
              cover artwork isn't obscured by text. */}
          <View style={styles.heroTitleArea}>
            <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
              {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
              {drama.isNew ? <Badge tone="default" label="New" /> : null}
              {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
              {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
            </View>
          </View>
        </View>

        {/* ── META ROW (below image, in document flow) ─────────────── */}
        <View style={styles.metaRow}>
          <Ionicons name="star" size={13} color={colors.gold} />
          <Text variant="small" style={{ fontWeight: '700', color: '#fff', marginLeft: 3 }}>
            {drama.rating.toFixed(1)}
          </Text>
          <View style={styles.metaDivider} />
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)' }}>
            {new Date(drama.releasedAt).getFullYear()}
          </Text>
          <View style={styles.metaDivider} />
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)' }}>
            {epCount} Episodes
          </Text>
          <View style={styles.metaDivider} />
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)' }}>
            {drama.language}
          </Text>
          <View style={styles.metaDivider} />
          <View style={styles.hdBadge}>
            <Text style={{ color: colors.gold, fontSize: 10, fontWeight: '700', letterSpacing: 1 }}>HD</Text>
          </View>
        </View>

        {/* ── ACTIONS (premium gold) ──────────────────────────────── */}
        <View style={styles.actionsRow}>
          <View style={{ flex: 1 }}>
            <GoldPlayButton label="Play Now" onPress={() => play()} />
          </View>
          <GoldCircleButton
            icon={inFavorites ? 'heart' : 'heart-outline'}
            iconColor={inFavorites ? GOLD.champagne : GOLD.whiteIcon}
            onPress={() => toggleFavorite(drama.id, {
              title: drama.title,
              posterUrl: drama.portraitUrl || drama.posterUrl,
            })}
            accessibilityLabel="Favorite"
          />
          <GoldCircleButton
            icon="logo-usd"
            onPress={() => setTipOpen(true)}
            accessibilityLabel="Tip creator"
          />
        </View>

        {/* ── SYNOPSIS ─────────────────────────────────────────────── */}
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <Text variant="body" style={{ color: 'rgba(255,255,255,0.85)', lineHeight: 22 }}>
            {drama.synopsis}
          </Text>
        </View>

        {/* ── GENRE CHIPS (horizontal scroll, premium gold) ───────── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.genreRow}
          style={{ marginBottom: spacing.xl }}
        >
          {[...new Set(drama.genres)].map((g) => (
            <GoldChip
              key={g}
              label={g}
              renderIcon={(color, size) => <GenreIcon genre={g} color={color} size={size} />}
            />
          ))}
        </ScrollView>

        {/* ── TAB BAR (premium gold) ──────────────────────────────── */}
        <View style={{ marginBottom: spacing.md }}>
          <GoldTabs tabs={TABS} activeKey={activeTab} onChange={setActiveTab} />
        </View>

        {/* ── TAB CONTENT ─────────────────────────────────────────── */}
        {activeTab === 'episodes' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {episodes.length > 0 && (() => {
              const doneCount = episodes.filter((ep) => downloadStates[ep.id] === 'done').length;
              const inProgress = episodes.some((ep) => downloadStates[ep.id] === 'downloading');
              const allDone = doneCount === episodes.length;
              return (
                <Pressable
                  onPress={allDone || inProgress ? undefined : handleDownloadAll}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                    paddingVertical: spacing.sm,
                    marginBottom: spacing.sm,
                    opacity: (allDone || inProgress) ? 0.5 : pressed ? 0.75 : 1,
                  })}
                >
                  <Ionicons
                    name={allDone ? 'checkmark-circle' : inProgress ? 'hourglass-outline' : 'download-outline'}
                    size={18}
                    color={GOLD.champagne}
                  />
                  <Text variant="caption" style={{ color: GOLD.champagne, fontWeight: '700' }}>
                    {allDone
                      ? 'All Episodes Downloaded'
                      : inProgress
                      ? `Downloading… (${doneCount}/${episodes.length})`
                      : doneCount > 0
                      ? `Download Remaining (${episodes.length - doneCount})`
                      : `Download All Episodes (${episodes.length})`}
                  </Text>
                </Pressable>
              );
            })()}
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
            {/* Ambient creator-tip prompt. Second-strongest moment (after
                finishing the last episode) is seeing the full episode list
                — the viewer has committed to the series. */}
            <SupportCreatorPrompt drama={drama} variant="inline" />
          </View>
        )}

        {activeTab === 'trailer' && trailerList.length > 0 && (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            {trailerList.map((t, i) => (
              <Pressable
                key={`${t.url}-${i}`}
                onPress={() => setPlayingTrailer(i)}
                style={({ pressed }) => [
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View
                  style={{
                    width: 90,
                    aspectRatio: 9 / 16,
                    backgroundColor: '#000',
                    borderRadius: 8,
                    overflow: 'hidden',
                  }}
                >
                  <Image
                    source={{ uri: t.thumbnailUrl || drama.backdropUrl || drama.portraitUrl }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                  />
                  <LinearGradient
                    colors={['rgba(0,0,0,0.15)', 'rgba(0,0,0,0.55)']}
                    style={StyleSheet.absoluteFill}
                  />
                  <View
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      marginLeft: -16,
                      marginTop: -16,
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      backgroundColor: 'rgba(0,0,0,0.6)',
                      borderWidth: 1,
                      borderColor: GOLD.champagne,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="play" size={16} color={GOLD.champagne} />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold" style={{ color: '#fff' }}>
                    {`Trailer ${i + 1}`}
                  </Text>
                  {t.label ? (
                    <Text variant="small" muted style={{ marginTop: 2 }} numberOfLines={1}>
                      {t.label}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        )}

        {activeTab === 'more' && (
          similar.length > 0 ? (
            <Carousel
              data={similar}
              keyExtractor={(d) => d.id}
              renderItem={(d) => <DramaCard drama={d} />}
            />
          ) : (
            <View style={{ padding: spacing.xl, alignItems: 'center' }}>
              <Text variant="body" muted>No similar dramas found.</Text>
            </View>
          )
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Full-screen trailer-player modal — opened by tapping a trailer
          thumbnail in the Trailer tab. Keeps the user inside the drama detail
          screen while watching. */}
      <Modal
        visible={playingTrailer !== null}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setPlayingTrailer(null)}
      >
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          {playingTrailer !== null && trailerList[playingTrailer] ? (
            <Video
              source={{ uri: trailerList[playingTrailer].url }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              controls
              paused={false}
              ignoreSilentSwitch="ignore"
              onEnd={() => setPlayingTrailer(null)}
            />
          ) : null}
          <SafeAreaView
            edges={['top']}
            style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
            pointerEvents="box-none"
          >
            <Pressable
              onPress={() => setPlayingTrailer(null)}
              hitSlop={12}
              style={{
                margin: spacing.md,
                width: 38,
                height: 38,
                borderRadius: 19,
                backgroundColor: 'rgba(0,0,0,0.55)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={22} color="#fff" />
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>

      <TipCreatorSheet
        visible={tipOpen}
        drama={drama}
        onClose={() => setTipOpen(false)}
      />
    </View>
  );
}

export default function DramaDetailsRoute() {
  const isTablet = useIsTablet();
  const { id } = useLocalSearchParams<{ id: string }>();
  // Drama detail is a media-first screen — force dark chrome regardless of
  // the user's system light/dark preference so the white-on-image overlays
  // and content below the hero stay readable.
  return (
    <ForceDarkTheme>
      {isTablet ? <TabletDramaDetails id={id} /> : <DramaDetailsScreen />}
    </ForceDarkTheme>
  );
}
