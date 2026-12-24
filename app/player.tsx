import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Pressable,
  Dimensions,
  Modal,
  ScrollView,
  Alert,
  ActivityIndicator,
  AppState,
  Platform,
  Animated as RNAnimated,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useFocusEffect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Video, { VideoRef, OnProgressData, OnLoadData, ViewType, TextTrackType, SelectedTrackType, SelectedVideoTrackType } from 'react-native-video';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { CoinPill } from '@/components/drama/CoinPill';
import { Chip } from '@/components/ui/Chip';
import { PlayerOverlay } from '@/components/player/PlayerOverlay';
import { SupportCreatorPrompt } from '@/components/drama/SupportCreatorPrompt';
import { PaywallModal } from '@/components/player/PaywallModal';
import { UnlockPromptModal } from '@/components/player/UnlockPromptModal';
import { RemoveAdsModal } from '@/components/player/RemoveAdsModal';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { usePlayerViewport, usePlayerBridge } from '@/components/tablet/playerBridge';
import { TabletPlayerShell } from '@/components/tablet/TabletPlayerShell';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { radius, spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useVttSubtitles } from '@/hooks/useVttSubtitles';
import { useParsedVtt } from '@/hooks/useParsedVtt';
import { SubtitleOverlay } from '@/components/player/SubtitleOverlay';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import * as streaming from '@/services/streaming';
import * as analytics from '@/services/analytics';
import * as offline from '@/services/offline';
import * as rewardedAds from '@/services/rewardedAds';
import * as widgetStore from '@/services/sharedWidgetStore';
import { getMonetizationSettings, useMonetizationSettings } from '@/services/monetizationSettings';
import { getSession } from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { LiveActivityPlaybackSync } from '@/services/liveActivity';
import * as interstitialAds from '@/services/interstitialAds';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

// Screen size now comes from usePlayerViewport() inside the component: on
// phones it returns the same full-window size this constant used to hold; on
// tablets the player is hosted in a 9:16 box (see TabletPlayerShell).

// How often to flush watch progress to Supabase.
const WATCH_HEARTBEAT_MS = 10_000;

// Player buffering (applied on Android/ExoPlayer). Up to three players are
// mounted at once (previous, active, next), so keep each one's buffer small
// to limit memory on low-end phones, and start playback after 1s of buffered
// video instead of ExoPlayer's default 2.5s so episodes begin sooner.
// Module-level constant so the object identity is stable across renders.
// bufferForPlaybackMs was 1_000 — dropped to 250 so the first frame draws
// ~750ms sooner. Combined with prepareForPlayback (URL + content prefetch)
// and the drama-detail warm-up <Video> (decoder/CDN warm), this is the
// final meaningful lever before full shared-Video architecture.
// Trade-off: on cold slow networks we may show frame 1, then briefly
// re-buffer. For the common warm-CDN case (which is almost all of them
// thanks to the warm-up), it just starts playing sooner. Rebuffer
// threshold is kept at 2s so once we're playing, we tolerate dips.
const BUFFER_CONFIG = {
  minBufferMs: 5_000,
  maxBufferMs: 15_000,
  bufferForPlaybackMs: 250,
  bufferForPlaybackAfterRebufferMs: 2_000,
};

// A seek to NaN / Infinity / a negative time throws a native exception on iOS
// (AVPlayer can't seek to an invalid time) and closes the app, so every seek
// goes through this check.
const safeSeek = (ref: VideoRef | null | undefined, seconds: number) => {
  if (!ref || !Number.isFinite(seconds) || seconds < 0) return;
  try {
    ref.seek(seconds);
  } catch {
    // The player was unmounted in the meantime — nothing to seek.
  }
};

// Player is immersive media — always render on dark chrome regardless of
// the user's chosen light/dark theme. Text and icons sit over the video
// or dark overlays, so we need the "onMedia" white-on-dark palette
// throughout. ForceDarkTheme overrides useTheme for all descendants
// (including <Text>, CoinPill, etc.) that read their own theme context.
function PlayerScreen() {
  return (
    <ForceDarkTheme>
      <PlayerScreenInner />
    </ForceDarkTheme>
  );
}

function PlayerScreenInner() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = usePlayerViewport();
  const rawParams = useLocalSearchParams<{
    dramaId?: string;
    episodeNumber?: string;
    episodeId?: string;
  }>();
  const { episodeNumber } = rawParams;
  // Deep links may arrive with only an episodeId (bare notification target).
  // We resolve it to the drama+episode locally and then fall through to the
  // standard dramaId-driven load path below.
  const [resolvedDramaId, setResolvedDramaId] = useState<string | undefined>(
    rawParams.dramaId,
  );
  const [resolvedEpisodeNumber, setResolvedEpisodeNumber] = useState<
    string | undefined
  >(rawParams.episodeNumber);
  useEffect(() => {
    // Always fetch the episode when `episodeId` is in params AND we don't
    // already have an `episodeNumber`. This covers two deep-link shapes:
    //   1. `{ dramaId, episodeId }` — we know the drama but not the ep number,
    //      so without fetching we'd fall back to episode 1 instead of the
    //      episode the user tapped.
    //   2. `{ episodeId }` — we don't know the drama either; same fetch
    //      resolves both.
    // Fast path (nothing to resolve): both dramaId and episodeNumber already
    // in the route, no episodeId — standard in-app nav.
    if (rawParams.dramaId && (rawParams.episodeNumber || !rawParams.episodeId)) {
      setResolvedDramaId(rawParams.dramaId);
      return;
    }
    const epId = rawParams.episodeId;
    if (!epId) {
      if (rawParams.dramaId) setResolvedDramaId(rawParams.dramaId);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const base = (process.env.EXPO_PUBLIC_PAYLOAD_URL ?? '').replace(/\/$/, '');
        if (!base) return;
        const res = await fetch(`${base}/api/episodes/${encodeURIComponent(epId)}?depth=0`);
        if (!res.ok) return;
        const ep = await res.json();
        if (cancelled) return;
        const dramaIdFromEp =
          typeof ep.drama === 'object' ? String(ep.drama?.id ?? '') : String(ep.drama ?? '');
        setResolvedDramaId(rawParams.dramaId ?? (dramaIdFromEp || undefined));
        if (ep.number != null) setResolvedEpisodeNumber(String(ep.number));
      } catch {
        // Silent — the player's error state handles missing data below. Make
        // sure dramaId at least gets through so the drama can still load.
        if (rawParams.dramaId) setResolvedDramaId(rawParams.dramaId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rawParams.dramaId, rawParams.episodeId, rawParams.episodeNumber]);
  const dramaId = resolvedDramaId;
  const styles = useMemo(() => StyleSheet.create({
    topBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
    },
    topBarRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    iconBtn: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
    },
    swipeHint: {
      position: 'absolute',
      left: 0, right: 0,
      alignItems: 'center',
      gap: 2,
    },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
    sheet: {
      position: 'absolute',
      left: 0, right: 0, bottom: 0,
      backgroundColor: colors.bgElevated,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: spacing.lg,
      // Cap at 80% so long chip lists (Quality + Speed + Subtitles + Size)
      // don't push Done off-screen on short phones. The inner ScrollView
      // handles overflow.
      maxHeight: '80%',
    },
    sheetHandle: {
      width: 42, height: 4, borderRadius: 2,
      backgroundColor: colors.borderStrong,
      alignSelf: 'center',
      marginBottom: spacing.md,
    },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
    epGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    epCell: {
      width: 56, height: 56, borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border,
      alignItems: 'center', justifyContent: 'center',
    },
  }), [colors]);

  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlayerLoading, setIsPlayerLoading] = useState(true);

  const listRef = useRef<FlatList>(null);
  // Scroll offset driven by the FlatList, used to translate each video's
  // backing View so pre-mounted neighbour videos slide into view as the
  // user drags — TikTok-style real-time swipe instead of "nothing moves
  // until release". useNativeDriver keeps the transform at 60 fps.
  //
  // Seeded in the episodes-load effect below and then updated by onScroll.
  // Programmatic scrolls (episode-list tap, auto-advance) use animated:true
  // and fire onScroll throughout, so the Animated.Value tracks them
  // without an extra useEffect sync.
  const scrollY = useRef(new RNAnimated.Value(0)).current;
  // One player per mounted episode (previous / active / next), keyed by episode id.
  const videoRefs = useRef<Record<string, VideoRef | null>>({});
  const durationsRef = useRef<Record<string, number>>({});   // per-episode duration (s)
  const positionsRef = useRef<Record<string, number>>({});   // per-episode last position (s)
  const durationRef = useRef(0);           // duration of the ACTIVE episode
  // A player can be unmounted (scrolled out of the preload window) and mounted
  // again later. Each mount gets a fresh token so "ready" flags and positions
  // from an earlier mount are never reused for a player that is loading anew.
  const mountTokensRef = useRef<Record<string, number>>({});
  const tokenCounterRef = useRef(0);
  // Pre-roll + mid-roll ad gates. One of each per episode id so a mid-roll
  // doesn't fire twice when onProgress ticks past 50% multiple times. Lives
  // alongside the rest of the player's refs so these hooks are above every
  // early return (Rules of Hooks).
  const prerollFiredRef = useRef<Record<string, boolean>>({});
  const midrollFiredRef = useRef<Record<string, boolean>>({});
  const userDraggedRef = useRef(false);
  // The episode the player was opened on. Its poster is shown while it loads;
  // after a swipe no poster is shown between episodes.
  const openedEpisodeIdRef = useRef<string | null>(null);
  const [hasSwitched, setHasSwitched] = useState(false);
  const currentTimeRef = useRef(0);        // seconds, updated by onProgress
  const lastFlushedTimeRef = useRef(0);    // last currentTime we pushed to Supabase
  // True while the user is dragging the scrub bar. onProgress stops writing to
  // the `progress` state during this window so the thumb follows the finger
  // instead of snapping back to the video's current time.
  const isScrubbingRef = useRef(false);
  const endedRef = useRef(false);
  const sessionIdRef = useRef(analytics.createPlaybackSessionId());

  // Flush analytics on unmount so we don't drop the last batch.
  useEffect(() => () => { analytics.flushAnalytics(); }, []);

  // Seed scrollY when episodes first load so the videos start at the right
  // offset — `initialScrollIndex` positions the FlatList without firing
  // onScroll, so the Animated.Value would otherwise sit at 0 while the
  // list is actually scrolled to activeIndex * SCREEN_HEIGHT, dumping every
  // video off-screen until the user first drags. Programmatic scrolls after
  // this (auto-advance, episode-list tap) use animated:true and keep
  // scrollY in sync via onScroll naturally.
  const scrollSeededRef = useRef(false);
  useEffect(() => {
    if (scrollSeededRef.current) return;
    if (!episodes || episodes.length === 0) return;
    scrollY.setValue(activeIndex * SCREEN_HEIGHT);
    scrollSeededRef.current = true;
  }, [episodes, activeIndex, scrollY]);

  // Kick off the inter-episode interstitial preload so the first ad is
  // ready by the time episode 1 finishes. Skipped for VIP — they never
  // see the ad, so no reason to request one.
  useEffect(() => {
    if (!vipActive) interstitialAds.warmUp();
  }, [vipActive]);

  // Re-fetch the signed URL for the current episode (called on error or foreground resume).
  const refreshSignedUrl = useCallback(async () => {
    const ep = episodes?.[activeIndex];
    if (!ep) return;
    try {
      streaming.evictCachedEpisodeUrl(ep.id);
      const signed = await streaming.getSignedEpisodeUrl(ep.id);
      setSignedUrls((prev) => ({ ...prev, [ep.id]: signed.url }));
    } catch {
      // Clear the stale cached URL for this episode; fallback to episode.videoUrl
      setSignedUrls((prev) => { const next = { ...prev }; delete next[ep.id]; return next; });
    }
  }, [episodes, activeIndex]);

  // Refresh the signed URL when the app comes back to the foreground (handles expiry after idle).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshSignedUrl();
    });
    return () => sub.remove();
  }, [refreshSignedUrl]);

  // Fetch drama + episodes from services on mount / dramaId change.
  // Step 1: seed instantly from AsyncStorage cache (written by splash prefetch
  // or a previous visit) so the player renders without a spinner.
  // Step 2: always refresh in the background and re-cache.
  useEffect(() => {
    if (!dramaId) return;
    let cancelled = false;
    let seededFromCache = false;

    const applyData = (d: Drama | null, eps: Episode[], setIndex: boolean) => {
      setDrama(d);
      setEpisodes(eps);
      setIsPlayerLoading(false);
      // Hydrate local file URIs for any episodes the user has downloaded,
      // so sourceFor() picks them up immediately and skips signing.
      Promise.all(
        eps.map(async (ep) => {
          const entry = await offline.getDownload(ep.id);
          return entry ? ([ep.id, entry.localUri] as const) : null;
        }),
      ).then((pairs) => {
        const next: Record<string, string> = {};
        for (const p of pairs) if (p) next[p[0]] = p[1];
        if (Object.keys(next).length > 0) setOfflineUrls(next);
      }).catch(() => {});
      if (!setIndex) return;
      // Resolve the starting episode. Priority:
      //   1. explicit `episodeNumber` route param (deep-links that specify it)
      //   2. the user's most-recent in-progress episode for this drama (from
      //      watchProgressMap) — this is what "Continue watching" pushes need,
      //      since their target template is `{drama_id}` only
      //   3. episode 1 as the universal fallback (brand-new drama, no history)
      // Prefer the number passed in route params; fall back to the one we
      // resolved from the bare episodeId deep-link path.
      const effectiveEpisodeNumber = episodeNumber ?? resolvedEpisodeNumber;
      let startNumber = effectiveEpisodeNumber ? Number(effectiveEpisodeNumber) : NaN;
      if (!Number.isFinite(startNumber)) {
        const progress = useAppStore.getState().watchProgressMap;
        const candidates = Object.values(progress)
          .filter((p) => p.dramaId === d.id && !p.completed && p.progress > 0)
          .sort((a, b) => b.ts.localeCompare(a.ts));
        if (candidates[0]) startNumber = candidates[0].episodeNumber;
      }
      if (!Number.isFinite(startNumber)) startNumber = 1;
      const idx = Math.max(0, eps.findIndex((e) => e.number === startNumber));
      setActiveIndex(idx);
      const warmEnd = Math.min(eps.length, idx + 5);
      for (let i = idx; i < warmEnd; i++) streaming.prefetchEpisodeUrl(eps[i].id);
    };

    (async () => {
      // --- Cache read ---
      try {
        const raw = await AsyncStorage.getItem(`@filmx/player_${dramaId}_v1`);
        if (raw && !cancelled) {
          const { drama: d, episodes: eps } = JSON.parse(raw) as { drama: Drama; episodes: Episode[] };
          if (d && Array.isArray(eps) && eps.length > 0) {
            seededFromCache = true;
            applyData(d, eps, true);
          }
        }
      } catch {}

      // --- Background refresh ---
      try {
        const [d, eps] = await Promise.all([
          content.getDrama(dramaId),
          content.listEpisodes(dramaId),
        ]);
        if (cancelled) return;
        // Don't reset the active index if the user already started watching
        // (they may have swiped while the network was resolving).
        applyData(d, eps, !seededFromCache);
        AsyncStorage.setItem(
          `@filmx/player_${dramaId}_v1`,
          JSON.stringify({ drama: d, episodes: eps }),
        ).catch(() => {});
      } catch (e) {
        if (!cancelled) {
          if (!seededFromCache) { setDrama(null); setEpisodes([]); }
          setIsPlayerLoading(false);
          if (__DEV__) console.warn('Player fetch failed', e);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [dramaId, episodeNumber, resolvedEpisodeNumber]);

  // Live Activity: show a DramaBox-style promo card on the lock screen /
  // Dynamic Island while the user is on the player. Tapping the card deep-
  // links back into this screen via widgetURL. iOS-only; manager no-ops on
  // Android and other platforms.
  useEffect(() => {
    if (!drama) return;
    let handle: Awaited<ReturnType<typeof LiveActivityPlaybackSync.start>> | null = null;
    let cancelled = false;
    (async () => {
      try {
        if (__DEV__) {
          // One-shot diagnostic — reports which of the three gates (native
          // module / OS permission / in-app setting) is blocking the Live
          // Activity from appearing. Drop this once the activity reliably
          // renders.
          const mgr = await import('@/services/liveActivity/LiveActivityManager');
          const [supported, enabled] = await Promise.all([mgr.isSupported(), mgr.isEnabled()]);
          console.log('[live-activity] gates', {
            supported,
            enabled,
            drama: drama.title,
            poster: drama.portraitUrl || drama.posterUrl,
          });
        }
        const h = await LiveActivityPlaybackSync.start({
          drama: {
            id: drama.id,
            title: drama.title,
            // Prefer the 3:4 cover (backdropUrl maps to Payload's coverUrl),
            // falling back to the 9:16 poster when no cover is uploaded.
            // Widget crops to a square tile — the cover's horizontal framing
            // reads better in the small poster thumb than a portrait poster.
            posterUrl: drama.backdropUrl || drama.portraitUrl || drama.posterUrl,
          },
          tags: drama.genres.slice(0, 2),
          ctaText: drama.tagline || 'Stream Hit Drama Now!',
          exclusiveBadge: drama.isExclusive ? 'FilmX Exclusive' : undefined,
          // Starting episode — rendered as "EP.1" chip on the card. Updates
          // (user swiping to Ep 2) pushed by the separate effect below so
          // the activity isn't torn down on every swipe.
          episodeNumber: episodes?.[activeIndex]?.number,
        });
        if (cancelled) { void h.stop(); return; }
        handle = h;
      } catch (e) {
        if (__DEV__) console.warn('[live-activity] start failed', e);
      }
    })();
    return () => {
      cancelled = true;
      handle?.stop();
    };
  }, [drama]);

  // Push episode-number changes into the running Live Activity without
  // tearing it down. updateActivity is a no-op when no activity is active,
  // so this is safe to call unconditionally.
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!drama || !ep) return;
    import('@/services/liveActivity/LiveActivityManager').then((mgr) => {
      void mgr.updateActivity({ episodeNumber: ep.number });
    });
  }, [activeIndex, drama, episodes]);

  const coins = useAppStore((s) => s.user.coins);
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const playerMonet = useMonetizationSettings();
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
  const adFreeEpisodes = useAppStore((s) => s.adFreeEpisodes);
  const unlockEpisode = useAppStore((s) => s.unlockEpisode);

  // True when we should call the Edge Function to sign a URL for this episode.
  // Skips episodes that already have a direct URL (no signing needed) and ones
  // the user can't access (Edge Function would 403 / 404 and spam warnings).
  const shouldSignEpisode = useCallback((ep: Episode): boolean => {
    if (typeof ep.videoUrl === 'string' && ep.videoUrl.length > 0) return false;
    if (ep.access === 'vip' && !vipActive) return false;
    if (ep.access === 'coin' && !unlockedEpisodes.includes(ep.id)) return false;
    return true;
  }, [vipActive, unlockedEpisodes]);
  const likedEpisodes = useAppStore((s) => s.likedEpisodes);
  // Downloads live in their own Zustand store so progress ticks only trigger
  // re-renders in the rail button that reads from it, not the whole player.
  const downloadStates = useDownloadsStore((s) => s.states);
  const hydrateDownloads = useDownloadsStore((s) => s.hydrate);
  const startDownload = useDownloadsStore((s) => s.start);
  const removeDownload = useDownloadsStore((s) => s.remove);
  useEffect(() => { hydrateDownloads(); }, [hydrateDownloads]);
  const savedEpisodes = useAppStore((s) => s.savedEpisodes);
  const toggleLikeEpisode = useAppStore((s) => s.toggleLikeEpisode);
  const toggleSaveEpisode = useAppStore((s) => s.toggleSaveEpisode);

  const [viewCount, setViewCount] = useState(0);
  const viewIncrementedRef = useRef(false);

  // Quality is the height string the user picked ('Auto' / '720p' / '1080p').
  // `availableQualityHeights` is populated by probing the active episode's HLS
  // master playlist (see effect below) — the chip list is `[Auto, ...heights]`.
  // Non-HLS sources and single-variant HLS yield an empty array → only "Auto"
  // shows. No hardcoded 1080p/720p/480p anywhere.
  const [quality, setQuality] = useState<string>('Auto');
  const [availableQualityHeights, setAvailableQualityHeights] = useState<number[]>([]);
  // Subtitle state holds the ISO language code the user selected ('en', 'es',
  // ...) or null for Off. Persisted to AsyncStorage (`@filmx/subtitle_lang`)
  // so the preference survives app restarts, episode swipes, and any
  // intermediate re-mounts of the player screen. Netflix / Prime / YouTube
  // all behave this way — "if I picked English last night, English should
  // still be on tonight".
  const [subtitleCode, setSubtitleCode] = useState<string | null>(null);
  // Load persisted preference once on mount. Fire-and-forget — before the
  // read completes we show Off, then flip to the persisted value when it
  // arrives. No subs flash since react-native-video just updates the picker.
  useEffect(() => {
    AsyncStorage.getItem('@filmx/subtitle_lang')
      .then((v) => { if (v) setSubtitleCode(v); })
      .catch(() => {});
  }, []);
  // Wrap the setter so every user choice is persisted immediately.
  const persistSubtitleCode = useCallback((code: string | null) => {
    setSubtitleCode(code);
    if (code === null) AsyncStorage.removeItem('@filmx/subtitle_lang').catch(() => {});
    else AsyncStorage.setItem('@filmx/subtitle_lang', code).catch(() => {});
  }, []);

  // Playback speed — react-native-video `rate` prop. 1.0 = normal. Persisted
  // so bingers who always watch at 1.5x don't have to re-pick every session.
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  useEffect(() => {
    AsyncStorage.getItem('@filmx/playback_rate')
      .then((v) => { const n = v ? parseFloat(v) : NaN; if (Number.isFinite(n) && n > 0) setPlaybackRate(n); })
      .catch(() => {});
  }, []);
  const persistPlaybackRate = useCallback((n: number) => {
    setPlaybackRate(n);
    AsyncStorage.setItem('@filmx/playback_rate', String(n)).catch(() => {});
  }, []);

  // Subtitle font size (pt). Fed into react-native-video `subtitleStyle.fontSize`.
  // Options are coarse presets — users rarely want anything between "S" and "M".
  const [subtitleSize, setSubtitleSize] = useState<number>(16);
  useEffect(() => {
    AsyncStorage.getItem('@filmx/subtitle_size')
      .then((v) => { const n = v ? parseInt(v, 10) : NaN; if (Number.isFinite(n) && n > 0) setSubtitleSize(n); })
      .catch(() => {});
  }, []);
  const persistSubtitleSize = useCallback((n: number) => {
    setSubtitleSize(n);
    AsyncStorage.setItem('@filmx/subtitle_size', String(n)).catch(() => {});
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  // Shown once the FINAL episode ends — asks the viewer to tip the creator
  // at the emotional peak right after the arc resolves. Dismissible.
  // Reset whenever the drama or active episode changes (so navigating back
  // to an earlier episode dismisses the finale prompt automatically).
  const [showFinaleTipPrompt, setShowFinaleTipPrompt] = useState(false);
  useEffect(() => {
    setShowFinaleTipPrompt(false);
  }, [resolvedDramaId, activeIndex]);
  // Mirrors isScrubbingRef as React state so the FlatList can re-render with
  // scrollEnabled=false the moment the drag begins. Ref alone can't do this —
  // FlatList only reacts to prop changes.
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [progress, setProgress] = useState(0);
  // Playback position in seconds — kept in React state so the SubtitleOverlay
  // re-renders every ~250ms with the cue active at the current timestamp.
  // Separate from `progress` (fraction) because custom subtitle rendering
  // needs absolute seconds, not a 0..1 ratio.
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  // ---- Auto-hide controls --------------------------------------------------
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout>>();
  // Ref so showControls stays a stable callback (safe to put in [] deps).
  const pausedRef = useRef(false);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  const showControls = useCallback(() => {
    setControlsVisible(true);
    clearTimeout(hideTimerRef.current);
    // Never auto-hide while paused or while the user is dragging the scrubber.
    if (pausedRef.current || isScrubbingRef.current) return;
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3500);
  }, []); // stable — reads paused/scrubbing via refs
  // Show controls whenever the active episode changes.
  useEffect(() => { showControls(); }, [activeIndex, showControls]);
  // Paused → show and hold; unpaused → start the hide countdown.
  useEffect(() => {
    if (paused) { clearTimeout(hideTimerRef.current); setControlsVisible(true); }
    else showControls();
  }, [paused, showControls]);
  // Scrub start → cancel timer; scrub end → restart it.
  useEffect(() => {
    if (isScrubbing) clearTimeout(hideTimerRef.current);
    else showControls();
  }, [isScrubbing, showControls]);
  // Cancel pending timer when the screen unmounts.
  useEffect(() => () => { clearTimeout(hideTimerRef.current); }, []);
  // ---- End auto-hide controls ----------------------------------------------
  // Episodes whose player has drawn its first frame. Preloaded neighbours get
  // here while hidden, so swiping to them shows video immediately.
  const [readyIds, setReadyIds] = useState<Record<string, number>>({});
  const isReady = (id: string) =>
    readyIds[id] !== undefined && readyIds[id] === mountTokensRef.current[id];
  // Per-episode signed URL cache — keyed by episode ID so going back to a
  // previously-visited episode reuses the fetched URL immediately instead of
  // waiting 30s for a new Edge Function call.
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  // Local file URLs for episodes downloaded via services/offline.ts. When
  // present, sourceFor() returns the local file so playback works offline
  // AND skips the network round-trip for signed URL resolution.
  const [offlineUrls, setOfflineUrls] = useState<Record<string, string>>({});
  const [resumeSeconds, setResumeSeconds] = useState(0);
  const resumeSecondsRef = useRef(0);

  // Sequential unlock-flow modal state. Paywall opens first on every lock-tap.
  // If the user closes the paywall AND ads are available, the ad prompt opens
  // automatically. Any explicit action (Watch ad, Use coins, Join VIP) closes
  // the whole flow.
  const [paywallOpen, setPaywallOpen] = useState(false);
  // "Unlock no Ads" modal — distinct from the content-unlock paywall.
  // Opens from the top-right chip or when the user taps anywhere during
  // a VIP upsell moment.
  const [removeAdsOpen, setRemoveAdsOpen] = useState(false);
  const [removeAdsBusy, setRemoveAdsBusy] = useState(false);
  // Set when the user navigates away from the paywall to /coin-store or /vip.
  // When the player regains focus, if this ref is true AND ads are available
  // we open the UnlockPromptModal — same retention save as closing the paywall.
  // A ref (not state) because useFocusEffect's callback fires synchronously on
  // return, before any pending setState has committed.
  const openAdPromptOnReturnRef = useRef(false);

  // Tracks an episode the user tried to unlock but didn't have enough coins
  // for. Set when we redirect them to the coin store; checked on focus so we
  // can auto-finish the unlock + resume playback after they buy coins.
  const pendingCoinUnlockRef = useRef<{ dramaId: string; episodeId: string; cost: number } | null>(null);
  const [unlockPrompt, setUnlockPrompt] = useState<{
    open: boolean;
    episodeIndex: number;
    dailyRemaining: number;
    dailyLimit: number;
    episodesUnlockedPerAd: number;
    watchingAd: boolean;
    canShowAfterPaywall: boolean;
  }>({
    open: false,
    episodeIndex: 0,
    dailyRemaining: 0,
    dailyLimit: 5,
    episodesUnlockedPerAd: 1,
    watchingAd: false,
    canShowAfterPaywall: false,
  });

  // When returning from coin-store / vip modal screens, chain into the ad
  // prompt if the user bailed without buying. Same conversion save as closing
  // the primary paywall. Must sit AFTER the unlockPrompt state declaration —
  // the dep array reads unlockPrompt.canShowAfterPaywall.
  useFocusEffect(
    useCallback(() => {
      if (!openAdPromptOnReturnRef.current) return;
      openAdPromptOnReturnRef.current = false;
      if (!unlockPrompt.canShowAfterPaywall) return;
      // Small delay lets the modal-screen dismissal animation finish before
      // the ad prompt fades in — otherwise iOS stacks two animations.
      const t = setTimeout(() => setUnlockPrompt((s) => ({ ...s, open: true })), 200);
      return () => clearTimeout(t);
    }, [unlockPrompt.canShowAfterPaywall]),
  );

  // Auto-finish an unlock when the user returns from the coin store with
  // enough coins. Fires once on re-focus and clears the pending ref so a
  // re-entry doesn't re-trigger the unlock.
  useFocusEffect(
    useCallback(() => {
      const pending = pendingCoinUnlockRef.current;
      if (!pending) return;
      if (unlockedEpisodes.includes(pending.episodeId)) {
        pendingCoinUnlockRef.current = null;
        return;
      }
      if (coins < pending.cost) return; // still short — leave the intent in place
      pendingCoinUnlockRef.current = null;
      (async () => {
        try {
          await unlockEpisode(pending.dramaId, pending.episodeId, pending.cost);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'unlock_failed';
          Alert.alert('Unlock failed', msg, [{ text: 'OK' }]);
        }
      })();
    }, [coins, unlockedEpisodes, unlockEpisode]),
  );

  // Fetch signed URL + resume position when the active episode changes.
  // Also preload the next episode's URL so swipe-up is instant.
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!ep) return;
    let cancelled = false;

    if (openedEpisodeIdRef.current === null) openedEpisodeIdRef.current = ep.id;
    else if (openedEpisodeIdRef.current !== ep.id) setHasSwitched(true);

    setResumeSeconds(0);
    resumeSecondsRef.current = 0;
    setPaused(false); // a pause on the previous episode must not carry over
    setViewCount(0);
    viewIncrementedRef.current = false;
    endedRef.current = false;

    // The player for this episode may already be mounted (preloaded neighbour or
    // a revisit), so pick up its known duration/position instead of assuming 0.
    const dur = durationsRef.current[ep.id] ?? 0;
    let pos = positionsRef.current[ep.id] ?? 0;
    if (dur > 0 && pos >= dur - 1) {
      // Coming back to an episode that already finished — restart it.
      safeSeek(videoRefs.current[ep.id], 0);
      pos = 0;
      positionsRef.current[ep.id] = 0;
    }
    durationRef.current = dur;
    currentTimeRef.current = pos;
    lastFlushedTimeRef.current = pos;
    setProgress(dur > 0 ? pos / dur : 0);

    (async () => {
      // 1. Signed URL — getSignedEpisodeUrl now caches + deduplicates, so this
      // is instant on revisit and shares the in-flight promise with any concurrent
      // prefetch calls. Store the result regardless of `cancelled` so going back
      // to this episode later finds the URL ready in signedUrls state.
      // Skip the Edge Function entirely when the episode already has a direct
      // URL from Payload — the Video component will use ep.videoUrl via sourceFor().
      if (shouldSignEpisode(ep)) {
        try {
          const signed = await streaming.getSignedEpisodeUrl(ep.id);
          setSignedUrls((prev) => ({ ...prev, [ep.id]: signed.url }));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (__DEV__) {
            const reason = msg.includes('no_video') || msg.includes('404')
              ? `no video uploaded for ep ${ep.id} in Payload CMS`
              : msg.includes('forbidden') || msg.includes('401') || msg.includes('403')
              ? `access denied for ep ${ep.id} (not unlocked / not authenticated)`
              : msg;
            console.log(`[player] sign-url failed — ${reason}`, ep.id, ep.title);
          }
        }
      }

      // 1b. Resolve URLs for the neighbours too, so their players can mount and
      // buffer in the background (fire-and-forget; failures just skip preload).
      for (const n of [episodes?.[activeIndex + 1], episodes?.[activeIndex - 1]]) {
        if (!n || !shouldSignEpisode(n)) continue;
        streaming
          .getSignedEpisodeUrl(n.id)
          .then((s) => setSignedUrls((prev) => (prev[n.id] === s.url ? prev : { ...prev, [n.id]: s.url })))
          .catch(() => {});
      }

      // 2. Resume position from watch_history (per-profile since Phase 3).
      try {
        const profileId = useAppStore.getState().activeProfileId;
        if (profileId && !cancelled) {
          const rows = await viewing.listWatchHistory(profileId, 50);
          // The user may have swiped on while this was loading; applying the
          // result now would seek / resume the wrong episode.
          if (cancelled) return;
          const match = rows.find((r) => r.episode_id === ep.id);
          if (match && !match.completed && match.progress_seconds > 0) {
            resumeSecondsRef.current = match.progress_seconds;
            setResumeSeconds(match.progress_seconds);
            // If onLoad already fired (video buffered before history fetch returned),
            // seek now — otherwise onLoad will pick it up from the ref.
            // Only jump if the player hasn't already moved past the start (e.g. a
            // revisited episode keeps its own position).
            if (
              Number.isFinite(match.progress_seconds) &&
              durationRef.current > 0 &&
              match.progress_seconds < durationRef.current - 5 &&
              (positionsRef.current[ep.id] ?? 0) < 1
            ) {
              safeSeek(videoRefs.current[ep.id], match.progress_seconds);
              positionsRef.current[ep.id] = match.progress_seconds;
              currentTimeRef.current = match.progress_seconds;
            }
          }
        }
      } catch {
        // no-op
      }

      // 3. Fetch current view count for display.
      try {
        const count = await viewing.getViewCount(ep.id);
        if (!cancelled) setViewCount(count);
      } catch { /* non-critical */ }

      // 4. Warm the URL two ahead, so the next preloaded player can mount
      // right away after the following swipe.
      const ahead = episodes?.[activeIndex + 2];
      if (ahead && shouldSignEpisode(ahead)) streaming.prefetchEpisodeUrl(ahead.id);
    })();

    return () => { cancelled = true; };
  }, [activeIndex, episodes]);

  // Heartbeat: push watch progress to Supabase every 10s while playing.
  // Also flushes once on unmount / episode change so we don't lose the tail.
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!ep || !drama) return;

    const flush = () => {
      const now = currentTimeRef.current;
      const dur = durationRef.current;
      if (dur <= 0 || now <= 0) return;
      if (now === lastFlushedTimeRef.current) return;
      lastFlushedTimeRef.current = now;
      // Update local store synchronously so home screen reflects progress immediately
      // without waiting for the Supabase round-trip to complete.
      useAppStore.getState().cacheWatchProgress(ep.id, drama.id, ep.number, Math.floor(now), Math.floor(dur));
      // Server write is per-profile (Phase 3) — skip if the user hasn't
      // picked a profile yet. UI still reflects local progress via the
      // cache above.
      const activeProfileId = useAppStore.getState().activeProfileId;
      if (!activeProfileId) return;
      viewing
        .recordWatchProgress({
          profileId: activeProfileId,
          dramaId: drama.id,
          episodeId: ep.id,
          episodeNumber: ep.number,
          progressSeconds: Math.floor(now),
          durationSeconds: Math.floor(dur),
        })
        .catch((e) => { if (__DEV__) console.warn('recordWatchProgress failed', e); });
    };

    const interval = setInterval(() => { if (!paused) flush(); }, WATCH_HEARTBEAT_MS);
    return () => { clearInterval(interval); flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, drama?.id, paused, episodes]);

  // View count + playback_started, once per episode activation. Runs when the
  // active episode has a drawn frame — for a preloaded neighbour that is
  // immediately on swipe, since its first frame was drawn while hidden.
  const activeReady = !!(episodes?.[activeIndex] && isReady(episodes[activeIndex].id));
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!ep || !drama || !activeReady || viewIncrementedRef.current) return;
    viewIncrementedRef.current = true;
    viewing.incrementViewCount(ep.id, drama.id).then((n) => setViewCount(n)).catch(() => {});
    analytics.track({
      sessionId: sessionIdRef.current,
      dramaId: drama.id,
      episodeId: ep.id,
      episodeNumber: ep.number,
      event: 'playback_started',
      durationSeconds: Math.floor(durationRef.current),
    });
    // Push Continue Watching state to the home-screen widget store (iOS
    // App Group / Android SharedPreferences). Fires once per episode
    // activation — same cadence as analytics.
    //
    // Deep-link routes to the drama DETAIL screen WITH an autoplay flag.
    // Detail mounts first (so it sits on the nav stack), then immediately
    // forwards to the player at the specified episode. Result: the back
    // button inside the player returns to the detail screen, not Home.
    widgetStore.setLastWatched({
      dramaId: drama.id,
      title: drama.title,
      posterUrl: drama.portraitUrl || drama.posterUrl,
      episodeNumber: ep.number,
      deepLink:
        `filmx://drama/${encodeURIComponent(drama.id)}` +
        `?autoplay=1&episodeId=${encodeURIComponent(ep.id)}&episodeNumber=${ep.number}`,
    });
  }, [activeIndex, activeReady, episodes, drama]);

  const topBarAnimStyle = useAnimatedStyle(() => ({
    opacity: withTiming(controlsVisible ? 1 : 0, { duration: 200 }),
  }));

  // Probe the active episode's HLS master playlist to discover available
  // renditions. Populates the quality chip list in Playback Settings with
  // ONLY the heights the manifest declares, so single-variant / non-HLS
  // streams show just "Auto". When your encoder ships multi-rendition
  // masters, extra chips light up automatically — no code change needed.
  // Placed ABOVE the isPlayerLoading early-return so the hook order is
  // stable across renders (Rules of Hooks).
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!ep) return;
    const url =
      offlineUrls[ep.id] ||
      (typeof ep.videoUrl === 'string' ? ep.videoUrl : '') ||
      signedUrls[ep.id] ||
      '';
    const isHls = /\/hls-playlist(\?|$)/.test(url) || /\.m3u8(\?|$)/.test(url);
    if (!url || !isHls) {
      setAvailableQualityHeights([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const text = await res.text();
        const heights = new Set<number>();
        for (const match of text.matchAll(/#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)/gi)) {
          const h = parseInt(match[1], 10);
          if (Number.isFinite(h) && h > 0) heights.add(h);
        }
        if (cancelled) return;
        const sorted = Array.from(heights).sort((a, b) => b - a);
        if (__DEV__) {
          console.log('[player] HLS probe', {
            ep: ep.id,
            url: url.slice(0, 80),
            isMaster: /#EXT-X-STREAM-INF/i.test(text),
            variants: sorted,
            // First 400 chars of the manifest so you can eyeball its contents
            manifestPreview: text.slice(0, 400),
          });
        }
        setAvailableQualityHeights(sorted);
      } catch {
        if (!cancelled) setAvailableQualityHeights([]);
      }
    })();
    return () => { cancelled = true; };
  }, [activeIndex, episodes, signedUrls, offlineUrls]);

  // When the user swipes to an episode whose manifest doesn't have the
  // currently-selected height, silently reset to Auto so the chip row
  // never highlights a non-existent option.
  useEffect(() => {
    if (quality === 'Auto') return;
    const current = parseInt(quality, 10);
    if (!availableQualityHeights.includes(current)) setQuality('Auto');
  }, [availableQualityHeights, quality]);

  // Tablet only: report state to the side panels and accept episode jumps
  // from them. usePlayerBridge() is null on phones, so these do nothing there.
  const playerBridge = usePlayerBridge();
  useEffect(() => {
    if (!playerBridge || !drama || !episodes || episodes.length === 0) return;
    playerBridge.report({
      drama,
      episodes,
      activeIndex,
      unlocked: episodes.map((ep) =>
        ep.access === 'free' ? true : ep.access === 'vip' ? vipActive : unlockedEpisodes.includes(ep.id),
      ),
    });
  }, [playerBridge, drama, episodes, activeIndex, vipActive, unlockedEpisodes]);
  useEffect(() => {
    if (!playerBridge) return;
    return playerBridge.registerJump((i) => {
      listRef.current?.scrollToIndex({ index: i, animated: true });
      setActiveIndex(i);
    });
  }, [playerBridge]);

  // --- Memoised subtitle plumbing (MUST stay above the early returns
  // below — Rules of Hooks). Previously these useMemo calls lived next to
  // the Video render far lower in the component, so on the first render
  // (isPlayerLoading=true) they were skipped and the second render tripped
  // "Rendered more hooks than during the previous render". React counts
  // hooks per render; every early return path must call the same set. ---
  //
  // iOS AVPlayer only renders VTT sideloaded tracks — SRT files are
  // silently dropped despite TextTrackType.SUBRIP being accepted at the JS
  // layer. The player screen's active episode's SRT URLs are run through
  // useVttSubtitles, which downloads + converts + caches a local .vtt file
  // and returns a Subtitle[] with `url` rewritten to the local path. For
  // neighbour episodes we keep the raw URLs — they only render when swiped
  // to, and useVttSubtitles will fire again from the new activeEpisode.
  const activeEpisodeSubtitles = useVttSubtitles(episodes?.[activeIndex]?.subtitles);
  const textTracksByEpisodeId = useMemo(() => {
    const map: Record<string, { type: string; language: string; title: string; uri: string }[]> = {};
    for (const ep of episodes ?? []) {
      // Use the converted subtitle list for the active episode; raw URLs for
      // others (safe because non-VTT tracks the Video can't render just don't
      // display — they never crash).
      const subs = ep.id === episodes?.[activeIndex]?.id ? activeEpisodeSubtitles : (ep.subtitles ?? []);
      map[ep.id] = subs.map((s) => ({
        // After useVttSubtitles the active episode's SRT urls have been
        // rewritten to local file:// .vtt files, so VTT is correct. For
        // neighbour episodes that still have raw .srt URLs, SUBRIP keeps
        // the library happy — the tracks just won't render until the user
        // swipes (then they become the active episode and get converted).
        type: /\.vtt(\?|$)/i.test(s.url) ? TextTrackType.VTT
            : /\.srt(\?|$)/i.test(s.url) ? TextTrackType.SUBRIP
            : TextTrackType.VTT,
        language: s.code,
        title: s.label,
        uri: s.url,
      }));
    }
    return map;
  }, [episodes, activeIndex, activeEpisodeSubtitles]);
  const EMPTY_TRACKS = useMemo(() => [] as any[], []);
  // Native text track is always DISABLED — we render our own overlay via
  // SubtitleOverlay below. react-native-video's native renderer ignores
  // `subtitleStyle.fontSize` on iOS (it defers to the system CC prefs), so
  // the only way to honour the user's size chip is to handle rendering
  // ourselves.
  const selectedTextTrack = useMemo(
    () => ({ type: SelectedTrackType.DISABLED }),
    [],
  );

  // Resolve the subtitle URL for the active episode + chosen language, then
  // parse it into cues. useVttSubtitles has already converted SRT → VTT and
  // cached the file locally, so this reads from disk.
  const activeSubtitleUrl = useMemo(() => {
    const code = subtitleCode;
    if (!code) return null;
    const track = activeEpisodeSubtitles.find((s) => s.code === code);
    return track?.url ?? null;
  }, [subtitleCode, activeEpisodeSubtitles]);
  const parsedCues = useParsedVtt(activeSubtitleUrl);

  if (isPlayerLoading) {
    return <View style={{ flex: 1, backgroundColor: '#000' }}><StatusBar style="light" /></View>;
  }

  if (!drama || episodes.length === 0) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="h3">Drama unavailable</Text>
        <Button title="Close" variant="outline" onPress={() => router.back()} style={{ marginTop: spacing.md }} />
      </SafeAreaView>
    );
  }

  const isUnlocked = (epIndex: number) => {
    const ep = episodes[epIndex];
    if (!ep) return false;
    if (ep.access === 'free') return true;
    if (ep.access === 'vip') return vipActive;
    return unlockedEpisodes.includes(ep.id);
  };

  const requestUnlock = async (epIndex: number) => {
    const ep = episodes[epIndex];
    if (!ep) return;
    if (ep.access === 'vip') {
      router.push('/vip');
      return;
    }

    // Short-circuit: if the user already has enough coins, skip the paywall
    // modal entirely and unlock immediately. Fewer taps for the common case.
    if (ep.access === 'coin') {
      const cost = ep.coinPrice ?? playerMonet?.defaultEpisodeCoinCost ?? 20;
      if (coins >= cost) {
        try {
          await unlockEpisode(ep.dramaId, ep.id, cost);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'unlock_failed';
          Alert.alert('Unlock failed', msg, [{ text: 'OK' }]);
        }
        return;
      }
    }

    // Pre-compute daily-remaining so if the user ultimately bounces the paywall
    // and lands on the ad-prompt, the counter is accurate from the first paint.
    let remaining = 0;
    let limit = playerMonet?.dailyLimitPerUser ?? 5;
    let canShowAd = false;
    try {
      const settings = await getMonetizationSettings();
      limit = settings.dailyLimitPerUser;
      if (settings.rewardedAdEnabled && settings.allowEpisodeUnlockViaAd) {
        const session = await getSession();
        if (session) {
          remaining = await rewardedAds.dailyRewardsRemaining(session.userId, limit, settings.adCapResetHours);
          canShowAd = true;
        }
      }
    } catch { /* leave remaining=0 */ }

    // Stash ad-prompt params so the paywall's onClose can promote them.
    setUnlockPrompt({
      open: false,
      episodeIndex: epIndex,
      dailyRemaining: remaining,
      dailyLimit: limit,
      episodesUnlockedPerAd: playerMonet?.episodesUnlockedPerAd ?? 1,
      watchingAd: false,
      canShowAfterPaywall: canShowAd,
    });
    setPaywallOpen(true);
  };

  const handlePaywallClose = () => {
    setPaywallOpen(false);
    // If ads are available, chain into the secondary "Watch free" modal.
    // Short delay lets the paywall finish its fade-out before the next modal
    // fades in — otherwise iOS stacks two Modal instances awkwardly.
    if (unlockPrompt.canShowAfterPaywall) {
      setTimeout(() => setUnlockPrompt((s) => ({ ...s, open: true })), 180);
    }
  };

  const closeUnlockPrompt = () => setUnlockPrompt((s) => ({ ...s, open: false }));

  const handleUnlockViaAd = async () => {
    const idx = unlockPrompt.episodeIndex;
    const ep = episodes[idx];
    if (!ep) return;
    setUnlockPrompt((s) => ({ ...s, watchingAd: true }));
    const wasPlaying = !paused;
    setPaused(true);
    try {
      const result = await rewardedAds.showRewardedAd({ unit: 'episode_unlock', episodeId: ep.id });
      if (!result.granted) {
        Alert.alert('Ad reward failed', failureReason(result.reason));
        setUnlockPrompt((s) => ({ ...s, watchingAd: false }));
        if (wasPlaying) setPaused(false);
        return;
      }
      const session = await getSession();
      if (session) await useAppStore.getState().hydrateFromServices(session.userId);
      setUnlockPrompt((s) => ({ ...s, open: false, watchingAd: false }));
      if (wasPlaying) setPaused(false);
    } catch {
      Alert.alert('Ad reward failed', 'Please try again in a moment.');
      setUnlockPrompt((s) => ({ ...s, watchingAd: false }));
      if (wasPlaying) setPaused(false);
    }
  };

  const handleUnlockViaCoins = async () => {
    const idx = unlockPrompt.episodeIndex;
    const ep = episodes[idx];
    if (!ep) return;
    const cost = ep.coinPrice ?? playerMonet?.defaultEpisodeCoinCost ?? 20;
    if (coins < cost) {
      // Remember what the user wanted so we can auto-finish the unlock when
      // they return from the coin store with a topped-up balance.
      pendingCoinUnlockRef.current = { dramaId: ep.dramaId, episodeId: ep.id, cost };
      setUnlockPrompt((s) => ({ ...s, open: false }));
      router.push('/coin-store');
      return;
    }
    setUnlockPrompt((s) => ({ ...s, open: false }));
    try {
      await unlockEpisode(ep.dramaId, ep.id, cost);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unlock_failed';
      Alert.alert('Unlock failed', msg, [{ text: 'OK' }]);
    }
  };

  const handleGoVipFromModal = () => {
    setUnlockPrompt((s) => ({ ...s, open: false }));
    router.push('/vip');
  };

  // Human-friendly messages for the RewardResult.reason codes.
  const failureReason = (reason?: string): string => {
    switch (reason) {
      case 'daily_limit': return "You've used all your free unlocks for today. Come back tomorrow.";
      case 'no_fill': return 'No ads available right now. Try again in a minute.';
      case 'not_eligible': return "This episode can't be unlocked with an ad.";
      case 'verification_failed': return "We couldn't verify the reward. Please try again.";
      default: return 'Please try again.';
    }
  };

  const goToNext = async () => {
    if (activeIndex >= episodes.length - 1) return;
    const next = activeIndex + 1;
    listRef.current?.scrollToIndex({ index: next, animated: true });
    setActiveIndex(next);
  };

  /**
   * Show an interstitial while the video is paused, then resume. Used by
   * all three slots (pre-roll / mid-roll / inter-episode) so the video
   * never plays unmuted behind the AdMob overlay AND we don't trip over
   * ref.seek() calls that were breaking the second mid-roll.
   */
  const showInterstitialWithPause = async (episodeAdFree: boolean) => {
    const wasPaused = paused;
    setPaused(true);
    try {
      await interstitialAds.maybeShow({ isVip: vipActive, episodeAdFree });
    } catch {
      /* ad is best-effort — never block playback */
    }
    // Only auto-resume if the user wasn't already paused before the ad.
    if (!wasPaused) setPaused(false);
  };

  /** Fire a pre-roll ad before the active episode starts. Called from onLoad. */
  const triggerPreRoll = async (ep: Episode) => {
    if (prerollFiredRef.current[ep.id]) return;
    prerollFiredRef.current[ep.id] = true;
    if (adFreeEpisodes.includes(ep.id)) return;
    await showInterstitialWithPause(unlockedEpisodes.includes(ep.id));
  };

  /** Fire a mid-roll ad ~halfway through the active episode. Called from onProgress. */
  const triggerMidRoll = async (ep: Episode) => {
    if (midrollFiredRef.current[ep.id]) return;
    midrollFiredRef.current[ep.id] = true;
    if (adFreeEpisodes.includes(ep.id)) return;
    await showInterstitialWithPause(unlockedEpisodes.includes(ep.id));
  };

  const activeEpisode = episodes[activeIndex];

  // Resolved URI for an episode. Empty string while no URL is available yet.
  const sourceFor = (ep: Episode) => {
    // Prefer the local sandbox file when the episode has been downloaded —
    // it plays without any network at all (works in airplane mode).
    const url = offlineUrls[ep.id] || (typeof ep.videoUrl === 'string' ? ep.videoUrl : '') || signedUrls[ep.id] || '';
    if (__DEV__ && !url) console.log(`[player] no URL for ep ${ep.id} "${ep.title}" — videoUrl="${ep.videoUrl}" signed=${!!signedUrls[ep.id]}`);
    return url;
  };

  // Mount players for the previous, active and next episodes. Neighbours stay
  // paused and invisible but load + buffer in the background, so a swipe just
  // switches which one is visible and playing. Kept at three: every extra
  // player is another native AVPlayer created and torn down while swiping.
  // The active one renders last (on top).
  const playerEpisodes = [activeIndex - 1, activeIndex + 1, activeIndex]
    .filter((i) => i >= 0 && i < episodes.length && isUnlocked(i) && !!sourceFor(episodes[i]))
    .map((i) => episodes[i]);

  // Give newly mounted players a fresh token and forget any position/duration
  // left over from a previous mount of the same episode.
  const nextTokens: Record<string, number> = {};
  for (const ep of playerEpisodes) {
    const existing = mountTokensRef.current[ep.id];
    if (existing !== undefined) {
      nextTokens[ep.id] = existing;
    } else {
      nextTokens[ep.id] = ++tokenCounterRef.current;
      delete positionsRef.current[ep.id];
      delete durationsRef.current[ep.id];
    }
  }
  mountTokensRef.current = nextTokens;
  const firstFrameDrawn = isReady(activeEpisode.id);
  // No poster overlay — black background holds until the video's first frame,
  // which arrives quickly thanks to cache-first preloading.
  const showSpinner = !firstFrameDrawn && hasSwitched && isUnlocked(activeIndex);

  const trackFor = (ep: Episode, event: analytics.PlaybackEventName, extra?: Partial<analytics.PlaybackEvent>) => {
    if (!drama) return;
    analytics.track({
      sessionId: sessionIdRef.current,
      dramaId: drama.id,
      episodeId: ep.id,
      episodeNumber: ep.number,
      event,
      ...extra,
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar style="light" hidden={!controlsVisible} />

      {/* === Persistent video + poster layer ===
          Lives OUTSIDE the virtualized FlatList so iOS AVPlayerLayer has a
          stable native backing view that doesn't get collapsed/re-parented. */}
      <View
        style={StyleSheet.absoluteFill}
        collapsable={false}
        pointerEvents="none"
      >
        {/* Spinner while a swiped-to episode loads. */}
        {showSpinner ? (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : null}

        {playerEpisodes.map((ep) => {
          const isActive = ep.id === activeEpisode.id;
          // Position each pre-mounted video at its absolute slot in the
          // episodes list, then translate by -scrollY so that as the user
          // drags the pager the videos physically slide with the finger.
          // Active video sits at translateY = 0 when the pager is at rest.
          const epIndex = episodes.indexOf(ep);
          const translateY = RNAnimated.subtract(
            new RNAnimated.Value(epIndex * SCREEN_HEIGHT),
            scrollY,
          );
          return (
            <RNAnimated.View
              key={`${ep.id}:${mountTokensRef.current[ep.id]}`}
              style={[StyleSheet.absoluteFill, { transform: [{ translateY }] }]}
              collapsable={false}
            >
              <Video
                ref={(r) => { videoRefs.current[ep.id] = r; }}
                source={{
                  uri: sourceFor(ep),
                  // Force HLS type when the URL is the hls-playlist proxy
                  // or a direct .m3u8 — react-native-video auto-detects
                  // from the extension, but our proxy URL ends in
                  // ?token=... so we have to hint explicitly.
                  type:
                    (/\/hls-playlist(\?|$)/.test(sourceFor(ep)) || /\.m3u8(\?|$)/.test(sourceFor(ep)))
                      ? 'm3u8'
                      : undefined,
                  bufferConfig: BUFFER_CONFIG,
                  // Metadata backs Android MediaSession notifications + iOS
                  // Now Playing Center / Control Center. Declared on every
                  // source so when a preloaded neighbour becomes active the
                  // notification already has the right content and doesn't
                  // flicker through a blank state. `showNotificationControls`
                  // below ensures only the ACTIVE player publishes.
                  metadata: {
                    title: drama.title,
                    subtitle: `Ep ${ep.number} · ${ep.title.replace(`Ep ${ep.number} · `, '')}`,
                    artist: drama.title,
                    description: ep.synopsis || drama.synopsis || '',
                    // Prefer the 3:4 cover (R2-hosted full-res) over the 9:16
                    // poster. Android's MediaStyle lock-screen art slot is
                    // roughly square — a 9:16 portrait gets heavily center-
                    // cropped AND upscaled, which reads as blurry. 3:4 fills
                    // the slot with minimal cropping, and the R2 source is
                    // native resolution so no interpolation. Fallbacks keep
                    // the slot populated if a drama hasn't been covered yet.
                    imageUri: drama.backdropUrl || drama.portraitUrl || drama.posterUrl || ep.thumbnailUrl || ep.posterUrl,
                  },
                }}
                style={StyleSheet.absoluteFill}
                // Only the active player owns the system-wide notification —
                // otherwise three mounted players fight over MediaSession and
                // the lock screen flickers between their metadata.
                showNotificationControls={isActive}
                // TextureView so hidden (opacity 0) neighbours don't bleed through on Android.
                viewType={Platform.OS === 'android' ? ViewType.TEXTURE : undefined}
                resizeMode="cover"
                paused={!isActive || paused}
                repeat={false}
                controls={false}
                // Sideloaded WebVTT / SRT subtitle tracks from the CMS. Each
                // track's `language` must match the `selectedTextTrack` value
                // below for the picker to activate it. The array is memoised
                // in `textTracksByEpisodeId` above so iOS's AVPlayer doesn't
                // re-register the tracks on every re-render — otherwise the
                // chosen track flickers off every ~16ms.
                textTracks={textTracksByEpisodeId[ep.id] ?? EMPTY_TRACKS}
                // Off → DISABLED; otherwise match by ISO language code.
                // Memoised above so a re-render with an unchanged selection
                // passes the same object reference back to native.
                selectedTextTrack={selectedTextTrack as any}
                // Playback speed — 1.0 = normal. Persisted per-user in
                // AsyncStorage above.
                rate={playbackRate}
                // Quality: AUTO = ABR; RESOLUTION forces a specific rendition
                // height. HLS without matching rendition falls back to the
                // closest available — safe for single-variant streams too.
                selectedVideoTrack={
                  quality === 'Auto'
                    ? { type: SelectedVideoTrackType.AUTO }
                    : { type: SelectedVideoTrackType.RESOLUTION, value: parseInt(quality, 10) }
                }
                muted={false}
                playInBackground={false}
                playWhenInactive={false}
                onLoad={(d: OnLoadData) => {
                  durationsRef.current[ep.id] = d.duration;
                  if (isActive) durationRef.current = d.duration;
                  // Supabase-fetched seconds (active episode only) take priority,
                  // then the persisted store progress.
                  let resume = isActive ? resumeSecondsRef.current : 0;
                  if (resume === 0) {
                    const stored = useAppStore.getState().watchProgressMap[ep.id];
                    if (stored && !stored.completed && stored.progress > 0) {
                      resume = Math.floor(stored.progress * d.duration);
                    }
                  }
                  if (Number.isFinite(resume) && Number.isFinite(d.duration) && resume > 0 && resume < d.duration - 5) {
                    safeSeek(videoRefs.current[ep.id], resume);
                    positionsRef.current[ep.id] = resume;
                    if (isActive) currentTimeRef.current = resume;
                  }
                  // Pre-roll (slot 1 of 3). Fired once per mount for the
                  // active episode only; neighbours don't request ads.
                  if (isActive) { triggerPreRoll(ep); }
                }}
                onProgress={({ currentTime }: OnProgressData) => {
                  positionsRef.current[ep.id] = currentTime;
                  if (!isActive) return;
                  currentTimeRef.current = currentTime;
                  const d = durationRef.current;
                  if (d > 0) {
                    // Mid-roll (slot 2 of 3). Fire once per episode mount
                    // the first time we cross 50%. Scrubbing past the
                    // midpoint still counts — the user sees the ad once
                    // regardless of direction.
                    if (currentTime >= d * 0.5 && !midrollFiredRef.current[ep.id]) {
                      triggerMidRoll(ep);
                    }
                    // Skip the UI write while the user is scrubbing — the
                    // Scrubber component is driving `progress` from the drag
                    // position, and we don't want the video's current time to
                    // yank the thumb back under the finger.
                    if (!isScrubbingRef.current) {
                      setProgress(currentTime / d);
                      setCurrentTimeSec(currentTime);
                    }
                    if (!endedRef.current && currentTime >= d - 0.3) {
                      endedRef.current = true;
                      // Same guard as onEnd — don't auto-advance when the
                      // user has autoplay disabled. Without this, onProgress
                      // reaches the near-end threshold ~0.3s before onEnd
                      // fires and sneaks a goToNext() past the onEnd check.
                      if (useAppStore.getState().autoplayNext) {
                        goToNext();
                      }
                    }
                  }
                }}
                onReadyForDisplay={() => {
                  const token = mountTokensRef.current[ep.id];
                  setReadyIds((prev) => (prev[ep.id] === token ? prev : { ...prev, [ep.id]: token }));
                }}
                onEnd={() => {
                  if (!isActive) return;
                  trackFor(ep, 'playback_completed', { durationSeconds: Math.floor(durationRef.current) });
                  if (!endedRef.current) {
                    endedRef.current = true;
                    const isLastEpisode = activeIndex >= episodes.length - 1;
                    if (isLastEpisode) {
                      // Finale: surface the Support-Creator prompt at peak
                      // emotional investment. No next episode to autoplay.
                      setShowFinaleTipPrompt(true);
                    } else if (useAppStore.getState().autoplayNext) {
                      // Only auto-advance if the user has autoplay enabled.
                      // Otherwise the player stays on this episode and the
                      // "Swipe up for next episode" hint handles navigation.
                      goToNext();
                    }
                  }
                }}
                onError={(err: any) => {
                  setReadyIds((prev) => {
                    if (prev[ep.id] === undefined) return prev;
                    const next = { ...prev };
                    delete next[ep.id];
                    return next;
                  });
                  // If we had a signed URL it may have expired — evict and re-fetch.
                  if (signedUrls[ep.id]) {
                    streaming.evictCachedEpisodeUrl(ep.id);
                    setSignedUrls((prev) => { const next = { ...prev }; delete next[ep.id]; return next; });
                    streaming
                      .getSignedEpisodeUrl(ep.id)
                      .then((s) => setSignedUrls((prev) => ({ ...prev, [ep.id]: s.url })))
                      .catch(() => {});
                  }
                  trackFor(ep, 'playback_errored', {
                    errorCode: err?.error?.code ? String(err.error.code) : 'unknown',
                    payload: { message: err?.error?.errorString ?? null },
                  });
                }}
                onBuffer={({ isBuffering }: { isBuffering: boolean }) => {
                  if (!isActive) return;
                  trackFor(ep, isBuffering ? 'playback_buffered' : 'playback_resumed_buffer', {
                    positionSeconds: Math.floor(currentTimeRef.current),
                  });
                }}
                progressUpdateInterval={300}
                ignoreSilentSwitch="ignore"
              />
              {/* Custom subtitle overlay — only renders on the active player
                  to avoid wasting work on preloaded neighbours. iOS AVPlayer
                  ignores per-app subtitle font size, so we render our own. */}
              {isActive && parsedCues.length > 0 && (
                <SubtitleOverlay
                  cues={parsedCues}
                  positionSec={currentTimeSec}
                  fontSize={subtitleSize}
                />
              )}
            </RNAnimated.View>
          );
        })}
      </View>

      {/* === Transparent swipeable overlay list ===
          Items are transparent — the video shows through. Animated.FlatList
          so the Animated.event below can bind on the native thread and
          drive the per-video translateY at 60 fps during a drag. */}
      <RNAnimated.FlatList
        ref={listRef as any}
        data={episodes as any}
        keyExtractor={(e) => e.id}
        extraData={[downloadStates, savedEpisodes, activeIndex, progress, paused, viewCount, isScrubbing]}
        pagingEnabled
        // While the user is dragging the scrub bar, kill the pager's own scroll
        // response — otherwise the native vertical ScrollView tracks the finger
        // and the video "shifts" visually (bounce / rubber-band behaviour). The
        // Scrubber resumes paging as soon as the finger lifts.
        scrollEnabled={!isScrubbing}
        snapToInterval={SCREEN_HEIGHT}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: SCREEN_HEIGHT, offset: SCREEN_HEIGHT * index, index })}
        initialScrollIndex={activeIndex}
        onScrollBeginDrag={() => { userDraggedRef.current = true; }}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.y / SCREEN_HEIGHT);
          setActiveIndex(Math.max(0, Math.min(episodes.length - 1, i)));
        }}
        // Animated.event drives scrollY on the native thread so the video
        // transforms stay buttery smooth during a drag. The JS listener
        // preserves the existing "snap-to-page without momentum" fallback.
        onScroll={RNAnimated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          {
            useNativeDriver: true,
            listener: (e: any) => {
              if (!userDraggedRef.current) return;
              const y = e.nativeEvent.contentOffset.y;
              const i = Math.round(y / SCREEN_HEIGHT);
              if (Math.abs(y - i * SCREEN_HEIGHT) < 1 && i >= 0 && i < episodes.length) setActiveIndex(i);
            },
          },
        )}
        scrollEventThrottle={16}
        windowSize={3}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        // flex:1, not absoluteFill: an absolutely positioned pager stops paging on Android.
        style={{ flex: 1 }}
        renderItem={({ item, index }) => (
          <PlayerOverlay
            drama={drama}
            episode={item}
            isActive={index === activeIndex}
            isUnlocked={isUnlocked(index)}
            width={SCREEN_WIDTH}
            height={SCREEN_HEIGHT}
            progress={progress}
            paused={paused}
            viewCount={index === activeIndex ? viewCount : 0}
            isSaved={savedEpisodes.includes(item.id)}
            downloadState={downloadStates[item.id] ?? 'idle'}
            onRequestUnlock={() => requestUnlock(index)}
            onTogglePlay={() => setPaused((p) => !p)}
            onEpisodesPress={() => setEpisodesOpen(true)}
            onToggleDownload={() => {
              const state = useDownloadsStore.getState().states[item.id];
              if (state === 'downloading') return; // no cancel mid-flight; matches drama-detail UX
              if (state === 'done') { removeDownload(item.id); return; }
              // Pass the full episode list so smart-downloads can chain the
              // next undownloaded episode after this one finishes — same
              // behaviour as tapping the download icon on drama detail.
              startDownload({
                episode: item,
                dramaId: item.dramaId,
                dramaTitle: drama.title,
                // `episodes` is non-null past the isPlayerLoading early-return
                // above but TS can't narrow across the FlatList renderItem closure.
                siblings: episodes ?? undefined,
              });
            }}
            onToggleSave={() => toggleSaveEpisode(item.id, item.dramaId)}
            controlsVisible={controlsVisible}
            onShowControls={showControls}
            // "Unlock no Ads" chip — only show when the user is non-VIP
            // and hasn't already paid coins for this episode's ad-free
            // status. VIP = no chip (already ad-free everywhere).
            canRemoveAds={!vipActive && !unlockedEpisodes.includes(item.id) && !adFreeEpisodes.includes(item.id)}
            onRemoveAdsPress={() => setRemoveAdsOpen(true)}
            onSeekStart={() => {
              isScrubbingRef.current = true;
              setIsScrubbing(true);
            }}
            onSeekEnd={(fraction) => {
              const dur = durationsRef.current[item.id] ?? durationRef.current;
              isScrubbingRef.current = false;
              setIsScrubbing(false);
              if (dur > 0) {
                // Clamp a hair below the end so we don't accidentally trigger
                // the "video completed → goToNext" path on release at 1.0.
                const target = Math.min(dur - 0.5, Math.max(0, fraction * dur));
                safeSeek(videoRefs.current[item.id], target);
                positionsRef.current[item.id] = target;
                if (index === activeIndex) {
                  currentTimeRef.current = target;
                  setProgress(target / dur);
                  // Fresh scrub → let the end-of-video handler fire again if
                  // the user drags back past 95%.
                  endedRef.current = false;
                }
              }
            }}
          />
        )}
      />

      {/* Top bar + swipe hint — fade out during auto-hide */}
      <Animated.View style={[StyleSheet.absoluteFill, topBarAnimStyle]} pointerEvents={controlsVisible ? 'box-none' : 'none'}>
        <SafeAreaView edges={['top']} style={styles.topBar} pointerEvents="box-none">
          <View style={styles.topBarRow}>
            <Pressable onPress={() => router.back()} hitSlop={10} style={styles.iconBtn}>
              <Ionicons name="chevron-down" size={22} color={colors.text} />
            </Pressable>
            <Pressable onPress={() => router.push({ pathname: '/drama/[id]', params: { id: drama.id } })}>
              <Text variant="bodyBold" numberOfLines={1} style={{ maxWidth: SCREEN_WIDTH * 0.5 }}>
                {drama.title}
              </Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
              <CoinPill
                coins={coins}
                size="sm"
                lowThreshold={playerMonet?.minEpisodeCost}
                onPress={() => router.push('/coin-store')}
              />
              <Pressable onPress={() => setSettingsOpen(true)} hitSlop={10} style={styles.iconBtn}>
                <Ionicons name="settings-outline" size={20} color={colors.text} />
              </Pressable>
            </View>
          </View>
        </SafeAreaView>

        {/* Swipe hint */}
        <View style={[styles.swipeHint, { bottom: insets.bottom + 110 }]} pointerEvents="none">
          <Ionicons name="chevron-up" size={16} color="rgba(255,255,255,0.65)" />
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)' }}>Swipe up for next episode</Text>
        </View>
      </Animated.View>

      {/* "Unlock no Ads" — spend coins (or go VIP) to make THIS episode
          ad-free. Doesn't block playback; the user can keep watching
          with ads if they choose. */}
      <RemoveAdsModal
        visible={removeAdsOpen}
        episodeNumber={activeEpisode?.number ?? 0}
        cost={activeEpisode?.coinPrice ?? playerMonet?.defaultEpisodeCoinCost ?? 20}
        coinBalance={coins}
        busy={removeAdsBusy}
        onUnlockNoAds={async () => {
          if (!activeEpisode || removeAdsBusy) return;
          const cost = activeEpisode.coinPrice ?? playerMonet?.defaultEpisodeCoinCost ?? 20;
          setRemoveAdsBusy(true);
          try {
            await unlockEpisode(activeEpisode.dramaId, activeEpisode.id, cost, 'ad_removal');
            setRemoveAdsOpen(false);
            // Reset the per-episode ad gates so a mid-roll fired before
            // the purchase doesn't count — user paid, they shouldn't get
            // another interruption.
            if (activeEpisode?.id) {
              prerollFiredRef.current[activeEpisode.id] = true;
              midrollFiredRef.current[activeEpisode.id] = true;
            }
          } catch (e) {
            Alert.alert('Unlock failed', e instanceof Error ? e.message : 'Try again.');
          } finally {
            setRemoveAdsBusy(false);
          }
        }}
        onBuyCoins={() => { setRemoveAdsOpen(false); router.push('/coin-store'); }}
        onGoVip={() => { setRemoveAdsOpen(false); router.push('/vip'); }}
        onClose={() => setRemoveAdsOpen(false)}
      />

      {/* Primary paywall — opens first on every lock-tap. Users who dismiss
          fall through to the UnlockPromptModal below. */}
      <PaywallModal
        visible={paywallOpen}
        episodeNumber={episodes[unlockPrompt.episodeIndex]?.number ?? 0}
        posterUrl={drama?.posterUrl ?? ''}
        cost={episodes[unlockPrompt.episodeIndex]?.coinPrice ?? playerMonet?.defaultEpisodeCoinCost ?? 20}
        coinBalance={coins}
        onUseCoins={() => { setPaywallOpen(false); handleUnlockViaCoins(); }}
        onBuyCoins={() => {
          setPaywallOpen(false);
          // Mark intent: when the player regains focus after the user dismisses
          // the coin-store modal, open the ad prompt automatically.
          openAdPromptOnReturnRef.current = true;
          router.push('/coin-store');
        }}
        onGoVip={() => {
          setPaywallOpen(false);
          openAdPromptOnReturnRef.current = true;
          router.push('/vip');
        }}
        onClose={handlePaywallClose}
      />

      {/* Secondary "Watch for free" fallback — shown when the paywall is
          dismissed AND rewarded ads are available. ReelShort-style retention
          save. */}
      <UnlockPromptModal
        visible={unlockPrompt.open}
        episodeNumber={episodes[unlockPrompt.episodeIndex]?.number ?? 0}
        posterUrl={drama?.posterUrl ?? ''}
        dailyRemaining={unlockPrompt.dailyRemaining}
        dailyLimit={unlockPrompt.dailyLimit}
        episodesUnlockedPerAd={unlockPrompt.episodesUnlockedPerAd}
        watchingAd={unlockPrompt.watchingAd}
        onWatchAd={handleUnlockViaAd}
        onClose={closeUnlockPrompt}
      />

      {/* Settings modal */}
      <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSettingsOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.sheetHandle} />
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: spacing.sm }}
          >
          <Text variant="h3" style={{ marginBottom: spacing.lg }}>Playback settings</Text>

          <Text variant="caption" muted>QUALITY</Text>
          <View style={styles.chipsRow}>
            {/* Always show Auto; height chips come from the active episode's
                HLS master playlist. Single-variant stream or non-HLS source
                → Auto is the only chip, which is the honest picture. */}
            <Chip
              label="Auto"
              active={quality === 'Auto'}
              onPress={() => setQuality('Auto')}
            />
            {availableQualityHeights.map((h) => {
              const label = `${h}p`;
              return (
                <Chip
                  key={h}
                  label={label}
                  active={quality === label}
                  onPress={() => setQuality(label)}
                />
              );
            })}
          </View>

          <Text variant="caption" muted style={{ marginTop: spacing.lg }}>SPEED</Text>
          <View style={styles.chipsRow}>
            {/* 0.5–3.0x range matches DramaWave / ReelShort. Chip highlights
                when the active rate matches exactly — small floating-point
                tolerance not needed since values come from the chip itself. */}
            {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((r) => (
              <Chip
                key={r}
                label={r === 1 ? 'Normal' : `${r}x`}
                active={playbackRate === r}
                onPress={() => persistPlaybackRate(r)}
              />
            ))}
          </View>

          <Text variant="caption" muted style={{ marginTop: spacing.lg }}>SUBTITLES</Text>
          <View style={styles.chipsRow}>
            {/* "Off" is always present. Language chips come from the active
                episode's CMS subtitles — nothing hardcoded. If the episode
                has no subtitles uploaded, only "Off" renders. */}
            <Chip
              label="Off"
              active={subtitleCode === null}
              onPress={() => persistSubtitleCode(null)}
            />
            {(activeEpisode.subtitles ?? []).map((s) => (
              <Chip
                key={s.code}
                label={s.label}
                active={subtitleCode === s.code}
                onPress={() => persistSubtitleCode(s.code)}
              />
            ))}
          </View>

          {/* Font size row only when a subtitle is actually selected — hides
              a redundant control when captions are off. */}
          {subtitleCode !== null && (
            <>
              <Text variant="caption" muted style={{ marginTop: spacing.lg }}>SUBTITLE SIZE</Text>
              <View style={styles.chipsRow}>
                {[
                  { label: 'Small', px: 12 },
                  { label: 'Default', px: 16 },
                  { label: 'Large', px: 22 },
                  { label: 'Extra Large', px: 28 },
                ].map((s) => (
                  <Chip
                    key={s.px}
                    label={s.label}
                    active={subtitleSize === s.px}
                    onPress={() => persistSubtitleSize(s.px)}
                  />
                ))}
              </View>
            </>
          )}

          <Button title="Done" variant="primary" fullWidth size="md" onPress={() => setSettingsOpen(false)} style={{ marginTop: spacing.xl }} />
          </ScrollView>
        </View>
      </Modal>

      {/* Episodes sheet */}
      <Modal visible={episodesOpen} transparent animationType="slide" onRequestClose={() => setEpisodesOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setEpisodesOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16, maxHeight: SCREEN_HEIGHT * 0.75 }]}>
          <View style={styles.sheetHandle} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text variant="h3">Episodes</Text>
            <Text variant="caption" muted>{episodes.length} total</Text>
          </View>
          <ScrollView style={{ marginTop: spacing.md }}>
            <View style={styles.epGrid}>
              {episodes.map((ep, i) => {
                const unlocked = isUnlocked(i);
                const active = i === activeIndex;
                return (
                  <Pressable
                    key={ep.id}
                    onPress={() => {
                      setEpisodesOpen(false);
                      setTimeout(() => {
                        listRef.current?.scrollToIndex({ index: i, animated: true });
                        setActiveIndex(i);
                      }, 150);
                    }}
                    style={[styles.epCell, active && { backgroundColor: colors.brand, borderColor: colors.brand }]}
                  >
                    <Text variant="bodyBold" style={{ color: active ? colors.text : colors.text }}>
                      {ep.number}
                    </Text>
                    {!unlocked ? (
                      <Ionicons
                        name={ep.access === 'vip' ? 'star' : 'lock-closed'}
                        size={10}
                        color={ep.access === 'vip' ? colors.gold : colors.textMuted}
                        style={{ position: 'absolute', top: 4, right: 4 }}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Finale creator-tip prompt. Rendered inside the player root so it
          overlays the paused final frame on phone + tablet + TV (TV goes
          through TabletPlayerShell which wraps PlayerScreen in a 9:16 box
          — the overlay fills that box). Dismissible via "Not now". */}
      {showFinaleTipPrompt ? (
        <SupportCreatorPrompt
          drama={drama}
          variant="overlay"
          onDismiss={() => setShowFinaleTipPrompt(false)}
        />
      ) : null}
    </View>
  );
}

/**
 * Tablets host the same player in a 9:16 column with side panels; phones get
 * the original full-screen player, unchanged.
 */
export default function PlayerRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletPlayerShell player={<PlayerScreen />} /> : <PlayerScreen />;
}
