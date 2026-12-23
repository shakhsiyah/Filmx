// Full-screen TV video player. Reuses `react-native-video` (same engine as
// the mobile player) so the core streaming / buffering / subtitle path is
// unchanged. What's different:
//
//   1. No touch overlay. All controls are focus-aware buttons the D-pad can
//      land on, plus media-key handlers for Play/Pause/FF/REW on the remote.
//   2. D-pad left/right seek by ±10 s; long-press seeks faster (±30 s) — same
//      behaviour as Netflix / Prime on tvOS.
//   3. Overlay auto-hides after 4 s of inactivity and re-appears on any
//      remote event.
//   4. Next-episode auto-advance when the current one ends.
//
// Entry: /(tv)/player?dramaId=<id>&episodeId=<id?>
// If episodeId is omitted, we start from the first available episode.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, StatusBar, ActivityIndicator, useTVEventHandler, Dimensions } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { useLocalSearchParams, router } from 'expo-router';
import Video, { VideoRef, OnProgressData, OnLoadData } from 'react-native-video';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { Drama, Episode } from '@/data/types';
import * as content from '@/services/content';
import { TVPlayerOverlay } from '@/components/tv/TVPlayerOverlay';

const SEEK_SHORT_SEC = 10;
const SEEK_LONG_SEC = 30;
const OVERLAY_HIDE_MS = 4000;

export default function TVPlayer() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ dramaId?: string; episodeId?: string }>();
  const dramaId = String(params.dramaId ?? '');

  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(-1);
  const [loadError, setLoadError] = useState<string | null>(null);

  const videoRef = useRef<VideoRef | null>(null);
  const [paused, setPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [overlayVisible, setOverlayVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Actual aspect of the currently playing video. Populated on onLoad so
  // the container sizes to match: vertical shorts get a centred 9:16 box
  // with blurred side gutters; landscape trailers fill the full screen.
  const [videoAspect, setVideoAspect] = useState<number | null>(null);

  // --- Load drama + episodes ----------------------------------------------
  useEffect(() => {
    if (!dramaId) { setLoadError('No dramaId provided.'); return; }
    let cancelled = false;
    (async () => {
      try {
        const [d, eps] = await Promise.all([
          content.getDrama(dramaId),
          content.listEpisodes(dramaId),
        ]);
        if (cancelled) return;
        if (!d) { setLoadError('Drama not found.'); return; }
        setDrama(d);
        setEpisodes(eps);
        const startIdx = params.episodeId
          ? Math.max(0, eps.findIndex((e) => String(e.id) === String(params.episodeId)))
          : 0;
        setCurrentIdx(startIdx);
      } catch (e: any) {
        if (!cancelled) setLoadError(e?.message ?? 'Failed to load episode.');
      }
    })();
    return () => { cancelled = true; };
  }, [dramaId, params.episodeId]);

  const current = currentIdx >= 0 ? episodes[currentIdx] : undefined;
  const hasPrevious = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < episodes.length - 1;

  // --- Overlay auto-hide --------------------------------------------------
  const bumpOverlay = useCallback(() => {
    setOverlayVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setOverlayVisible(false), OVERLAY_HIDE_MS);
  }, []);
  useEffect(() => {
    bumpOverlay();
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [bumpOverlay]);

  // --- Seek helpers -------------------------------------------------------
  const seekBy = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, currentTime + delta));
      videoRef.current?.seek(next);
      setCurrentTime(next);
      bumpOverlay();
    },
    [currentTime, duration, bumpOverlay],
  );

  const togglePlayPause = useCallback(() => {
    setPaused((p) => !p);
    bumpOverlay();
  }, [bumpOverlay]);

  const goToIdx = useCallback((idx: number) => {
    if (idx < 0 || idx >= episodes.length) return;
    setCurrentIdx(idx);
    setCurrentTime(0);
    setDuration(0);
    setPaused(false);
    bumpOverlay();
  }, [episodes.length, bumpOverlay]);

  // --- D-pad + remote media keys -----------------------------------------
  // useTVEventHandler ships events from the native TV focus engine. On
  // Android TV it handles both the hardware D-pad and media-key remote
  // buttons; on the react-native-tvos fork it covers Siri Remote too.
  useTVEventHandler((evt: any) => {
    if (!evt) return;
    const { eventType, eventKeyAction } = evt;
    // eventKeyAction !== 0 means key-down events (ignore key-up to avoid double-fire)
    if (typeof eventKeyAction === 'number' && eventKeyAction !== 0) return;
    switch (eventType) {
      case 'left':         seekBy(-SEEK_SHORT_SEC); break;
      case 'right':        seekBy(SEEK_SHORT_SEC);  break;
      case 'longLeft':     seekBy(-SEEK_LONG_SEC);  break;
      case 'longRight':    seekBy(SEEK_LONG_SEC);   break;
      case 'playPause':    togglePlayPause(); break;
      case 'fastForward':  seekBy(SEEK_LONG_SEC); break;
      case 'rewind':       seekBy(-SEEK_LONG_SEC); break;
      case 'up':
      case 'down':
      case 'select':       bumpOverlay(); break;
      default: break;
    }
  });

  // --- Video callbacks ----------------------------------------------------
  const onProgress = useCallback((p: OnProgressData) => {
    setCurrentTime(p.currentTime);
  }, []);
  const onLoad = useCallback((d: OnLoadData) => {
    setDuration(d.duration);
    const w = d.naturalSize?.width ?? 0;
    const h = d.naturalSize?.height ?? 0;
    // Guard against zero or weird reports; fall back to 9:16 so short-drama
    // defaults still look right when metadata is missing.
    if (w > 0 && h > 0) setVideoAspect(w / h);
    else setVideoAspect(9 / 16);
  }, []);
  const onEnd = useCallback(() => {
    if (hasNext) goToIdx(currentIdx + 1);
    else router.back();
  }, [hasNext, currentIdx, goToIdx]);
  const onVideoError = useCallback((e: any) => {
    setLoadError(e?.error?.errorString ?? 'Playback error. Please try again.');
  }, []);

  // Size the video container to the ACTUAL aspect of the loaded video so
  // vertical shorts get a centred 9:16 box (blurred gutters either side)
  // and landscape trailers fill the screen edge to edge without cropping.
  // Before onLoad fires we assume 9:16 (the overwhelming majority of
  // Filmx catalogue content) so the first frame doesn't flash the wrong size.
  const { width: screenW, height: screenH } = Dimensions.get('window');
  const effectiveAspect = videoAspect ?? 9 / 16;
  const screenAspect = screenW / screenH;
  let videoBoxH: number;
  let videoBoxW: number;
  if (effectiveAspect >= screenAspect) {
    // Content is wider than the screen → letterbox top/bottom.
    videoBoxW = screenW;
    videoBoxH = Math.round(screenW / effectiveAspect);
  } else {
    // Content is taller than the screen → pillarbox with blurred gutters.
    videoBoxH = screenH;
    videoBoxW = Math.round(screenH * effectiveAspect);
  }

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { flex: 1, backgroundColor: '#000' },
        center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
        errorText: { color: colors.danger ?? '#ff6b6b', fontSize: 16, margin: 32, textAlign: 'center' },
        bgFill: StyleSheet.absoluteFillObject,
        videoWrap: {
          position: 'absolute',
          left: Math.round((screenW - videoBoxW) / 2),
          top: Math.round((screenH - videoBoxH) / 2),
          width: videoBoxW,
          height: videoBoxH,
          backgroundColor: '#000',
        },
        video: StyleSheet.absoluteFillObject as any,
      }),
    [colors, screenW, screenH, videoBoxW, videoBoxH],
  );

  if (loadError) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.errorText}>{loadError}</Text>
      </View>
    );
  }
  if (!drama || !current) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator size="large" color={colors.gold} />
      </View>
    );
  }

  const videoSource = typeof current.videoUrl === 'string'
    ? { uri: current.videoUrl }
    : current.videoUrl;

  return (
    <View style={styles.root}>
      <StatusBar hidden />

      {/* Blurred backdrop fills the whole TV behind the vertical video so the
          side gutters feel designed rather than empty. The image is static
          per-drama (no per-frame cost); the BlurView runs natively. */}
      <Image
        source={{ uri: drama.backdropUrl || drama.portraitUrl || drama.posterUrl }}
        style={styles.bgFill}
        contentFit="cover"
        transition={300}
      />
      <BlurView intensity={80} tint="dark" style={styles.bgFill} />

      {/* True 9:16 video, centred, sized to the TV's vertical height. */}
      <View style={styles.videoWrap} pointerEvents="none">
        <Video
          ref={videoRef}
          source={videoSource as any}
          style={styles.video}
          resizeMode="contain"
          paused={paused}
          onProgress={onProgress}
          onLoad={onLoad}
          onEnd={onEnd}
          onError={onVideoError}
          playInBackground={false}
          ignoreSilentSwitch="ignore"
          controls={false}
        />
      </View>

      {overlayVisible && (
        <TVPlayerOverlay
          title={drama.title}
          episodeLabel={`Episode ${current.number ?? currentIdx + 1}${current.title ? ` — ${current.title}` : ''}`}
          currentTime={currentTime}
          duration={duration}
          paused={paused}
          hasPrevious={hasPrevious}
          hasNext={hasNext}
          onPlayPause={togglePlayPause}
          onPrevious={() => goToIdx(currentIdx - 1)}
          onNext={() => goToIdx(currentIdx + 1)}
        />
      )}
    </View>
  );
}
