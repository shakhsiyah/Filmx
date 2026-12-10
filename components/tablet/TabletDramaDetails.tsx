import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import { PosterGrid, playDrama } from './TabletParts';
import { EpisodeRow } from '@/components/drama/EpisodeRow';

type Tab = 'episodes' | 'details' | 'more';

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

  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);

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
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
      zIndex: 2,
    },
    topRight: {
      position: 'absolute',
      flexDirection: 'row',
      gap: spacing.sm,
      zIndex: 2,
    },
    iconBtn: {
      width: 44, height: 44, borderRadius: 22,
      backgroundColor: 'rgba(0,0,0,0.55)',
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
      paddingHorizontal: 6,
      paddingVertical: 1,
    },

    // Actions (gold Play Now + circle buttons)
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginBottom: spacing.xl,
    },
    playBtnWrap: {
      borderRadius: 50,
      overflow: 'hidden',
      shadowColor: colors.brand,
      shadowOpacity: 0.55,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 4 },
      elevation: 8,
    },
    playBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 16,
      paddingHorizontal: 32,
      gap: 10,
    },
    circleBtn: {
      width: 54, height: 54, borderRadius: 27,
      borderWidth: 1.5,
      borderColor: colors.brand,
      alignItems: 'center', justifyContent: 'center',
      shadowColor: colors.brand,
      shadowOpacity: 0.35,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },

    // Genre chips
    genreRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginBottom: spacing.xxl,
    },
    genreChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderWidth: 1.2,
      borderColor: colors.brand,
      borderRadius: 22,
      paddingHorizontal: 16,
      paddingVertical: 9,
      shadowColor: colors.brand,
      shadowOpacity: 0.25,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 2,
    },

    // Tab bar with gold-glow underline
    tabBar: {
      flexDirection: 'row',
      gap: spacing.xxl,
      borderBottomWidth: 1,
      borderBottomColor: 'rgba(255,255,255,0.1)',
      marginBottom: spacing.xl,
    },
    tabItem: {
      paddingBottom: spacing.md,
      alignItems: 'center',
    },
    tabUnderline: {
      marginTop: 8,
      alignSelf: 'stretch',
      height: 3,
      backgroundColor: colors.brand,
      borderRadius: 2,
      shadowColor: colors.brand,
      shadowOpacity: 0.75,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },

    detailRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: 'rgba(255,255,255,0.08)',
    },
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

  const leftWidth = isLandscape ? Math.min(560, Math.round(width * 0.44)) : width;
  const rightWidth = (isLandscape ? width - leftWidth : width) - spacing.xxxl * 2 - insets.right;
  // 3:4 portrait hero (height = width × 4/3) — matches phone + CMS cover art.
  const heroHeightPortrait = Math.round(width * (4 / 3));
  const epCount = episodes.length || drama.episodeCount;

  const handleToggleDownload = (ep: Episode) => {
    const state = useDownloadsStore.getState().states[ep.id];
    if (state === 'downloading') return;
    if (state === 'done') { removeDownload(ep.id); return; }
    startDownload({ episode: ep, dramaId: drama.id, dramaTitle: drama.title, siblings: episodes });
  };

  const TABS: { key: Tab; label: string }[] = [
    { key: 'episodes', label: `Episodes (${epCount})` },
    { key: 'details', label: 'Details' },
    { key: 'more', label: 'More Like This' },
  ];

  // ── HERO ───────────────────────────────────────────────────────────────
  const hero = (
    <ForceDarkTheme>
      <View style={{ width: leftWidth, height: isLandscape ? '100%' : heroHeightPortrait, backgroundColor: '#000' }}>
        <Image
          source={{ uri: drama.portraitUrl || drama.backdropUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
        />
        <LinearGradient
          colors={['rgba(0,0,0,0.6)', 'transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.95)']}
          locations={[0, 0.2, 0.7, 1]}
          style={StyleSheet.absoluteFill}
        />

        {/* Back button */}
        <Pressable
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.back, { top: insets.top + spacing.md, left: insets.left + spacing.xl }]}
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </Pressable>

        {/* Top-right AirPlay + share */}
        <View style={[styles.topRight, { top: insets.top + spacing.md, right: spacing.xl }]}>
          <Pressable hitSlop={10} style={styles.iconBtn}>
            <Ionicons name="tv-outline" size={22} color="#fff" />
          </Pressable>
          <Pressable onPress={share} hitSlop={10} style={styles.iconBtn}>
            <Ionicons name="share-social-outline" size={22} color="#fff" />
          </Pressable>
        </View>

        {/* Title + badges at bottom of hero only (NO actions overlapping) */}
        <View style={styles.heroTitleArea}>
          <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md, flexWrap: 'wrap' }}>
            {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
            {drama.isNew ? <Badge tone="default" label="New" /> : null}
            {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
            {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
          </View>
          <Text
            variant="h1"
            style={{
              fontSize: isLandscape ? 42 : 38,
              lineHeight: isLandscape ? 48 : 44,
              color: '#fff',
              fontWeight: '900',
              textShadowColor: 'rgba(0,0,0,0.8)',
              textShadowRadius: 12,
            }}
          >
            {drama.title}
          </Text>
          {drama.tagline ? (
            <Text variant="body" style={{ color: 'rgba(255,255,255,0.7)', marginTop: 6 }}>
              {drama.tagline}
            </Text>
          ) : null}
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

      {/* Actions */}
      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => play(resumeNumber)}
          style={({ pressed }) => [styles.playBtnWrap, pressed && { opacity: 0.9 }]}
        >
          <LinearGradient
            colors={['#FFD970', '#F5B63A', '#D4941A']}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.playBtn}
          >
            <Ionicons name="play" size={20} color="#000" />
            <Text style={{ color: '#000', fontWeight: '800', fontSize: 17 }}>
              {resumeNumber > 1 ? `Resume Ep ${resumeNumber}` : 'Play Now'}
            </Text>
          </LinearGradient>
        </Pressable>

        <Pressable style={styles.circleBtn} onPress={() => toggleFavorite(drama.id)}>
          <Ionicons
            name={inFavorites ? 'heart' : 'heart-outline'}
            size={24}
            color={inFavorites ? colors.brand : '#fff'}
          />
        </Pressable>

        <Pressable style={styles.circleBtn} onPress={() => toggleWatchlist(drama.id)}>
          <Ionicons
            name={inWatchlist ? 'checkmark' : 'add'}
            size={26}
            color={inWatchlist ? colors.brand : '#fff'}
          />
        </Pressable>

        <Pressable style={styles.circleBtn} onPress={handleDownloadFirst}>
          <Ionicons name="download-outline" size={24} color="#fff" />
        </Pressable>
      </View>

      {/* Synopsis */}
      {drama.synopsis ? (
        <Text variant="body" style={{ color: 'rgba(255,255,255,0.85)', lineHeight: 24, marginBottom: spacing.xl }}>
          {drama.synopsis}
        </Text>
      ) : null}

      {/* Genre chips */}
      {drama.genres.length > 0 ? (
        <View style={styles.genreRow}>
          {drama.genres.map((g) => (
            <View key={g} style={styles.genreChip}>
              <GenreIcon genre={g} color={colors.brand} />
              <Text variant="body" style={{ color: '#fff', fontWeight: '600' }}>{g}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Tab bar */}
      <View style={styles.tabBar}>
        {TABS.map((t) => {
          const isActive = tab === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              onPress={() => setTab(t.key)}
              style={styles.tabItem}
            >
              <Text
                variant="title"
                style={{
                  color: isActive ? colors.brand : 'rgba(255,255,255,0.45)',
                  fontWeight: isActive ? '800' : '500',
                  textShadowColor: isActive ? colors.brand : 'transparent',
                  textShadowRadius: isActive ? 10 : 0,
                }}
              >
                {t.label}
              </Text>
              {isActive ? <View style={styles.tabUnderline} /> : null}
            </Pressable>
          );
        })}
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
        </View>
      ) : null}

      {tab === 'details' ? (
        <View>
          {[
            ['Release date', new Date(drama.releasedAt).toLocaleDateString()],
            ['Country', drama.countryOfOrigin ?? 'Unknown'],
            ['Language', drama.language],
            ['Episodes', String(epCount)],
            ['Rating', `${drama.rating.toFixed(1)} / 10`],
            ['Status', drama.isCompleted ? 'Completed' : 'Ongoing'],
          ].map(([k, v]) => (
            <View key={k} style={styles.detailRow}>
              <Text variant="body" muted>{k}</Text>
              <Text variant="bodyBold">{v}</Text>
            </View>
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

  if (isLandscape) {
    return (
      <ForceDarkTheme>
        <View style={{ flex: 1, flexDirection: 'row', backgroundColor: '#0D0D0D' }}>
          {hero}
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{body}</ScrollView>
        </View>
      </ForceDarkTheme>
    );
  }
  return (
    <ForceDarkTheme>
      <ScrollView style={{ flex: 1, backgroundColor: '#0D0D0D' }} showsVerticalScrollIndicator={false}>
        {hero}
        {body}
      </ScrollView>
    </ForceDarkTheme>
  );
}
