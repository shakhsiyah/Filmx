import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Share, Modal } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import Video from 'react-native-video';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { GoldPlayButton, GoldCircleButton, GoldChip, GoldTabs, GOLD } from '@/components/ui/GoldButtons';
import { spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { isTVDevice } from '@/utils/isTV';
import { TipCreatorSheet } from '@/components/drama/TipCreatorSheet';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import { PosterGrid, playDrama } from './TabletParts';
import { EpisodeRow } from '@/components/drama/EpisodeRow';
import { SupportCreatorPrompt } from '@/components/drama/SupportCreatorPrompt';

type Tab = 'episodes' | 'trailer' | 'more';

// Semantic icon per genre — matches the phone drama detail screen.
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

function GenreIcon({ genre, color, size = 16 }: { genre: string; color: string; size?: number }) {
  const key = genre.trim().toLowerCase();
  const name = GENRE_ICONS[key] ?? 'bookmark-outline';
  return <MaterialCommunityIcons name={name as any} size={size} color={color} />;
}

/** Same cache-then-refresh loading as the phone details screen. */
function useDramaDetails(id: string | undefined) {
  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [similar, setSimilar] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let seeded = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(`@filmx/player_${id}_v1`);
        if (raw && !cancelled) {
          const parsed = JSON.parse(raw) as { drama: Drama; episodes: Episode[] };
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
      try {
        const d = await content.getDrama(id);
        if (cancelled) return;
        if (!d) { if (!seeded) setError('Drama not found'); return; }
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

  return { drama, episodes, similar, loading, error };
}

/**
 * Tablet drama details. Landscape: hero column on the left, scrollable content
 * column on the right. Portrait: hero on top, content stacked below. Mirrors
 * the phone detail screen's gold-accented design (gradient play button, gold
 * underline on active tab, genre chips with Material icons).
 */
export function TabletDramaDetails({ id }: { id: string | undefined }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, isLandscape } = useDeviceLayout();
  const { drama, episodes, similar, loading, error } = useDramaDetails(id);
  const [tab, setTab] = useState<Tab>('episodes');
  // Modal trailer-player — index into trailerList, or null = closed.
  const [playingTrailer, setPlayingTrailer] = useState<number | null>(null);

  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);

  const [tipOpen, setTipOpen] = useState(false);
  const startDownload = useDownloadsStore((s) => s.start);
  const removeDownload = useDownloadsStore((s) => s.remove);
  const hydrateDownloads = useDownloadsStore((s) => s.hydrate);
  useEffect(() => { hydrateDownloads(); }, [hydrateDownloads]);

  const unlockedSet = useMemo(() => new Set(unlockedEpisodes), [unlockedEpisodes]);
  const lastWatched = useMemo(() => {
    if (!drama) return undefined;
    return Object.values(watchProgressMap)
      .filter((v) => v.dramaId === drama.id)
      .sort((a, b) => b.ts.localeCompare(a.ts))[0];
  }, [drama, watchProgressMap]);

  const styles = useMemo(() => StyleSheet.create({
    back: {
      position: 'absolute',
      width: 44, height: 44, borderRadius: 22,
      alignItems: 'center', justifyContent: 'center',
      zIndex: 2,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    topRight: {
      position: 'absolute',
      flexDirection: 'row',
      gap: spacing.sm,
      zIndex: 2,
    },
    iconBtn: {
      width: 44, height: 44, borderRadius: 22,
      alignItems: 'center', justifyContent: 'center',
    },
    heroTitleArea: {
      position: 'absolute',
      left: 0, right: 0, bottom: 0,
      paddingHorizontal: spacing.xxxl,
      paddingBottom: spacing.xxxl,
    },

    // Meta row (⭐ | year | eps | lang | HD)
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: spacing.lg,
    },
    metaDivider: {
      width: 1, height: 14,
      backgroundColor: 'rgba(255,255,255,0.25)',
      marginHorizontal: 8,
    },
    hdBadge: {
      borderWidth: 1.5,
      borderColor: colors.gold,
      borderRadius: 3,
      // Asymmetric horizontal padding (total still 12) — compensates for the
      // trailing letter-spacing after "D" so "HD" sits visually centred.
      paddingLeft: 7,
      paddingRight: 5,
      paddingVertical: 1,
    },

    // Actions row — buttons are the reusable GoldPlayButton / GoldCircleButton.
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginBottom: spacing.xl,
    },

    // Genre chips row — horizontal ScrollView content container.
    genreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },

    // Tab bar is rendered by <GoldTabs />.
  }), [colors]);

  if (loading && !drama) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (!drama || error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <Text variant="h3">{error ?? 'Drama not found'}</Text>
        <Button title="Go back" variant="outline" onPress={() => router.back()} style={{ marginTop: spacing.md }} />
      </View>
    );
  }

  const inFavorites = favorites.includes(drama.id);
  const inWatchlist = watchlist.includes(drama.id);
  const share = () => Share.share({ title: drama.title, message: `Watching "${drama.title}" on Origin Max. ${drama.tagline ?? ''}` });
  const resumeNumber = lastWatched && !lastWatched.completed ? lastWatched.episodeNumber : 1;
  const play = (n: number) => playDrama(drama.id, n, episodes.find((e) => e.number === n)?.id);

  const handleDownloadFirst = () => {
    const ep = episodes[0];
    if (!ep) return;
    const state = useDownloadsStore.getState().states[ep.id];
    if (state === 'downloading') return;
    if (state === 'done') { removeDownload(ep.id); return; }
    startDownload({ episode: ep, dramaId: drama.id, dramaTitle: drama.title, siblings: episodes });
  };

  // Landscape: hero is the left column, capped at 560 so it leaves room for
  // the scrollable body on the right.
  // Portrait: hero is a smaller centred poster (capped so it doesn't swallow
  // the entire viewport) with the body scrolling below it.
  const leftWidth = isLandscape
    ? Math.min(560, Math.round(width * 0.44))
    : Math.min(460, Math.round(width * 0.55));
  const rightWidth = (isLandscape ? width - leftWidth : width) - spacing.xxxl * 2 - insets.right;
  // 3:4 portrait hero (height = width × 4/3) — matches the phone drama detail
  // and the CMS cover artwork's native aspect, so the same single
  // `portraitUrl` fits mobile, tablet portrait AND tablet landscape without
  // cropping or a second upload.
  const heroHeight = Math.round(leftWidth * (4 / 3));
  const epCount = episodes.length || drama.episodeCount;

  const handleToggleDownload = (ep: Episode) => {
    const state = useDownloadsStore.getState().states[ep.id];
    if (state === 'downloading') return;
    if (state === 'done') { removeDownload(ep.id); return; }
    startDownload({ episode: ep, dramaId: drama.id, dramaTitle: drama.title, siblings: episodes });
  };

  // Resolved trailer list — prefer the CMS `trailers` array, fall back to
  // the legacy single `trailerUrl`. Tab is hidden when empty.
  const trailerList: Array<{ url: string; label?: string }> =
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

  // ── HERO ───────────────────────────────────────────────────────────────
  const hero = (
    <ForceDarkTheme>
      <View style={{ width: leftWidth }}>
        {/* Status-bar spacer — keeps the cover image from bleeding behind the
            iPadOS time / wifi / battery indicators. */}
        <View style={{ height: insets.top, backgroundColor: '#000' }} />
        <View style={{ width: leftWidth, height: heroHeight, backgroundColor: '#000' }}>
          <Image
            source={{ uri: drama.portraitUrl || drama.backdropUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />

          {/* Back button — sits near the top of the hero (status bar is
              already cleared by the spacer above). */}
          <Pressable
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={[styles.back, { top: spacing.sm, left: insets.left + spacing.xl }]}
          >
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </Pressable>

          {/* Top-right AirPlay + share. Hidden on tvOS — AirPlay only
              makes sense when casting TO a TV, and tvOS has no share sheet
              (RN's Share.share calls NativeActionSheetManager which is
              undefined → crashes on press). */}
          {!isTVDevice() && (
            <View style={[styles.topRight, { top: spacing.sm, right: spacing.xl }]}>
              <Pressable hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="tv-outline" size={22} color="#fff" />
              </Pressable>
              <Pressable onPress={share} hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="share-social-outline" size={22} color="#fff" />
              </Pressable>
            </View>
          )}

          {/* Badges only — drama title and tagline intentionally hidden so the
              cover artwork reads cleanly. */}
          <View style={styles.heroTitleArea}>
            <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
              {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
              {drama.isNew ? <Badge tone="default" label="New" /> : null}
              {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
              {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
            </View>
          </View>
        </View>
      </View>
    </ForceDarkTheme>
  );

  // ── BODY (meta + actions + synopsis + genres + tabs + content) ──────────
  const body = (
    <View style={{ padding: spacing.xxxl, paddingTop: (isLandscape ? insets.top : 0) + spacing.xxl, paddingBottom: spacing.massive }}>

      {/* Meta row */}
      <View style={styles.metaRow}>
        <Ionicons name="star" size={14} color={colors.gold} />
        <Text variant="body" style={{ fontWeight: '700', color: '#fff', marginLeft: 3 }}>
          {drama.rating.toFixed(1)}
        </Text>
        <View style={styles.metaDivider} />
        <Text variant="body" style={{ color: 'rgba(255,255,255,0.7)' }}>
          {new Date(drama.releasedAt).getFullYear()}
        </Text>
        <View style={styles.metaDivider} />
        <Text variant="body" style={{ color: 'rgba(255,255,255,0.7)' }}>
          {epCount} Episodes
        </Text>
        <View style={styles.metaDivider} />
        <Text variant="body" style={{ color: 'rgba(255,255,255,0.7)' }}>
          {drama.language}
        </Text>
        <View style={styles.metaDivider} />
        <View style={styles.hdBadge}>
          <Text style={{ color: colors.gold, fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>HD</Text>
        </View>
      </View>

      {/* Actions (premium gold) */}
      <View style={styles.actionsRow}>
        <GoldPlayButton
          label={resumeNumber > 1 ? `Resume Ep ${resumeNumber}` : 'Play Now'}
          onPress={() => play(resumeNumber)}
          height={58}
        />
        <GoldCircleButton
          icon={inFavorites ? 'heart' : 'heart-outline'}
          iconColor={inFavorites ? GOLD.champagne : GOLD.whiteIcon}
          iconSize={24}
          size={54}
          onPress={() => toggleFavorite(drama.id, {
            title: drama.title,
            posterUrl: drama.portraitUrl || drama.posterUrl,
          })}
          accessibilityLabel="Favorite"
        />
        <GoldCircleButton
          icon="logo-usd"
          iconSize={22}
          size={54}
          onPress={() => setTipOpen(true)}
          accessibilityLabel="Tip creator"
        />
      </View>

      <TipCreatorSheet
        visible={tipOpen}
        drama={drama}
        onClose={() => setTipOpen(false)}
      />

      {/* Synopsis */}
      {drama.synopsis ? (
        <Text variant="body" style={{ color: 'rgba(255,255,255,0.85)', lineHeight: 24, marginBottom: spacing.xl }}>
          {drama.synopsis}
        </Text>
      ) : null}

      {/* Genre chips — horizontal scroll, premium gold */}
      {drama.genres.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.genreRow}
          style={{ marginBottom: spacing.xxl }}
        >
          {drama.genres.map((g) => (
            <GoldChip
              key={g}
              label={g}
              height={42}
              renderIcon={(color, size) => <GenreIcon genre={g} color={color} size={size + 2} />}
            />
          ))}
        </ScrollView>
      ) : null}

      {/* Tab bar (premium gold) */}
      <View style={{ marginBottom: spacing.xl }}>
        <GoldTabs tabs={TABS} activeKey={tab} onChange={setTab} fontSize={15} />
      </View>

      {/* Tab content */}
      {tab === 'episodes' ? (
        <View>
          {episodes.map((ep) => (
            <EpisodeRow
              key={ep.id}
              episode={ep}
              isUnlocked={ep.access === 'free' || unlockedSet.has(ep.id) || (ep.access === 'vip' && vipActive)}
              isPlaying={ep.number === resumeNumber && resumeNumber > 1}
              onPress={() => play(ep.number)}
              onToggleDownload={() => handleToggleDownload(ep)}
            />
          ))}
          <SupportCreatorPrompt drama={drama} variant="inline" />
        </View>
      ) : null}

      {tab === 'trailer' && trailerList.length > 0 ? (
        <View style={{ gap: spacing.md }}>
          {trailerList.map((t, i) => (
            <Pressable
              key={`${t.url}-${i}`}
              onPress={() => setPlayingTrailer(i)}
              style={({ pressed }) => [
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.lg,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <View
                style={{
                  width: 110,
                  aspectRatio: 9 / 16,
                  backgroundColor: '#000',
                  borderRadius: 10,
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
                    marginLeft: -18,
                    marginTop: -18,
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: 'rgba(0,0,0,0.6)',
                    borderWidth: 1,
                    borderColor: GOLD.champagne,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="play" size={18} color={GOLD.champagne} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="title" style={{ color: '#fff' }}>
                  {`Trailer ${i + 1}`}
                </Text>
                {t.label ? (
                  <Text variant="body" muted style={{ marginTop: 4 }} numberOfLines={1}>
                    {t.label}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {tab === 'more' ? (
        similar.length > 0 ? (
          <PosterGrid dramas={similar.slice(0, rightWidth > 560 ? 5 : 4)} columns={rightWidth > 560 ? 5 : 4} width={rightWidth} />
        ) : (
          <View style={{ padding: spacing.xl, alignItems: 'center' }}>
            <Text variant="body" muted>No similar dramas found.</Text>
          </View>
        )
      ) : null}
    </View>
  );

  // Shared trailer-player modal — rendered for both landscape and portrait
  // layouts so tapping a thumbnail in the Trailer tab opens an overlay
  // without leaving the drama detail screen.
  const trailerModal = (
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
        <View
          style={{ position: 'absolute', top: insets.top + spacing.md, left: insets.left + spacing.lg }}
          pointerEvents="box-none"
        >
          <Pressable
            onPress={() => setPlayingTrailer(null)}
            hitSlop={12}
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              backgroundColor: 'rgba(0,0,0,0.55)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );

  if (isLandscape) {
    return (
      <ForceDarkTheme>
        <View style={{ flex: 1, flexDirection: 'row', backgroundColor: '#0D0D0D' }}>
          {hero}
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{body}</ScrollView>
        </View>
        {trailerModal}
      </ForceDarkTheme>
    );
  }
  return (
    <ForceDarkTheme>
      <ScrollView style={{ flex: 1, backgroundColor: '#0D0D0D' }} showsVerticalScrollIndicator={false}>
        {/* Portrait hero is narrower than the viewport — centre it horizontally
            so the dark bg frames the 3:4 poster evenly on both sides. */}
        <View style={{ alignItems: 'center' }}>{hero}</View>
        {body}
      </ScrollView>
      {trailerModal}
    </ForceDarkTheme>
  );
}
