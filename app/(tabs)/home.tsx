import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { TopBar } from '@/components/drama/TopBar';
import { RotatingHero } from '@/components/drama/RotatingHero';
import { CarouselSection } from '@/components/drama/CarouselSection';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Top10Card } from '@/components/drama/Top10Card';
import { Carousel } from '@/components/drama/Carousel';
import { ContinueWatchingCard } from '@/components/drama/ContinueWatchingCard';
import { Chip } from '@/components/ui/Chip';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { GENRES as GENRES_FALLBACK } from '@/data';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMockContent, shouldUseMockUser, env } from '@/lib/env';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletHome } from '@/components/tablet/TabletHome';
import { ForYouModal } from '@/components/home/ForYouModal';
import { DiscountOfferModal } from '@/components/paywall/DiscountOfferModal';
import { pickForYouDrama } from '@/services/recommendation';
import { useAccountSettings } from '@/services/accountSettings';

type ContinueItem = { drama: Drama; episode: Episode; progress: number; progressSeconds: number };

function HomeScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [dramas, setDramas] = useState<Drama[]>([]);
  // Main-genre chips, driven by the CMS Genres collection (parent IS NULL).
  // Falls back to the static list while the network request is in flight so
  // the chip row never renders empty on cold start.
  const [genres, setGenres] = useState<string[]>(() => [...GENRES_FALLBACK]);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    center: { alignItems: 'center', justifyContent: 'center' },
    stickyHeader: {
      backgroundColor: colors.bg,
      zIndex: 10,
    },
    chipsRow: {
      paddingVertical: spacing.md,
      marginTop: -spacing.md,
      marginBottom: spacing.md,
    },
  }), [colors]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewCounts, setViewCounts] = useState<Record<string, number>>({});
  const watchProgressMap = useAppStore((s) => s.watchProgressMap);
  // Episode details keyed by episodeId — used to verify an episode has a real video.
  const [continueEpMap, setContinueEpMap] = useState<Record<string, Episode>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 1. Read the cache written by the splash-screen prefetch. On first ever
      //    launch the cache may still be empty if the network was slower than
      //    the 1300 ms splash window — that's fine, we just show nothing until
      //    step 2 resolves (black bg matches the splash, no spinner needed).
      if (!shouldUseMockContent()) {
        try {
          const raw = await AsyncStorage.getItem('@filmx/home_dramas_v1');
          if (raw && !cancelled) {
            const cached: Drama[] = JSON.parse(raw);
            if (Array.isArray(cached) && cached.length > 0) {
              setDramas(cached);
              setIsLoading(false);
            }
          }
        } catch {}
      }

      // 2. Always refresh in the background and re-cache.
      try {
        const all = await content.listDramas({ limit: 100 });
        if (!cancelled) {
          setDramas(all);
          setIsLoading(false);
          if (!shouldUseMockContent()) {
            AsyncStorage.setItem('@filmx/home_dramas_v1', JSON.stringify(all)).catch(() => {});
          }
        }
      } catch (e) {
        console.error('[home] listDramas failed', e);
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setIsLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Pull main-genre chips from Payload so content admins can add / reorder
  // them without an app release. `listGenres` already filters to parent-less
  // (main) genres. Empty response leaves the static fallback in place.
  useEffect(() => {
    content.listGenres()
      .then((list) => { if (list.length > 0) setGenres(list); })
      .catch(() => {});
  }, []);

  // Stable key representing the set of dramas that have continue-watching entries.
  // Changes only when a new drama is first watched — not on every 10s heartbeat.
  const continueWatchDramaIds = useMemo(
    () => [...new Set(Object.values(watchProgressMap).map((v) => v.dramaId))].sort().join(','),
    [watchProgressMap],
  );

  // Fetch episode details for every drama that has a continue-watching entry so we
  // can filter out episodes that don't have a real video URL in the current CMS state.
  useEffect(() => {
    if (!dramas || !continueWatchDramaIds) return;
    const ids = continueWatchDramaIds.split(',').filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    Promise.all(ids.map((id) => content.listEpisodes(id)))
      .then((lists) => {
        if (cancelled) return;
        const map: Record<string, Episode> = {};
        for (const list of lists) for (const ep of list) map[ep.id] = ep;
        setContinueEpMap(map);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [dramas, continueWatchDramaIds]);

  // Fetch real view counts from Supabase once dramas are loaded, then subscribe
  // to Realtime so the counts update live as any user watches a video.
  useEffect(() => {
    if (dramas.length === 0 || shouldUseMockUser()) return;
    const ids = dramas.map((d) => d.id);
    if (__DEV__) console.log('[home] fetching view counts for drama ids=', ids);

    viewing.getDramaViewCounts(ids).then((m) => {
      if (__DEV__) console.log('[home] setViewCounts →', m);
      setViewCounts(m);
    }).catch(() => {});

    // Mount-unique channel name so a hot-refresh (or a re-run of this effect)
    // doesn't collide with the previous channel instance that Supabase caches
    // by name — adding `.on()` after that cached instance was subscribed
    // throws "cannot add postgres_changes callbacks ... after subscribe()".
    const channelName = `home-drama-views-${Date.now()}`;
    const channel = supabase()
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'episode_view_counts' },
        (payload: any) => {
          const dramaId: string | undefined = payload.new?.drama_id;
          if (!dramaId) return;
          setViewCounts((prev) => {
            const delta = (payload.new?.count ?? 0) - (payload.old?.count ?? 0);
            return { ...prev, [dramaId]: (prev[dramaId] ?? 0) + delta };
          });
        },
      )
      .subscribe();

    return () => {
      // Unsubscribe first, then remove — otherwise Supabase can keep the
      // callback registered even after the channel object is dropped.
      channel.unsubscribe();
      supabase().removeChannel(channel);
    };
  }, [dramas.length]);

  // Derive continue watching reactively from the store — no Supabase round-trip needed.
  // The store is updated synchronously by the player on every heartbeat flush,
  // so this reflects progress immediately when the user navigates back.
  // Episodes without a videoUrl in the CMS are excluded so only real videos appear.
  const continueItems = useMemo<ContinueItem[]>(() => {
    if (dramas.length === 0) {
      if (__DEV__) console.log('[continue] waiting: dramas list empty');
      return [];
    }
    const dramaMap = Object.fromEntries(dramas.map((d) => [d.id, d]));
    const rawEntries = Object.entries(watchProgressMap);
    const filtered = rawEntries.filter(([, v]) => !v.completed && v.progress > 0);
    if (__DEV__) {
      console.log(
        '[continue] watchProgressMap raw=', rawEntries.length,
        'after !completed&&progress>0=', filtered.length,
        'dramas.length=', dramas.length,
        'activeProfileId=', useAppStore.getState().activeProfileId,
      );
      for (const [epId, v] of filtered.slice(0, 3)) {
        const inMap = !!dramaMap[v.dramaId];
        const ep = continueEpMap[epId];
        console.log('[continue] entry', { epId, dramaId: v.dramaId, inDramaMap: inMap, epFetched: !!ep, epHasVideo: ep ? !!ep.videoUrl : 'n/a' });
      }
    }
    return filtered
      .sort((a, b) => b[1].ts.localeCompare(a[1].ts))
      .slice(0, 10)
      .map(([episodeId, v]) => {
        const drama = dramaMap[v.dramaId];
        if (!drama) return null;
        const knownEp = continueEpMap[episodeId];
        // Once episode data is fetched, exclude episodes with no video URL.
        if (knownEp && !knownEp.videoUrl) return null;
        const episode: Episode = {
          id: episodeId,
          dramaId: v.dramaId,
          number: v.episodeNumber,
          title: `Ep ${v.episodeNumber}`,
          synopsis: '',
          durationSec: knownEp?.durationSec ?? 0,
          thumbnailUrl: knownEp?.thumbnailUrl ?? drama.backdropUrl,
          videoUrl: knownEp?.videoUrl ?? '',
          posterUrl: knownEp?.posterUrl ?? drama.posterUrl,
          access: knownEp?.access ?? 'free',
          releasedAt: v.ts,
        };
        return { drama, episode, progress: v.progress, progressSeconds: v.progressSeconds ?? 0 };
      })
      .filter(Boolean) as ContinueItem[];
  }, [dramas, watchProgressMap, continueEpMap]);

  // Merge live view counts (from Supabase) into drama objects so every
  // carousel card reflects real-time plays without re-fetching from Payload.
  // Must be before early returns to satisfy the Rules of Hooks.
  const dramasWithViews = useMemo(
    () => dramas.map((d) =>
      viewCounts[d.id] !== undefined ? { ...d, totalViews: viewCounts[d.id] } : d,
    ),
    [dramas, viewCounts],
  );

  // Hero cycles through dramas with the "Featured" checkbox ticked in Payload
  // (mapped to drama.trending). If nothing is marked featured, the hero is
  // hidden entirely — we never surface arbitrary dramas as "featured" just to
  // fill space; staff pick what shows here in the Featured Manager.
  // Must be before early returns to satisfy the Rules of Hooks.
  const heroList = useMemo(
    () => dramasWithViews.filter((d) => d.trending),
    [dramasWithViews],
  );

  // ── "Your Next Favourite" interstitial — every 2nd launch ────────────────
  // Picks the top-viewed drama the user hasn't started yet (not in watch
  // progress, not already favorited). Shows on launches 2, 4, 6, 8…
  // Launch 1 is kept clear so brand-new users aren't paywalled on their
  // very first open. A persistent AsyncStorage counter tracks launches;
  // home mounts once per app session (tab screens stay mounted), so
  // mount-time increment maps cleanly to cold-launch counting.
  const favorites = useAppStore((s) => s.favorites);
  const [forYouDrama, setForYouDrama] = useState<Drama | null>(null);
  const [forYouOpen, setForYouOpen] = useState(false);
  // True from mount until the ForYou decision has fully resolved (shown or
  // skipped). Discount modal watches this to avoid racing the ForYou open.
  const [forYouPending, setForYouPending] = useState(true);
  const launchCountedRef = useRef(false);
  // Strategy ('trending' | 'genres' | 'off') comes from the CMS
  // account-settings global, so ops can A/B or kill-switch without a release.
  const { forYouStrategy } = useAccountSettings();
  const forYouPick = useMemo(
    () => pickForYouDrama({ dramas: dramasWithViews, watchProgressMap, favorites, strategy: forYouStrategy }),
    [dramasWithViews, watchProgressMap, favorites, forYouStrategy],
  );
  // Track the latest pick in a ref so the "show" step inside the mount
  // effect's async closure can read the current value when it finally runs
  // — otherwise the closure captures the initial null value.
  const forYouPickRef = useRef<Drama | null>(null);
  useEffect(() => { forYouPickRef.current = forYouPick; }, [forYouPick]);

  useEffect(() => {
    // Guard against double-increment inside the same session (React strict
    // mode, re-renders, etc.) — the counter should bump exactly once per
    // cold launch, regardless of whether forYouPick is ready yet.
    if (launchCountedRef.current) return;
    launchCountedRef.current = true;

    const COUNTER_KEY = '@filmx/foryou_launch_count';
    // One-shot reset so existing installs start from a clean counter when
    // this build's new launch-cadence logic ships. Idempotent — the sentinel
    // key stops a repeat reset on subsequent launches. Safe to remove in a
    // future release once all users have migrated.
    const RESET_SENTINEL = '@filmx/foryou_reset_v1';
    let cancelled = false;
    (async () => {
      try {
        if (!(await AsyncStorage.getItem(RESET_SENTINEL))) {
          await AsyncStorage.removeItem(COUNTER_KEY);
          await AsyncStorage.setItem(RESET_SENTINEL, '1');
        }
        const prev = parseInt((await AsyncStorage.getItem(COUNTER_KEY)) ?? '0', 10) || 0;
        const next = prev + 1;
        await AsyncStorage.setItem(COUNTER_KEY, String(next));
        if (cancelled) return;
        if (__DEV__) console.log('[ForYou] launch #', next);
        // Show on even launches (2, 4, 6, 8, 10, 12…). Launch 1 is kept
        // clear so first-time users aren't paywalled on their very first
        // open. Pairs cleanly with the Discount modal which fires on odd
        // launches from 3 onwards (3, 5, 7…) — zero overlap.
        if (next % 2 !== 0) { setForYouPending(false); return; }

        // Wait up to 2 s for forYouPick to resolve (dramas list + CMS
        // settings land async). Poll every 200 ms. If still nothing, skip
        // the show but the counter stays ticked so cadence is preserved.
        const start = Date.now();
        while (!forYouPickRef.current && Date.now() - start < 2000) {
          await new Promise((r) => setTimeout(r, 200));
          if (cancelled) return;
        }
        const pick = forYouPickRef.current;
        if (__DEV__) console.log('[ForYou] pick=', pick?.title ?? 'none (skipping show)');
        if (!pick) { setForYouPending(false); return; }

        setForYouDrama(pick);
        setTimeout(() => {
          if (!cancelled) setForYouOpen(true);
          setForYouPending(false);
        }, 400);
      } catch (err) {
        if (__DEV__) console.warn('[ForYou] effect failed', err);
        setForYouPending(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const markForYouShown = () => {
    // No-op kept so the close handler signature stays stable. The launch
    // counter does the gating; no per-show flag needed.
  };
  const closeForYou = () => {
    setForYouOpen(false);
    markForYouShown();
  };

  // ── "Special Offer" discount interstitial — every 3rd launch ─────────────
  // Shows on launches 3, 6, 9… Skips for existing VIPs since the discount
  // is upgrade-focused. Yields to the ForYou modal: if ForYou is scheduled
  // this launch, the discount waits until it's dismissed (or closes itself)
  // so we never stack two paywall-style modals at once.
  const vipActive = useAppStore((s) => s.user?.vipStatus === 'active');
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountEligible, setDiscountEligible] = useState(false);
  const discountCountedRef = useRef(false);

  // Step 1: increment counter once per cold launch, flip state if eligible.
  // State (not ref) so the dependent effect below re-runs when eligibility
  // flips after the async read.
  useEffect(() => {
    if (discountCountedRef.current) return;
    discountCountedRef.current = true;
    if (vipActive) return;

    const COUNTER_KEY = '@filmx/discount_launch_count';
    let cancelled = false;
    (async () => {
      try {
        const prev = parseInt((await AsyncStorage.getItem(COUNTER_KEY)) ?? '0', 10) || 0;
        const next = prev + 1;
        await AsyncStorage.setItem(COUNTER_KEY, String(next));
        if (cancelled) return;
        if (__DEV__) console.log('[Discount] launch #', next);
        // Show on odd launches from 3 onward: 3, 5, 7, 9, 11, 13…
        // Launches 1 and 2 are kept clear so the first impression is just
        // the ForYou interstitial, not two paywall-style modals back-to-back.
        if (next < 3 || next % 2 === 0) return;
        setDiscountEligible(true);
      } catch (err) {
        if (__DEV__) console.warn('[Discount] counter failed', err);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Step 2: once eligible AND ForYou has made its decision AND it's not
  // open, show the discount after a small delay. The forYouPending gate
  // closes the race where both async effects complete in quick succession
  // and the discount schedules a show before ForYou has flipped its own
  // open-state to true.
  //
  // Guard with a ref so the modal fires at most once per session — without
  // it, closing the modal flips `discountOpen` back to false, the effect
  // re-runs with all guards satisfied, and the 600 ms timer re-opens it
  // immediately (infinite loop).
  const discountShownRef = useRef(false);
  useEffect(() => {
    if (discountShownRef.current) return;
    if (!discountEligible) return;
    if (discountOpen) return;
    if (forYouPending) return;
    if (forYouOpen) return;
    const t = setTimeout(() => {
      discountShownRef.current = true;
      setDiscountOpen(true);
    }, 600);
    return () => clearTimeout(t);
  }, [discountEligible, forYouPending, forYouOpen, discountOpen]);
  const startForYou = (d: Drama) => {
    markForYouShown();
    setForYouOpen(false);
    router.push({ pathname: '/drama/[id]', params: { id: d.id } });
  };

  // Still loading and nothing cached yet — show a plain black screen so the
  // transition from the splash (same background) is seamless with no spinner.
  if (isLoading && dramas.length === 0) {
    return <View style={styles.container}><StatusBar style="light" /></View>;
  }

  // Error / empty: show a helpful state so the user knows what to configure.
  if (!isLoading && dramas.length === 0) {
    return (
      <View style={[styles.container, styles.center, { padding: spacing.xl }]}>
        <StatusBar style="light" />
        <Text variant="h3" align="center">No dramas to show</Text>
        <Text variant="body" muted align="center" style={{ marginTop: spacing.md }}>
          {shouldUseMockContent()
            ? `Content mock mode is on — set EXPO_PUBLIC_PAYLOAD_URL in .env and set EXPO_PUBLIC_USE_MOCK_DATA=false.`
            : error
              ? `Couldn't reach Payload at ${env.payloadBaseUrl ?? '<unset>'}.\n\n${error}`
              : `Payload at ${env.payloadBaseUrl ?? '<unset>'} returned 0 published dramas. Run \`pnpm seed\` in Filmx-cms, or check the admin panel that at least one drama has status=published.`}
        </Text>
        <Button
          title="Retry"
          variant="outline"
          onPress={() => { setDramas([]); setIsLoading(true); setError(null); }}
          style={{ marginTop: spacing.lg }}
        />
      </View>
    );
  }

  // Derive carousels from the fetched list. Once the CMS has lots of dramas
  // this becomes wasteful and we switch to per-section queries driven by
  // homepage-sections. For now this keeps the layout stable.
  // (heroList is hoisted above the early returns — see useMemo near top.)
  // Trending shows only dramas explicitly marked Featured in the admin. If
  // none are marked, the row is skipped (see conditional render below).
  const trending = dramasWithViews.filter((d) => d.trending);
  const topTen = dramasWithViews.slice(0, Math.min(10, dramasWithViews.length));
  const newReleases = [...dramasWithViews].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 12);
  const popular = dramasWithViews.slice(0, 12);
  const exclusives = dramasWithViews.filter((d) => d.isExclusive);

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <View style={[styles.stickyHeader, { paddingTop: insets.top }]}>
        <TopBar />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {heroList.length > 0 ? <RotatingHero dramas={heroList} /> : null}

        <View style={styles.chipsRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
            {['All', ...genres].map((g, i) => (
              <Chip
                key={g}
                label={g}
                active={i === 0}
                onPress={() => (i === 0 ? null : router.push({ pathname: '/search', params: { genre: g } }))}
              />
            ))}
          </ScrollView>
        </View>

        {continueItems.length > 0 && (
          <View style={{ marginBottom: spacing.xxl }}>
            <SectionHeader title="Continue Watching" />
            <Carousel
              data={continueItems}
              keyExtractor={(c) => `${c.drama.id}-${c.episode.id}`}
              renderItem={(c) => (
                <ContinueWatchingCard drama={c.drama} episode={c.episode} progress={c.progress} progressSeconds={c.progressSeconds} />
              )}
            />
          </View>
        )}

        {trending.length > 0 ? <CarouselSection title="Trending Now" dramas={trending} variant="poster" /> : null}

        <View style={{ marginBottom: spacing.xxl }}>
          <SectionHeader title="Top 10 Today" subtitle="Updated hourly" />
          <Carousel
            data={topTen}
            keyExtractor={(d) => d.id}
            renderItem={(d, i) => <Top10Card drama={d} rank={i + 1} />}
            horizontalPadding={24}
          />
        </View>

        <CarouselSection title="New Releases" dramas={newReleases} variant="poster" />
        <CarouselSection title="Popular Short Dramas" dramas={popular} variant="poster" />
        {exclusives.length > 0 && (
          <CarouselSection title="Origin Max Originals" subtitle="Exclusive only on Origin Max" dramas={exclusives} variant="posterLarge" />
        )}
      </ScrollView>

      <ForYouModal
        drama={forYouDrama}
        visible={forYouOpen}
        onClose={closeForYou}
        onStartWatching={startForYou}
      />

      <DiscountOfferModal
        visible={discountOpen}
        onClose={() => setDiscountOpen(false)}
        onSubscribe={() => {
          setDiscountOpen(false);
          router.push('/vip');
        }}
      />
    </View>
  );
}

/**
 * Tablets (iPad + Android tablets) get their own layout; phones get the
 * original screen above, unchanged.
 */
export default function HomeScreenRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletHome /> : <HomeScreen />;
}
