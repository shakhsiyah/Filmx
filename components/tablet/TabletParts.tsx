import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { DramaCard } from '@/components/drama/DramaCard';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import type { Drama } from '@/data/types';
import * as content from '@/services/content';
import { prepareForPlayback } from '@/services/playerWarmup';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMockContent } from '@/lib/env';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import { tablet, gridItemWidth } from './tokens';

/* ------------------------------------------------------------------ */
/* Layout helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * Space taken by the tablet navigation, and the top inset a tab screen must
 * add itself. In landscape the sidebar sits beside the screen, so the screen
 * pads for the status bar; in portrait the top tab bar already did.
 */
export function useTabletFrame() {
  const insets = useSafeAreaInsets();
  const { width, height, isLandscape } = useDeviceLayout();
  const navWidth = isLandscape ? tablet.sidebarWidth + insets.left : 0;
  const contentWidth = width - navWidth - insets.right - tablet.pagePadding * 2;
  return {
    width,
    height,
    isLandscape,
    insets,
    topInset: isLandscape ? insets.top : 0,
    contentWidth,
  };
}

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

const HOME_CACHE_KEY = '@filmx/home_dramas_v1';

/**
 * Catalogue for tablet screens. Reads the same cache the splash screen and the
 * phone Home write, then refreshes from the content service in the background.
 */
export function useTabletDramas(limit = 100) {
  const [dramas, setDramas] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!shouldUseMockContent()) {
        try {
          const raw = await AsyncStorage.getItem(HOME_CACHE_KEY);
          if (raw && !cancelled) {
            const cached: Drama[] = JSON.parse(raw);
            if (Array.isArray(cached) && cached.length > 0) {
              setDramas(cached);
              setLoading(false);
            }
          }
        } catch {}
      }
      try {
        const all = await content.listDramas({ limit });
        if (cancelled) return;
        setDramas(all);
        setError(null);
        if (!shouldUseMockContent()) {
          AsyncStorage.setItem(HOME_CACHE_KEY, JSON.stringify(all)).catch(() => {});
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [limit, reloadKey]);

  return { dramas, loading, error, reload: () => setReloadKey((k) => k + 1) };
}

export type ContinueItem = { drama: Drama; episodeId: string; episodeNumber: number; progress: number };

/**
 * Continue Watching, derived from the persisted `watchProgressMap`. Falls
 * back to fetching any drama that isn't in the main `dramas` list (stale
 * cache, past the 100-item limit, new drama unlocked on another device, …)
 * so a reload never shows an empty Continue row when the user actually has
 * watch history stored.
 */
export function useContinueItems(dramas: Drama[], max = 10): ContinueItem[] {
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);
  const [extraDramas, setExtraDramas] = useState<Record<string, Drama>>({});

  // Ordered list of drama IDs that need to appear in Continue, newest first.
  const neededIds = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    Object.entries(watchProgressMap)
      .filter(([, v]) => !v.completed && v.progress > 0)
      .sort((a, b) => b[1].ts.localeCompare(a[1].ts))
      .forEach(([, v]) => {
        if (!seen.has(v.dramaId)) {
          seen.add(v.dramaId);
          ids.push(v.dramaId);
        }
      });
    return ids;
  }, [watchProgressMap]);

  // Fetch any drama referenced by watchProgressMap that isn't in the main
  // dramas list (or in extraDramas from a previous fetch).
  useEffect(() => {
    const haveIds = new Set<string>([...dramas.map((d) => d.id), ...Object.keys(extraDramas)]);
    const missing = neededIds.filter((id) => !haveIds.has(id));
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        missing.map((id) => content.getDrama(id).catch(() => null)),
      );
      if (cancelled) return;
      const next: Record<string, Drama> = {};
      results.forEach((d) => { if (d) next[d.id] = d; });
      if (Object.keys(next).length > 0) {
        setExtraDramas((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => { cancelled = true; };
  }, [neededIds, dramas, extraDramas]);

  return useMemo(() => {
    const byId: Record<string, Drama> = {
      ...Object.fromEntries(dramas.map((d) => [d.id, d])),
      ...extraDramas,
    };
    return Object.entries(watchProgressMap)
      .filter(([, v]) => !v.completed && v.progress > 0)
      .sort((a, b) => b[1].ts.localeCompare(a[1].ts))
      .map(([episodeId, v]) => {
        const drama = byId[v.dramaId];
        return drama ? { drama, episodeId, episodeNumber: v.episodeNumber, progress: v.progress } : null;
      })
      .filter(Boolean)
      .slice(0, max) as ContinueItem[];
  }, [dramas, extraDramas, watchProgressMap, max]);
}

/* ------------------------------------------------------------------ */
/* Navigation helpers                                                  */
/* ------------------------------------------------------------------ */

export function openDrama(id: string) {
  router.push({ pathname: '/drama/[id]', params: { id } });
}

export function playDrama(dramaId: string, episodeNumber = 1, episodeId?: string) {
  prepareForPlayback(dramaId, episodeId);
  router.push({ pathname: '/player', params: { dramaId, episodeNumber: String(episodeNumber) } });
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

export function SectionTitle({ title, subtitle, onSeeAll }: { title: string; subtitle?: string; onSeeAll?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.md }}>
      <Text variant="h3">
        {title}
        {subtitle ? <Text variant="caption" muted>{`  ·  ${subtitle}`}</Text> : null}
      </Text>
      {onSeeAll ? (
        <Pressable hitSlop={8} onPress={onSeeAll}>
          <Text variant="caption" style={{ color: colors.brand, fontWeight: '600' }}>See all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * A horizontal row sized so exactly `columns` posters fit the content width;
 * any extra posters scroll sideways.
 */
export function PosterRow({
  dramas,
  columns,
  width,
  variant = 'poster',
  style,
}: {
  dramas: Drama[];
  columns: number;
  width: number;
  variant?: 'poster' | 'wide';
  style?: ViewStyle;
}) {
  const itemW = gridItemWidth(width, columns);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ marginHorizontal: -tablet.pagePadding }, style]}
      contentContainerStyle={{ paddingHorizontal: tablet.pagePadding, gap: tablet.gridGap }}
    >
      {dramas.map((d) => (
        <DramaCard key={d.id} drama={d} variant={variant} width={itemW} />
      ))}
    </ScrollView>
  );
}

/** A wrapping grid of posters, `columns` per row. */
export function PosterGrid({ dramas, columns, width }: { dramas: Drama[]; columns: number; width: number }) {
  const itemW = gridItemWidth(width, columns);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tablet.gridGap }}>
      {dramas.map((d) => (
        <DramaCard key={d.id} drama={d} width={itemW} />
      ))}
    </View>
  );
}

/** Ranked row for Top 10, using the same amber rank badge as the phone card. */
export function TopTenRow({ dramas, columns, width }: { dramas: Drama[]; columns: number; width: number }) {
  const { colors } = useTheme();
  const itemW = gridItemWidth(width, columns);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -tablet.pagePadding }}
      contentContainerStyle={{ paddingHorizontal: tablet.pagePadding, gap: tablet.gridGap }}
    >
      {dramas.map((d, i) => (
        <Pressable key={d.id} onPress={() => openDrama(d.id)} style={({ pressed }) => [{ width: itemW }, pressed && { opacity: 0.85 }]}>
          <View style={{ width: itemW, height: Math.round(itemW * 1.5), borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface }}>
            <Image source={{ uri: d.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={styles.rank}>
              <Text style={{ fontSize: 22, fontWeight: '900', color: colors.brand, lineHeight: 24 }}>{i + 1}</Text>
            </View>
          </View>
          <Text variant="caption" numberOfLines={1} style={{ fontWeight: '700', marginTop: spacing.xs }}>{d.title}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Thumbnail + title + progress row, used by the Continue panel and My List. */
export function ContinueRow({ item, selected, onPress }: { item: ContinueItem; selected?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress ?? (() => playDrama(item.drama.id, item.episodeNumber, item.episodeId))}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          padding: selected !== undefined ? spacing.sm : 0,
          borderRadius: radius.lg,
          borderWidth: selected ? 1 : 0,
          borderColor: 'rgba(245,182,58,0.45)',
          backgroundColor: selected ? colors.surfaceAlt : 'transparent',
        },
        pressed && { opacity: 0.85 },
      ]}
    >
      <View style={{ width: 62, height: 110, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface }}>
        <Image source={{ uri: item.drama.posterUrl || item.drama.portraitUrl || item.drama.backdropUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.2)' }}>
          <View style={{ height: 3, width: `${Math.round(item.progress * 100)}%`, backgroundColor: colors.brand }} />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyBold" numberOfLines={1}>{item.drama.title}</Text>
        <Text variant="small" muted style={{ marginTop: 3 }}>
          {`Ep ${item.episodeNumber} of ${item.drama.episodeCount}`}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * Featured hero sized for a tablet: a rounded card that cycles through the
 * featured dramas every 6 s. Always dark, like the phone hero.
 */
export function TabletHero({ dramas, height }: { dramas: Drama[]; height: number }) {
  const [index, setIndex] = useState(0);
  const listRef = useRef(dramas);
  useEffect(() => { listRef.current = dramas; }, [dramas]);
  useEffect(() => { setIndex(0); }, [dramas.map((d) => d.id).join('|')]);
  useEffect(() => {
    if (dramas.length <= 1) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % Math.max(1, listRef.current.length)), 6000);
    return () => clearInterval(t);
  }, [dramas.length]);

  const drama = dramas[index] ?? dramas[0];
  if (!drama) return null;
  return (
    <ForceDarkTheme>
      <HeroInner drama={drama} height={height} count={dramas.length} index={index} />
    </ForceDarkTheme>
  );
}

function HeroInner({ drama, height, count, index }: { drama: Drama; height: number; count: number; index: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ height, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surface }}>
      <Image source={{ uri: drama.backdropUrl || drama.portraitUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
      <LinearGradient
        colors={['rgba(0,0,0,0.2)', 'transparent', 'rgba(0,0,0,0.75)', '#000']}
        locations={[0, 0.3, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />
      {count > 1 ? (
        <View style={{ position: 'absolute', top: spacing.lg, right: spacing.xl, flexDirection: 'row', gap: 6 }}>
          {Array.from({ length: Math.min(count, 8) }).map((_, i) => (
            <View key={i} style={{ height: 4, borderRadius: 2, width: i === index ? 18 : 6, backgroundColor: i === index ? colors.brand : 'rgba(255,255,255,0.4)' }} />
          ))}
        </View>
      ) : null}
      <View style={{ position: 'absolute', left: spacing.xxl, right: spacing.xxl, bottom: spacing.xxl }}>
        <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md }}>
          {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
          {drama.isNew ? <Badge tone="default" label="New" /> : null}
          {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
        </View>
        <Text variant="h1" numberOfLines={2} style={{ color: colors.onMedia, fontSize: 36, lineHeight: 42 }}>{drama.title}</Text>
        <Text variant="caption" style={{ color: colors.onMediaMuted, marginTop: spacing.xs, marginBottom: spacing.lg }}>
          {`${drama.genres.slice(0, 3).join(' · ')}  ·  ${drama.episodeCount} episodes`}
        </Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => playDrama(drama.id)}
            style={({ pressed }) => [styles.heroBtn, { backgroundColor: colors.brand }, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="play" size={16} color={colors.textInverse} />
            <Text variant="bodyBold" style={{ color: colors.textInverse }}>Play</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openDrama(drama.id)}
            style={({ pressed }) => [styles.heroBtn, { backgroundColor: 'rgba(255,255,255,0.16)' }, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="information-circle-outline" size={18} color={colors.onMedia} />
            <Text variant="bodyBold" style={{ color: colors.onMedia }}>More Info</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Centres a phone screen on a tablet so lines don't stretch edge to edge. */
export function TabletCentered({ children, maxWidth = 760 }: { children: React.ReactNode; maxWidth?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', backgroundColor: colors.bg }}>
      <View style={{ flex: 1, width: '100%', maxWidth }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  rank: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 22,
    borderRadius: radius.md,
  },
});
