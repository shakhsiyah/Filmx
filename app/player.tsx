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
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Video, { VideoRef, OnProgressData, OnLoadData } from 'react-native-video';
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

export default function PlayerScreen() {
  const insets = useSafeAreaInsets();
  const { dramaId, episodeNumber } = useLocalSearchParams<{ dramaId: string; episodeNumber?: string }>();

  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const listRef = useRef<FlatList>(null);
  const videoRef = useRef<VideoRef>(null);
  const durationRef = useRef(0);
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
    if (ep.access === 'coins' && !unlockedEpisodes.includes(ep.id)) return false;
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
  const [progress, setProgress] = useState(0);
  const [firstFrameDrawn, setFirstFrameDrawn] = useState(false);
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
    setProgress(0);
    setFirstFrameDrawn(false);
    setViewCount(0);
    viewIncrementedRef.current = false;
    endedRef.current = false;
    currentTimeRef.current = 0;
    lastFlushedTimeRef.current = 0;

    (async () => {
      // 1. Signed URL — getSignedEpisodeUrl now caches + deduplicates, so this
      // is instant on revisit and shares the in-flight promise with any concurrent
      // prefetch calls. Store the result regardless of `cancelled` so going back
      // to this episode later finds the URL ready in signedUrls state.
      // Skip the Edge Function entirely when the episode already has a direct
      // URL from Payload — the Video component will use ep.videoUrl via videoSource.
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

      // 2. Resume position from watch_history.
      try {
        const session = await getSession();
        if (session && !cancelled) {
          const rows = await viewing.listWatchHistory(session.userId, 50);
          const match = rows.find((r) => r.episode_id === ep.id);
          if (match && !match.completed && match.progress_seconds > 0) {
            resumeSecondsRef.current = match.progress_seconds;
            setResumeSeconds(match.progress_seconds);
            // If onLoad already fired (video buffered before history fetch returned),
            // seek now — otherwise onLoad will pick it up from the ref.
            if (durationRef.current > 0 && match.progress_seconds < durationRef.current - 5) {
              videoRef.current?.seek(match.progress_seconds);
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

      // 4. Preload adjacent episode signed URLs so both swipe directions are instant.
      const next = episodes?.[activeIndex + 1];
      if (next) streaming.prefetchEpisodeUrl(next.id);
      const prev = episodes?.[activeIndex - 1];
      if (prev) streaming.prefetchEpisodeUrl(prev.id);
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
  const activeUnlocked = isUnlocked(activeIndex);
  // The resolved URI for the active episode. Empty string when no URL is available yet.
  const videoSource = (typeof activeEpisode.videoUrl === 'string' ? activeEpisode.videoUrl : '')
    || signedUrls[activeEpisode.id]
    || '';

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
        {/* Poster shown while the video is loading/buffering, regardless of whether
            videoUrl is set. Hides only after the first frame is drawn so the user
            never sees a blank black screen during source switches (e.g. swiping back). */}
        {!firstFrameDrawn ? (
          <Image
            source={{ uri: activeEpisode.posterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        ) : null}

        {/* Only mount Video when we have a valid source — avoids a 20-30s hang
            caused by AVPlayer trying to load an empty URI and timing out. */}
        {activeUnlocked && videoSource ? (
          <View style={StyleSheet.absoluteFill} collapsable={false}>
            <Video
              ref={videoRef}
              source={{ uri: videoSource }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              paused={paused}
              repeat={false}
              controls={false}
              muted={false}
              playInBackground={false}
              playWhenInactive={false}
              onLoad={(d: OnLoadData) => {
                durationRef.current = d.duration;
                // Supabase-fetched seconds (set async) take priority.
                // Fall back to persisted store progress — by the time onLoad fires
                // (video has buffered, typically seconds after mount), AsyncStorage
                // has fully rehydrated the store, so this read is always up-to-date.
                let resume = resumeSecondsRef.current;
                if (resume === 0) {
                  const ep = episodes?.[activeIndex];
                  const stored = ep
                    ? useAppStore.getState().watchProgressMap[ep.id]
                    : null;
                  if (stored && !stored.completed && stored.progress > 0) {
                    resume = Math.floor(stored.progress * d.duration);
                  }
                }
                if (resume > 0 && resume < d.duration - 5) {
                  videoRef.current?.seek(resume);
                  currentTimeRef.current = resume;
                }
              }}
              onProgress={({ currentTime }: OnProgressData) => {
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
                setFirstFrameDrawn(true);
                const ep = episodes?.[activeIndex];
                // Increment view count once per episode load.
                if (ep && !viewIncrementedRef.current) {
                  viewIncrementedRef.current = true;
                  viewing.incrementViewCount(ep.id).then((n) => setViewCount(n)).catch(() => {});
                }
                if (ep && drama) {
                  analytics.track({
                    sessionId: sessionIdRef.current,
                    dramaId: drama.id,
                    episodeId: ep.id,
                    episodeNumber: ep.number,
                    event: 'playback_started',
                    durationSeconds: Math.floor(durationRef.current),
                  });
                }
              }}
              onEnd={() => {
                const ep = episodes?.[activeIndex];
                if (ep && drama) {
                  analytics.track({
                    sessionId: sessionIdRef.current,
                    dramaId: drama.id,
                    episodeId: ep.id,
                    episodeNumber: ep.number,
                    event: 'playback_completed',
                    durationSeconds: Math.floor(durationRef.current),
                  });
                }
                if (!endedRef.current) {
                  endedRef.current = true;
                  goToNext();
                }
              }}
              onError={(err: any) => {
                setFirstFrameDrawn(false);
                // If we had a signed URL it may have expired — evict and re-fetch.
                setSignedUrls((prev) => {
                  if (prev[activeEpisode.id]) refreshSignedUrl();
                  const next = { ...prev };
                  delete next[activeEpisode.id];
                  return next;
                });
                const ep = episodes?.[activeIndex];
                if (ep && drama) {
                  analytics.track({
                    sessionId: sessionIdRef.current,
                    dramaId: drama.id,
                    episodeId: ep.id,
                    episodeNumber: ep.number,
                    event: 'playback_errored',
                    errorCode: err?.error?.code ? String(err.error.code) : 'unknown',
                    payload: { message: err?.error?.errorString ?? null },
                  });
                }
              }}
              onBuffer={({ isBuffering }: { isBuffering: boolean }) => {
                const ep = episodes?.[activeIndex];
                if (!ep || !drama) return;
                analytics.track({
                  sessionId: sessionIdRef.current,
                  dramaId: drama.id,
                  episodeId: ep.id,
                  episodeNumber: ep.number,
                  event: isBuffering ? 'playback_buffered' : 'playback_resumed_buffer',
                  positionSeconds: Math.floor(currentTimeRef.current),
                });
              }}
              progressUpdateInterval={300}
              ignoreSilentSwitch="ignore"
            />
          </View>
        ) : null}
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
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.y / SCREEN_HEIGHT);
          setActiveIndex(i);
        }}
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
