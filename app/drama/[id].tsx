import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Share, Dimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EpisodeRow } from '@/components/drama/EpisodeRow';
import { Carousel } from '@/components/drama/Carousel';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletDramaDetails } from '@/components/tablet/TabletDramaDetails';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
// 3:4 portrait hero (width:height = 3:4 → height = width × 4/3) — matches
// the CMS cover artwork's native aspect. The title is overlaid at the bottom;
// everything else sits below in flow.
const HERO_HEIGHT = Math.round(SCREEN_WIDTH * (4 / 3));

// Semantic icon per genre — MaterialCommunityIcons has a wide icon set that
// matches real genre concepts (crown for historical, drama masks for drama,
// swords for action, etc.) which Ionicons can't provide.
// Keys are lower-cased for case-insensitive lookup.
const GENRE_ICONS: Record<string, string> = {
  historical: 'crown',
  romance: 'heart',
  mystery: 'magnify',
  action: 'sword-cross',
  drama: 'drama-masks',
  thriller: 'knife-military',
  fantasy: 'auto-fix',
  comedy: 'emoticon-happy-outline',
  crime: 'police-badge',
  horror: 'ghost',
  'sci-fi': 'rocket-launch',
  scifi: 'rocket-launch',
  'science fiction': 'rocket-launch',
  adventure: 'compass',
  documentary: 'video-outline',
  animation: 'palette',
  family: 'account-group',
  musical: 'music',
  music: 'music',
  war: 'shield-sword',
  western: 'horse',
  sport: 'soccer',
  sports: 'soccer',
  biography: 'account-tie',
  supernatural: 'ghost-outline',
  'martial arts': 'karate',
  teen: 'school-outline',
  medical: 'medical-bag',
  legal: 'scale-balance',
  political: 'bank',
  spy: 'incognito',
  kids: 'baby-face-outline',
  reality: 'television',
  variety: 'star-four-points',
};

function GenreIcon({ genre, color, size = 14 }: { genre: string; color: string; size?: number }) {
  const key = genre.trim().toLowerCase();
  const name = GENRE_ICONS[key] ?? 'bookmark-outline';
  return <MaterialCommunityIcons name={name as any} size={size} color={color} />;
}

type Tab = 'episodes' | 'details' | 'more';

function DramaDetailsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState<Tab>('episodes');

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
      paddingHorizontal: 5,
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
    playBtnWrap: {
      flex: 1,
      borderRadius: 50,
      overflow: 'hidden',
      // Amber glow underneath the pill
      shadowColor: colors.brand,
      shadowOpacity: 0.55,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 8,
    },
    playBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 15,
      gap: 8,
    },
    circleBtn: {
      width: 50, height: 50, borderRadius: 25,
      borderWidth: 1.5,
      borderColor: colors.brand,
      alignItems: 'center', justifyContent: 'center',
      // Soft amber glow around the ring
      shadowColor: colors.brand,
      shadowOpacity: 0.35,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },

    // ── Genre chips ───────────────────────────────────────────────
    genreRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
      marginBottom: spacing.xl,
    },
    genreChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1.2,
      borderColor: colors.brand,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 8,
      // Subtle amber glow
      shadowColor: colors.brand,
      shadowOpacity: 0.25,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 2,
    },

    // ── Tab bar ───────────────────────────────────────────────────
    tabBar: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: 'rgba(255,255,255,0.1)',
      marginBottom: spacing.md,
    },
    tabItem: {
      flex: 1,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    // Wrapper sized to text width — the underline below matches that width.
    tabInner: {
      alignItems: 'center',
    },
    tabUnderline: {
      marginTop: 8,
      height: 3,
      alignSelf: 'stretch',
      backgroundColor: colors.brand,
      borderRadius: 2,
      // Gold glow under the underline
      shadowColor: colors.brand,
      shadowOpacity: 0.75,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },

    // ── Details tab ───────────────────────────────────────────────
    detailRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      borderBottomWidth: 1,
      borderBottomColor: 'rgba(255,255,255,0.08)',
    },
  }), [colors]);

  // ── Data ─────────────────────────────────────────────────────────────────
  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [similar, setSimilar] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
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
    startDownload({ episode: ep, dramaId: dramaIdForDownload, dramaTitle: dramaTitleForDownload, siblings: episodes });
  }, [dramaIdForDownload, dramaTitleForDownload, startDownload, removeDownload, episodes]);

  const handlePlayEpisode = useCallback((n: number) => {
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(dramaIdForDownload, target?.id);
    router.push({ pathname: '/player', params: { dramaId: dramaIdForDownload, episodeNumber: String(n) } });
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
      } catch (e) {
        if (!cancelled && !seeded) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  if (loading) return <View style={styles.container} />;

  if (!drama || error) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: spacing.lg }]}>
        <Text variant="h3" align="center">{error ?? 'Drama not found'}</Text>
        <Button title="Go back" variant="outline" onPress={() => router.back()} style={{ marginTop: spacing.md }} />
      </View>
    );
  }

  const inFavorites = favorites.includes(drama.id);
  const inWatchlist = watchlist.includes(drama.id);

  const play = (episodeNumber?: number) => {
    const n = episodeNumber ?? 1;
    const target = episodes.find((e) => e.number === n);
    prepareForPlayback(drama.id, target?.id);
    router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: String(n) } });
  };

  const share = () =>
    Share.share({ title: drama.title, message: `Watching "${drama.title}" on Origin Max. ${drama.tagline ?? ''}` });

  const epCount = episodes.length || drama.episodeCount;
  const TABS: { key: Tab; label: string }[] = [
    { key: 'episodes', label: `Episodes (${epCount})` },
    { key: 'details', label: 'Details' },
    { key: 'more', label: 'More Like This' },
  ];

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false}>

        {/* Status-bar spacer — keeps the hero image from bleeding behind the
            iOS time/signal/battery indicators. */}
        <View style={{ height: insets.top, backgroundColor: '#000' }} />

        {/* ── HERO IMAGE ───────────────────────────────────────────── */}
        <View style={{ height: HERO_HEIGHT }}>
          <Image
            source={{ uri: drama.portraitUrl || drama.backdropUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          {/* Top fade for topbar readability + bottom fade to match bg */}
          <LinearGradient
            colors={['rgba(0,0,0,0.65)', 'transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.95)']}
            locations={[0, 0.2, 0.7, 1]}
            style={StyleSheet.absoluteFill}
          />

          {/* Top bar — status bar is now cleared by the spacer above, so only
              a small inner gap is needed. */}
          <View style={[styles.topBar, { paddingTop: spacing.sm }]}>
            <Pressable onPress={() => router.back()} hitSlop={10} style={styles.iconBtn}>
              <Ionicons name="chevron-back" size={22} color="#fff" />
            </Pressable>

            <View style={{ alignItems: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14, letterSpacing: 2 }}>
                ORIGIN MAX
              </Text>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 9, letterSpacing: 3, marginTop: 1 }}>
                ORIGINAL SERIES
              </Text>
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="tv-outline" size={20} color="#fff" />
              </Pressable>
              <Pressable onPress={share} hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="share-social-outline" size={20} color="#fff" />
              </Pressable>
            </View>
          </View>

          {/* Title area — overlaid at bottom of image, NOT pushing content below */}
          <View style={styles.heroTitleArea}>
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm, flexWrap: 'wrap' }}>
              {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
              {drama.isNew ? <Badge tone="default" label="New" /> : null}
              {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
              {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
            </View>
            <Text
              variant="display"
              style={{ color: '#fff', fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 12 }}
            >
              {drama.title}
            </Text>
            {drama.tagline ? (
              <Text variant="caption" style={{ color: 'rgba(255,255,255,0.65)', marginTop: 4 }}>
                {drama.tagline}
              </Text>
            ) : null}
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

        {/* ── ACTIONS ─────────────────────────────────────────────── */}
        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => play()}
            style={({ pressed }) => [styles.playBtnWrap, pressed && { opacity: 0.9 }]}
          >
            <LinearGradient
              colors={['#FFD970', '#F5B63A', '#D4941A']}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={styles.playBtn}
            >
              <Ionicons name="play" size={18} color="#000" />
              <Text style={{ color: '#000', fontWeight: '800', fontSize: 16 }}>Play Now</Text>
            </LinearGradient>
          </Pressable>

          <Pressable style={styles.circleBtn} onPress={() => toggleFavorite(drama.id)}>
            <Ionicons
              name={inFavorites ? 'heart' : 'heart-outline'}
              size={22}
              color={inFavorites ? colors.brand : '#fff'}
            />
          </Pressable>

          <Pressable style={styles.circleBtn} onPress={() => toggleWatchlist(drama.id)}>
            <Ionicons
              name={inWatchlist ? 'checkmark' : 'add'}
              size={24}
              color={inWatchlist ? colors.brand : '#fff'}
            />
          </Pressable>

          <Pressable
            style={styles.circleBtn}
            onPress={() => { const ep = episodes[0]; if (ep) handleToggleDownload(ep); }}
          >
            <Ionicons name="download-outline" size={22} color="#fff" />
          </Pressable>
        </View>

        {/* ── SYNOPSIS ─────────────────────────────────────────────── */}
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <Text variant="body" style={{ color: 'rgba(255,255,255,0.85)', lineHeight: 22 }}>
            {drama.synopsis}
          </Text>
        </View>

        {/* ── GENRE CHIPS ─────────────────────────────────────────── */}
        <View style={styles.genreRow}>
          {drama.genres.map((g) => (
            <View key={g} style={styles.genreChip}>
              <GenreIcon genre={g} color={colors.brand} />
              <Text variant="small" style={{ color: '#fff', fontWeight: '600' }}>
                {g}
              </Text>
            </View>
          ))}
        </View>

        {/* ── TAB BAR ─────────────────────────────────────────────── */}
        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab.key)}
              >
                <View style={styles.tabInner}>
                  <Text
                    variant="small"
                    style={{
                      fontWeight: isActive ? '800' : '500',
                      color: isActive ? colors.brand : 'rgba(255,255,255,0.45)',
                      fontSize: 13,
                      textShadowColor: isActive ? colors.brand : 'transparent',
                      textShadowRadius: isActive ? 10 : 0,
                    }}
                  >
                    {tab.label}
                  </Text>
                  {isActive ? <View style={styles.tabUnderline} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* ── TAB CONTENT ─────────────────────────────────────────── */}
        {activeTab === 'episodes' && (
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
        )}

        {activeTab === 'details' && (
          <View>
            <DetailRow styles={styles} label="Release date" value={new Date(drama.releasedAt).toLocaleDateString()} />
            <DetailRow styles={styles} label="Country" value={drama.countryOfOrigin ?? 'Unknown'} />
            <DetailRow styles={styles} label="Language" value={drama.language} />
            <DetailRow styles={styles} label="Episodes" value={String(epCount)} />
            <DetailRow styles={styles} label="Rating" value={`${drama.rating.toFixed(1)} / 10`} />
            <DetailRow styles={styles} label="Status" value={drama.isCompleted ? 'Completed' : 'Ongoing'} />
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
