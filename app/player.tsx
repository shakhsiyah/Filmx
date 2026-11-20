import React, { useCallback, useEffect, useRef, useState } from 'react';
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
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Video, { VideoRef, OnProgressData, OnLoadData, ViewType } from 'react-native-video';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { CoinPill } from '@/components/drama/CoinPill';
import { Chip } from '@/components/ui/Chip';
import { PlayerOverlay } from '@/components/player/PlayerOverlay';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import type { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import * as viewing from '@/services/viewing';
import * as streaming from '@/services/streaming';
import * as analytics from '@/services/analytics';
import { getSession } from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// How often to flush watch progress to Supabase.
const WATCH_HEARTBEAT_MS = 10_000;

// Player buffering (applied on Android/ExoPlayer). Up to four players are
// mounted at once (previous, active, next two), so keep each one's buffer small
// to limit memory on low-end phones, and start playback after 1s of buffered
// video instead of ExoPlayer's default 2.5s so episodes begin sooner.
// Module-level constant so the object identity is stable across renders.
const BUFFER_CONFIG = {
  minBufferMs: 5_000,
  maxBufferMs: 15_000,
  bufferForPlaybackMs: 1_000,
  bufferForPlaybackAfterRebufferMs: 2_000,
};

export default function PlayerScreen() {
  const insets = useSafeAreaInsets();
  const { dramaId, episodeNumber } = useLocalSearchParams<{ dramaId: string; episodeNumber?: string }>();

  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const listRef = useRef<FlatList>(null);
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
  const userDraggedRef = useRef(false);
  // Stall watchdog: whether the active episode has actually started moving since
  // it became active, and where it was at that moment.
  const activeStartedRef = useRef(false);
  const activeStartPosRef = useRef(0);
  const pausedRef = useRef(false);
  const readyRef = useRef<Record<string, number>>({}); // mirror of readyIds for timers
  const [, forceRender] = useState(0);
  const currentTimeRef = useRef(0);        // seconds, updated by onProgress
  const lastFlushedTimeRef = useRef(0);    // last currentTime we pushed to Supabase
  const endedRef = useRef(false);
  const sessionIdRef = useRef(analytics.createPlaybackSessionId());

  // Flush analytics on unmount so we don't drop the last batch.
  useEffect(() => () => { analytics.flushAnalytics(); }, []);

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
  useEffect(() => {
    if (!dramaId) return;
    let cancelled = false;
    (async () => {
      try {
        const [d, eps] = await Promise.all([
          content.getDrama(dramaId),
          content.listEpisodes(dramaId),
        ]);
        if (cancelled) return;
        setDrama(d);
        setEpisodes(eps);
        const startIndex = Math.max(0, eps.findIndex((e) => e.number === Number(episodeNumber ?? '1')));
        setActiveIndex(startIndex === -1 ? 0 : startIndex);

        // Pre-warm signed URLs for the starting episode and the next few so the
        // Edge Function is hot before the user starts swiping. This turns a 20-30s
        // cold start into a one-time cost paid while the user watches ep1, not while
        // they wait for ep2/ep3 to load.
        const idx = startIndex === -1 ? 0 : startIndex;
        const warmEnd = Math.min(eps.length, idx + 5);
        for (let i = idx; i < warmEnd; i++) {
          streaming.prefetchEpisodeUrl(eps[i].id);
        }
      } catch (e) {
        if (!cancelled) {
          setDrama(null);
          setEpisodes([]);
          if (__DEV__) console.warn('Player fetch failed', e);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [dramaId, episodeNumber]);

  const coins = useAppStore((s) => s.user.coins);
  const vipActive = useAppStore((s) => s.user.vipStatus === 'active');
  const unlockedEpisodes = useAppStore((s) => s.unlockedEpisodes);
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
  const favorites = useAppStore((s) => s.favorites);
  const watchlist = useAppStore((s) => s.watchlist);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);

  const [viewCount, setViewCount] = useState(0);
  const viewIncrementedRef = useRef(false);

  const [quality, setQuality] = useState<'Auto' | '1080p' | '720p' | '480p'>('Auto');
  const [subtitle, setSubtitle] = useState<string>('English');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  pausedRef.current = paused;
  const [progress, setProgress] = useState(0);
  // Episodes whose player has drawn its first frame. Preloaded neighbours get
  // here while hidden, so swiping to them shows video immediately.
  const [readyIds, setReadyIds] = useState<Record<string, number>>({});
  const isReady = (id: string) =>
    readyIds[id] !== undefined && readyIds[id] === mountTokensRef.current[id];
  // Per-episode signed URL cache — keyed by episode ID so going back to a
  // previously-visited episode reuses the fetched URL immediately instead of
  // waiting 30s for a new Edge Function call.
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [resumeSeconds, setResumeSeconds] = useState(0);
  const resumeSecondsRef = useRef(0);

  // Fetch signed URL + resume position when the active episode changes.
  // Also preload the next episode's URL so swipe-up is instant.
  useEffect(() => {
    const ep = episodes?.[activeIndex];
    if (!ep) return;
    let cancelled = false;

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
      videoRefs.current[ep.id]?.seek(0);
      pos = 0;
      positionsRef.current[ep.id] = 0;
    }
    durationRef.current = dur;
    currentTimeRef.current = pos;
    lastFlushedTimeRef.current = pos;
    setProgress(dur > 0 ? pos / dur : 0);

    // Safety net: if the player reports ready but hasn't started moving a few
    // seconds after the episode became active (a stalled player shows a black
    // or frozen picture), remount it once. The poster covers it while it
    // reloads, and it resumes from the same position.
    activeStartedRef.current = false;
    activeStartPosRef.current = pos;
    const watchdog = setTimeout(() => {
      if (cancelled || activeStartedRef.current || pausedRef.current) return;
      const token = mountTokensRef.current[ep.id];
      if (token === undefined || readyRef.current[ep.id] !== token) return; // still loading, or no player
      mountTokensRef.current[ep.id] = ++tokenCounterRef.current;
      forceRender((n) => n + 1);
    }, 4000);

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
          // Non-2xx from the Edge Function is an expected outcome when the user
          // isn't authenticated, the episode isn't published, or they lack access.
          // The Video falls back to its poster and onError triggers a retry later;
          // we don't surface these as warnings because they're not actionable here.
          const msg = e instanceof Error ? e.message : String(e);
          const expected = msg.includes('non-2xx') || msg.includes('FunctionsHttpError');
          if (__DEV__ && !expected) console.warn('sign-url failed', e);
        }
      }

      // 1b. Resolve URLs for the neighbours too, so their players can mount and
      // buffer in the background (fire-and-forget; failures just skip preload).
      for (const n of [episodes?.[activeIndex + 1], episodes?.[activeIndex + 2], episodes?.[activeIndex - 1]]) {
        if (!n || !shouldSignEpisode(n)) continue;
        streaming
          .getSignedEpisodeUrl(n.id)
          .then((s) => setSignedUrls((prev) => (prev[n.id] === s.url ? prev : { ...prev, [n.id]: s.url })))
          .catch(() => {});
      }

      // 2. Resume position from watch_history.
      try {
        const session = await getSession();
        if (session && !cancelled) {
          const rows = await viewing.listWatchHistory(session.userId, 50);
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
              durationRef.current > 0 &&
              match.progress_seconds < durationRef.current - 5 &&
              (positionsRef.current[ep.id] ?? 0) < 1
            ) {
              videoRefs.current[ep.id]?.seek(match.progress_seconds);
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

      // 4. Warm the URL three ahead, so the next preloaded player can mount
      // right away after the following swipe.
      const ahead = episodes?.[activeIndex + 3];
      if (ahead && shouldSignEpisode(ahead)) streaming.prefetchEpisodeUrl(ahead.id);
    })();

    return () => { cancelled = true; clearTimeout(watchdog); };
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
      viewing
        .recordWatchProgress({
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
    viewing.incrementViewCount(ep.id).then((n) => setViewCount(n)).catch(() => {});
    analytics.track({
      sessionId: sessionIdRef.current,
      dramaId: drama.id,
      episodeId: ep.id,
      episodeNumber: ep.number,
      event: 'playback_started',
      durationSeconds: Math.floor(durationRef.current),
    });
  }, [activeIndex, activeReady, episodes, drama]);

  if (episodes === null) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.brand} />
      </SafeAreaView>
    );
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

  const requestUnlock = (epIndex: number) => {
    const ep = episodes[epIndex];
    if (!ep) return;
    if (ep.access === 'vip') {
      router.push('/vip');
      return;
    }
    const cost = ep.coinPrice ?? 15;
    if (coins < cost) {
      Alert.alert('Not enough coins', `You need ${cost} coins. Top up your wallet to continue watching.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Buy coins', onPress: () => router.push('/coin-store') },
      ]);
      return;
    }
    Alert.alert('Unlock episode', `Spend ${cost} coins to unlock Ep ${ep.number}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlock',
        onPress: async () => {
          try {
            await unlockEpisode(ep.dramaId, ep.id, cost);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'unlock_failed';
            Alert.alert('Unlock failed', msg, [{ text: 'OK' }]);
          }
        },
      },
    ]);
  };

  const goToNext = () => {
    if (activeIndex < episodes.length - 1) {
      const next = activeIndex + 1;
      listRef.current?.scrollToIndex({ index: next, animated: true });
      setActiveIndex(next);
    }
  };

  const activeEpisode = episodes[activeIndex];

  // Resolved URI for an episode. Empty string while no URL is available yet.
  const sourceFor = (ep: Episode) =>
    (typeof ep.videoUrl === 'string' ? ep.videoUrl : '') || signedUrls[ep.id] || '';

  // Mount players for the previous, active and next two episodes. Neighbours
  // stay paused and invisible but load + buffer in the background, so a swipe
  // just switches which one is visible and playing — even two quick swipes in a
  // row. The active one renders last (on top).
  const playerEpisodes = [activeIndex - 1, activeIndex + 2, activeIndex + 1, activeIndex]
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
      <StatusBar style="light" hidden={false} />

      {/* === Persistent video + poster layer ===
          Lives OUTSIDE the virtualized FlatList so iOS AVPlayerLayer has a
          stable native backing view that doesn't get collapsed/re-parented. */}
      <View
        style={StyleSheet.absoluteFill}
        collapsable={false}
        pointerEvents="none"
      >
        {/* Poster shown until the active episode's first frame is drawn. */}
        {!firstFrameDrawn ? (
          <Image
            source={{ uri: activeEpisode.posterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        ) : null}

        {playerEpisodes.map((ep) => {
          const isActive = ep.id === activeEpisode.id;
          return (
            <View
              key={`${ep.id}:${mountTokensRef.current[ep.id]}`}
              style={[StyleSheet.absoluteFill, { opacity: isActive ? 1 : 0 }]}
              collapsable={false}
            >
              <Video
                ref={(r) => { videoRefs.current[ep.id] = r; }}
                source={{ uri: sourceFor(ep), bufferConfig: BUFFER_CONFIG }}
                style={StyleSheet.absoluteFill}
                // TextureView so hidden (opacity 0) neighbours don't bleed through on Android.
                viewType={Platform.OS === 'android' ? ViewType.TEXTURE : undefined}
                resizeMode="cover"
                paused={!isActive || paused}
                repeat={false}
                controls={false}
                muted={false}
                playInBackground={false}
                playWhenInactive={false}
                onLoad={(d: OnLoadData) => {
                  durationsRef.current[ep.id] = d.duration;
                  if (isActive) durationRef.current = d.duration;
                  // Supabase-fetched seconds (active episode only) take priority,
                  // then the persisted store progress.
                  let resume = isActive ? resumeSecondsRef.current : 0;
                  if (resume === 0 && (positionsRef.current[ep.id] ?? 0) > 0) {
                    resume = positionsRef.current[ep.id]; // remounted by the stall watchdog
                  }
                  if (resume === 0) {
                    const stored = useAppStore.getState().watchProgressMap[ep.id];
                    if (stored && !stored.completed && stored.progress > 0) {
                      resume = Math.floor(stored.progress * d.duration);
                    }
                  }
                  if (resume > 0 && resume < d.duration - 5) {
                    videoRefs.current[ep.id]?.seek(resume);
                    positionsRef.current[ep.id] = resume;
                    if (isActive) currentTimeRef.current = resume;
                  }
                }}
                onProgress={({ currentTime }: OnProgressData) => {
                  positionsRef.current[ep.id] = currentTime;
                  if (!isActive) return;
                  if (!activeStartedRef.current && Math.abs(currentTime - activeStartPosRef.current) > 0.1) {
                    activeStartedRef.current = true;
                  }
                  currentTimeRef.current = currentTime;
                  const d = durationRef.current;
                  if (d > 0) {
                    setProgress(currentTime / d);
                    if (!endedRef.current && currentTime >= d - 0.3) {
                      endedRef.current = true;
                      goToNext();
                    }
                  }
                }}
                onReadyForDisplay={() => {
                  const token = mountTokensRef.current[ep.id];
                  readyRef.current[ep.id] = token;
                  setReadyIds((prev) => (prev[ep.id] === token ? prev : { ...prev, [ep.id]: token }));
                }}
                onEnd={() => {
                  if (!isActive) return;
                  trackFor(ep, 'playback_completed', { durationSeconds: Math.floor(durationRef.current) });
                  if (!endedRef.current) {
                    endedRef.current = true;
                    goToNext();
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
            </View>
          );
        })}
      </View>

      {/* === Transparent swipeable overlay list ===
          Items are transparent — the video shows through. */}
      <FlatList
        ref={listRef}
        data={episodes}
        keyExtractor={(e) => e.id}
        extraData={[favorites, watchlist, activeIndex, progress, paused, viewCount]}
        pagingEnabled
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
        // A slow drag released right on a page can end without momentum, so
        // onMomentumScrollEnd never fires. Also switch whenever a user scroll
        // comes to rest exactly on a page (setState with the same index is a no-op).
        onScroll={(e) => {
          if (!userDraggedRef.current) return;
          const y = e.nativeEvent.contentOffset.y;
          const i = Math.round(y / SCREEN_HEIGHT);
          if (Math.abs(y - i * SCREEN_HEIGHT) < 1 && i >= 0 && i < episodes.length) setActiveIndex(i);
        }}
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
            isLiked={favorites.includes(item.dramaId)}
            isSaved={watchlist.includes(item.dramaId)}
            onRequestUnlock={() => requestUnlock(index)}
            onTogglePlay={() => setPaused((p) => !p)}
            onEpisodesPress={() => setEpisodesOpen(true)}
            onToggleLike={() => toggleFavorite(item.dramaId)}
            onToggleSave={() => toggleWatchlist(item.dramaId)}
          />
        )}
      />

      {/* Top floating bar */}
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
            <CoinPill coins={coins} size="sm" onPress={() => router.push('/coin-store')} />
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

      {/* Settings modal */}
      <Modal visible={settingsOpen} transparent animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSettingsOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.sheetHandle} />
          <Text variant="h3" style={{ marginBottom: spacing.lg }}>Playback settings</Text>

          <Text variant="caption" muted>QUALITY</Text>
          <View style={styles.chipsRow}>
            {(['Auto', '1080p', '720p', '480p'] as const).map((q) => (
              <Chip key={q} label={q} active={quality === q} onPress={() => setQuality(q)} />
            ))}
          </View>

          <Text variant="caption" muted style={{ marginTop: spacing.lg }}>SUBTITLES</Text>
          <View style={styles.chipsRow}>
            {['Off', 'English', 'Spanish', 'French', 'Portuguese'].map((s) => (
              <Chip key={s} label={s} active={subtitle === s} onPress={() => setSubtitle(s)} />
            ))}
          </View>

          <Button title="Done" variant="primary" fullWidth size="md" onPress={() => setSettingsOpen(false)} style={{ marginTop: spacing.xl }} />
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
    </View>
  );
}

const styles = StyleSheet.create({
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
});
