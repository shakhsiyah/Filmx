import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import { gridItemWidth } from './tokens';
import { PosterGrid, playDrama } from './TabletParts';

const RANGE = 30;
type Tab = 'episodes' | 'cast' | 'details';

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
 * Tablet drama details: artwork, title and actions on the left; episodes,
 * cast and details on the right. Portrait stacks the two halves.
 */
export function TabletDramaDetails({ id }: { id: string | undefined }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, isLandscape } = useDeviceLayout();
  const { drama, episodes, similar, loading, error } = useDramaDetails(id);
  const [tab, setTab] = useState<Tab>('episodes');
  const [range, setRange] = useState(0);

  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);

  const unlockedSet = useMemo(() => new Set(unlockedEpisodes), [unlockedEpisodes]);
  const lastWatched = useMemo(() => {
    if (!drama) return undefined;
    return Object.values(watchProgressMap)
      .filter((v) => v.dramaId === drama.id)
      .sort((a, b) => b.ts.localeCompare(a.ts))[0];
  }, [drama, watchProgressMap]);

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

  const leftWidth = isLandscape ? Math.min(560, Math.round(width * 0.44)) : width;
  const rightWidth = (isLandscape ? width - leftWidth : width) - spacing.xxxl * 2 - insets.right;
  const ranges = Math.max(1, Math.ceil(episodes.length / RANGE));
  const shown = episodes.slice(range * RANGE, range * RANGE + RANGE);
  const epCols = rightWidth > 560 ? 10 : 6;
  const epW = gridItemWidth(rightWidth, epCols, 10);

  const left = (
    <ForceDarkTheme>
      <View style={{ width: leftWidth, height: isLandscape ? '100%' : 560, backgroundColor: '#000' }}>
        <Image source={{ uri: drama.portraitUrl || drama.backdropUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient
          colors={['rgba(0,0,0,0.3)', 'transparent', 'rgba(0,0,0,0.85)', '#000']}
          locations={[0, 0.25, 0.62, 1]}
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.back, { top: insets.top + spacing.md, left: insets.left + spacing.xl }]}
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </Pressable>
        <View style={{ position: 'absolute', left: insets.left + spacing.xxxl, right: spacing.xxxl, bottom: Math.max(insets.bottom, spacing.xxxl) }}>
          <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md }}>
            {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
            {drama.isNew ? <Badge tone="default" label="New" /> : null}
            {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
            {drama.isCompleted ? <Badge tone="free" label="Completed" /> : null}
          </View>
          <Text variant="h1" style={{ fontSize: 38, lineHeight: 44, color: '#fff' }}>{drama.title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm }}>
            <Text variant="caption" style={{ color: '#F5C542', fontWeight: '700' }}>{`★ ${drama.rating.toFixed(1)}`}</Text>
            <Text variant="caption" style={{ color: '#D1D1D6' }}>{`${episodes.length || drama.episodeCount} episodes`}</Text>
            <Text variant="caption" style={{ color: '#D1D1D6' }}>{String(new Date(drama.releasedAt).getFullYear())}</Text>
            <Text variant="caption" style={{ color: '#D1D1D6' }}>{drama.language}</Text>
          </View>
          {drama.tagline || drama.synopsis ? (
            <Text variant="body" numberOfLines={4} style={{ color: '#D1D1D6', marginTop: spacing.md }}>{drama.tagline || drama.synopsis}</Text>
          ) : null}
          <Button
            title={resumeNumber > 1 ? `Resume Episode ${resumeNumber}` : 'Play Episode 1'}
            icon="play"
            size="lg"
            onPress={() => play(resumeNumber)}
            style={{ marginTop: spacing.xl }}
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
            <Action icon={inWatchlist ? 'checkmark-circle' : 'add'} label={inWatchlist ? 'In List' : 'My List'} onPress={() => toggleWatchlist(drama.id)} />
            <Action icon={inFavorites ? 'heart' : 'heart-outline'} label="Favorite" active={inFavorites} onPress={() => toggleFavorite(drama.id)} />
            <Action icon="share-social-outline" label="Share" onPress={share} />
          </View>
        </View>
      </View>
    </ForceDarkTheme>
  );

  const right = (
    <View style={{ padding: spacing.xxxl, paddingTop: (isLandscape ? insets.top : 0) + spacing.xxl, paddingBottom: spacing.massive }}>
      <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
        {(['episodes', 'cast', 'details'] as Tab[]).map((t) => (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
            onPress={() => setTab(t)}
            style={{ paddingBottom: spacing.md, borderBottomWidth: 2, borderBottomColor: tab === t ? colors.brand : 'transparent' }}
          >
            <Text variant="title" style={{ color: tab === t ? colors.text : colors.textMuted }}>
              {t === 'episodes' ? 'Episodes' : t === 'cast' ? 'Cast' : 'Details'}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === 'episodes' ? (
        <>
          {ranges > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, marginBottom: spacing.lg }}>
              {Array.from({ length: ranges }).map((_, i) => {
                const on = i === range;
                const end = Math.min(episodes.length, (i + 1) * RANGE);
                return (
                  <Pressable
                    key={i}
                    onPress={() => setRange(i)}
                    style={[styles.rangeChip, { backgroundColor: on ? colors.brand : colors.surface, borderColor: on ? colors.brand : colors.borderStrong }]}
                  >
                    <Text variant="caption" style={{ fontWeight: '700', color: on ? colors.textInverse : colors.text }}>{`${i * RANGE + 1}–${end}`}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {shown.map((ep) => {
              const unlocked = ep.access === 'free' || unlockedSet.has(ep.id) || (ep.access === 'vip' && vipActive);
              const current = ep.number === resumeNumber && resumeNumber > 1;
              const tag = ep.access === 'free' ? 'FREE' : unlocked ? '✓' : ep.access === 'vip' ? 'VIP' : `${ep.coinPrice ?? 15}c`;
              const tagColor = ep.access === 'free' || unlocked ? colors.success : ep.access === 'vip' ? colors.gold : colors.coin;
              return (
                <Pressable
                  key={ep.id}
                  accessibilityLabel={`Episode ${ep.number}${unlocked ? '' : ', locked'}`}
                  onPress={() => play(ep.number)}
                  style={[
                    styles.epCell,
                    {
                      width: epW,
                      backgroundColor: current ? colors.brand : colors.surface,
                      borderColor: ep.access === 'vip' && !unlocked ? 'rgba(245,197,66,0.45)' : colors.border,
                    },
                  ]}
                >
                  <Text variant="title" style={{ color: current ? colors.textInverse : colors.text }}>{ep.number}</Text>
                  <Text style={{ position: 'absolute', top: 3, right: 5, fontSize: 9, fontWeight: '800', color: current ? colors.textInverse : tagColor }}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {tab === 'cast' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xl }}>
          {drama.cast.length === 0 ? <Text variant="body" muted>No cast listed yet.</Text> : null}
          {drama.cast.map((c) => (
            <View key={c.id} style={{ width: 96, alignItems: 'center' }}>
              <Image
                source={{ uri: c.headshotUrl || c.avatarUrl || c.thumbnailUrl }}
                style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: colors.surfaceAlt }}
                contentFit="cover"
              />
              <Text variant="caption" numberOfLines={1} style={{ fontWeight: '600', marginTop: spacing.sm }}>{c.name}</Text>
              <Text variant="small" muted numberOfLines={1}>{c.role}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {tab === 'details' ? (
        <View>
          <Text variant="body">{drama.synopsis}</Text>
          {[
            ['Genres', drama.genres.join(', ')],
            ['Language', drama.language],
            ['Episodes', String(episodes.length || drama.episodeCount)],
            ['Released', new Date(drama.releasedAt).toLocaleDateString()],
            ...(drama.countryOfOrigin ? [['Country', drama.countryOfOrigin]] : []),
          ].map(([k, v]) => (
            <View key={k} style={[styles.detailRow, { borderBottomColor: colors.divider }]}>
              <Text variant="body" muted>{k}</Text>
              <Text variant="bodyBold">{v}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {similar.length > 0 ? (
        <View style={{ marginTop: spacing.xxxl }}>
          <Text variant="h3" style={{ marginBottom: spacing.md }}>More Like This</Text>
          <PosterGrid dramas={similar.slice(0, rightWidth > 560 ? 5 : 4)} columns={rightWidth > 560 ? 5 : 4} width={rightWidth} />
        </View>
      ) : null}
    </View>
  );

  if (isLandscape) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
        {left}
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{right}</ScrollView>
      </View>
    );
  }
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} showsVerticalScrollIndicator={false}>
      {left}
      {right}
    </ScrollView>
  );
}

function Action({ icon, label, onPress, active }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.action}>
      <Ionicons name={icon} size={20} color={active ? '#F5B63A' : '#fff'} />
      <Text variant="small" style={{ marginTop: 4, color: active ? '#F5B63A' : '#fff' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  action: {
    flex: 1,
    height: 60,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: { flexDirection: 'row', gap: spacing.xxl, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: spacing.xl },
  rangeChip: { height: 32, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  epCell: { height: 56, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md, borderBottomWidth: 1 },
});
