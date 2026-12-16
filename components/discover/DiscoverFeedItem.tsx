import React, { useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Pressable, Dimensions, Share, Alert, Platform, PanResponder, GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Video, { VideoRef } from 'react-native-video';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { useAppStore } from '@/store/useAppStore';
import { prepareForPlayback } from '@/services/playerWarmup';

const { height: WINDOW_HEIGHT, width: WINDOW_WIDTH } = Dimensions.get('window');

type Props = {
  drama: Drama;
  isActive: boolean;        // currently focused page — autoplay on
  isNeighbour: boolean;     // adjacent to active — mount but paused
  muted: boolean;
  onToggleMute: () => void;
  // Fires once when the active trailer finishes so the parent can scroll
  // to the next item. The parent should guard against duplicate calls.
  onEnded?: () => void;
  // Page slot size — defaults to the window. Tablet passes the content-column
  // size so the 9:16 inner frame can be centred against the sidebar.
  width?: number;
  height?: number;
  // Tablets render the video inside a centred 9:16 portrait frame with black
  // letterboxing on each side (plus no bottom-tab-bar offset).
  isTablet?: boolean;
  // Specific trailer URL to play for this feed slot. Discover flattens each
  // drama's `trailers[]` so a single drama can appear multiple times with a
  // different clip per page. Falls back to `drama.trailerUrl` for callers that
  // don't opt-in.
  trailerUrl?: string;
};

/**
 * One full-screen page in the Discover trailer feed. Mirrors the DramaBox
 * "For You" layout: autoplay vertical trailer, bottom-left title + chips +
 * synopsis, right rail bookmark + share, bottom CTA to start the series.
 *
 * Virtualisation: only `isActive` or `isNeighbour` items mount the Video
 * element. Others render just the poster so RAM stays bounded on long feeds.
 */
export function DiscoverFeedItem({
  drama,
  isActive,
  isNeighbour,
  muted,
  onToggleMute,
  onEnded,
  width = WINDOW_WIDTH,
  height = WINDOW_HEIGHT,
  isTablet = false,
  trailerUrl,
}: Props) {
  const { colors } = useTheme();
  const videoRef = useRef<VideoRef | null>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false); // user tap-pause
  const [expanded, setExpanded] = useState(false);

  // 9:16 inner frame for tablets — leaves black letterboxing on both sides
  // so the video keeps its portrait aspect ratio instead of being stretched
  // across the whole landscape content column.
  const framePadding = isTablet ? 32 : 0;
  const availableH = Math.max(0, height - framePadding * 2);
  const availableW = Math.max(0, width - framePadding * 2);
  const frameH = isTablet ? Math.min(availableH, availableW * (16 / 9)) : height;
  const frameW = isTablet ? frameH * (9 / 16) : width;

  // Scrub state. `isScrubbing` short-circuits `onProgress` writes so the
  // thumb follows the finger instead of fighting playback updates; the
  // last known `durationRef` tells us how to map an x coordinate back to
  // a seek time. trackWidth is state (not ref) so the fill can use a
  // pixel width — Android under-fills percentage widths inside nested
  // absolutely-positioned views, leaving the bar short of the screen edge.
  const isScrubbingRef = useRef(false);
  const durationRef = useRef(0);
  const trackWidthRef = useRef(frameW);
  const [trackWidth, setTrackWidth] = useState(frameW);

  // Store-backed bookmark toggle so the state follows the user's My List.
  const favorites = useAppStore((s) => s.favorites);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const favorited = favorites.includes(drama.id);

  // Tab bar height — must match app/(tabs)/_layout.tsx so this overlay's
  // bottom-anchored elements clear the tab bar instead of hiding behind
  // it. Tablets use a side sidebar instead, so no bottom-tab offset.
  const insets = useSafeAreaInsets();
  const tabBarBottomInset = Platform.OS === 'ios'
    ? 24
    : Math.max(insets.bottom, 12) + 14;
  const TAB_BAR_HEIGHT = isTablet ? 0 : 58 + tabBarBottomInset;

  const styles = useMemo(() => StyleSheet.create({
    container: {
      width,
      height,
      backgroundColor: '#000',
      alignItems: 'center',
      justifyContent: 'center',
    },
    frame: {
      width: frameW,
      height: frameH,
      backgroundColor: '#000',
      overflow: 'hidden',
      borderRadius: isTablet ? 16 : 0,
    },
    videoLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    scrim: {
      position: 'absolute', left: 0, right: 0, bottom: 0, top: 0,
      // Dark gradient scrim via a plain View (cheaper than LinearGradient
      // here because we only need a single bottom-weighted overlay).
    },
    topBar: {
      position: 'absolute', top: 0, left: 0, right: 0,
      flexDirection: 'row', justifyContent: 'flex-end',
      paddingTop: spacing.xxxl, paddingHorizontal: spacing.lg,
    },
    iconBtnCircle: {
      width: 40, height: 40, borderRadius: 20,
      backgroundColor: 'rgba(0,0,0,0.35)',
      alignItems: 'center', justifyContent: 'center',
    },
    rightRail: {
      position: 'absolute', right: spacing.md, bottom: TAB_BAR_HEIGHT + 180,
      alignItems: 'center', gap: spacing.lg,
    },
    railAction: { alignItems: 'center', gap: 4 },
    railCount: { color: colors.onMedia, fontSize: 11, fontWeight: '600' },
    overlay: {
      position: 'absolute', left: 0, right: 80, bottom: TAB_BAR_HEIGHT + 90,
      paddingHorizontal: spacing.lg,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.sm },
    chipsRow: { flexDirection: 'row', gap: 6, marginBottom: spacing.sm, flexWrap: 'wrap' },
    chip: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingHorizontal: 10, paddingVertical: 4,
      backgroundColor: 'rgba(255,255,255,0.14)',
      borderRadius: radius.pill,
    },
    synopsisRow: { flexDirection: 'row', flexWrap: 'wrap' },
    cta: {
      // Centred, auto-width — no longer stretches the full screen so the
      // button hugs its label instead of reading like a page footer.
      position: 'absolute', left: 0, right: 0, bottom: TAB_BAR_HEIGHT + 20,
      alignItems: 'center',
    },
    // Invisible wider hit zone wrapping the thin visual track — 2px is
    // untappable, 28px vertical touch area makes scrubbing feel natural
    // without visibly thickening the bar. The +16 on top of the tab bar
    // height lifts the bar visibly above the tab bar divider so it
    // reads as a separate control rather than a hairline on the border.
    progressHitZone: {
      // Inset from the edges to match the main player's scrubber visual
      // rhythm (and the CTA / overlay content above). Previous left:0/
      // right:0 made the bar touch both screen edges, which looked off
      // compared to the rest of the layout.
      position: 'absolute', left: spacing.lg, right: spacing.lg,
      bottom: TAB_BAR_HEIGHT + 6 - 13,
      height: 28, justifyContent: 'center',
    },
    progressTrack: {
      height: 3, backgroundColor: 'rgba(255,255,255,0.22)',
      overflow: 'visible',
    },
    progressFill: { height: '100%', backgroundColor: colors.brand },
    progressThumb: {
      position: 'absolute', top: -5,
      width: 13, height: 13, borderRadius: 7,
      backgroundColor: colors.brand,
      // Only visible while the user is dragging — the dot would clutter
      // the clean DramaBox-style bar otherwise.
    },
    centerPlay: {
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
      alignItems: 'center', justifyContent: 'center',
    },
    centerPlayIcon: {
      width: 72, height: 72, borderRadius: 36,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
    },
    scrimOverlay: {
      // Only covers the bottom ~40% — just enough to seat the title, chips,
      // synopsis and CTA on a readable backdrop. Starts fully transparent
      // so the middle of the video stays crisp.
      position: 'absolute', left: 0, right: 0, bottom: 0, height: frameH * 0.42,
    },
  }), [colors, TAB_BAR_HEIGHT, width, height, frameW, frameH, isTablet]);

  const mountVideo = isActive || isNeighbour;
  const videoUrl = trailerUrl ?? drama.trailerUrl;

  const share = async () => {
    try {
      await Share.share({
        message: `Check out "${drama.title}" on Origin Max — ${drama.synopsis}`,
      });
    } catch { /* user cancelled */ }
  };

  const play = () => {
    prepareForPlayback(drama.id);
    router.push({
      pathname: '/player',
      params: { dramaId: drama.id, episodeNumber: '1' },
    });
  };

  const openDetails = () => router.push({ pathname: '/drama/[id]', params: { id: drama.id } });

  // Drag-to-seek. We capture every finger movement on the wider
  // `progressHitZone`, convert the x coordinate to a 0..1 ratio, update
  // the visual progress, and seek on release. Captures the responder
  // eagerly so the surrounding vertical FlatList can't snatch it as a
  // page-scroll gesture.
  const scrubResponder = useMemo(() => PanResponder.create({
    // On Android, parents (the vertical FlatList above us) can grab a
    // touch during the capture phase before our child-level responder
    // sees it. The *Capture variants claim ownership earlier so the
    // horizontal scrub gesture can't be hijacked as a vertical page
    // swipe. iOS is fine with just the non-capture variants but these
    // don't hurt it.
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      isScrubbingRef.current = true;
      const x = e.nativeEvent.locationX;
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, trackWidthRef.current)));
      setProgress(ratio);
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      const x = e.nativeEvent.locationX;
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, trackWidthRef.current)));
      setProgress(ratio);
    },
    onPanResponderRelease: (e: GestureResponderEvent) => {
      const x = e.nativeEvent.locationX;
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, trackWidthRef.current)));
      const target = ratio * (durationRef.current || 0);
      if (videoRef.current && Number.isFinite(target)) {
        try { videoRef.current.seek(target); } catch {}
      }
      isScrubbingRef.current = false;
    },
    onPanResponderTerminate: () => { isScrubbingRef.current = false; },
  }), []);

  return (
    <View style={styles.container}>
      <View style={styles.frame}>
      {/* Poster underneath — visible while video loads / off-screen. */}
      {drama.backdropUrl || drama.portraitUrl ? (
        <Image
          source={{ uri: drama.backdropUrl || drama.portraitUrl }}
          style={styles.videoLayer}
          contentFit="cover"
          transition={200}
        />
      ) : null}

      {/* Video on top of poster when mounted. Tap toggles pause; the
          centered play icon below surfaces when paused so the user has a
          clear visual affordance (matches the main player). */}
      {mountVideo && videoUrl ? (
        <Pressable
          onPress={() => setPaused((p) => !p)}
          style={styles.videoLayer}
        >
          <Video
            ref={videoRef}
            source={{ uri: videoUrl }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            paused={!isActive || paused}
            muted={muted}
            // Removed `repeat` so the trailer ends once — onEnd then asks
            // the parent to scroll to the next drama for auto-advance.
            playInBackground={false}
            ignoreSilentSwitch="ignore"
            onProgress={(e) => {
              if (e.seekableDuration > 0) {
                durationRef.current = e.seekableDuration;
                // Don't overwrite the scrubber position while the user is
                // dragging — their finger is authoritative.
                if (!isScrubbingRef.current) {
                  setProgress(e.currentTime / e.seekableDuration);
                }
              }
            }}
            onEnd={() => {
              // Only the focused page triggers advance; neighbours pre-mount
              // but never reach onEnd because they stay paused.
              if (isActive) onEnded?.();
            }}
            onError={() => { /* stay on poster */ }}
          />
        </Pressable>
      ) : null}

      {/* Bottom-weighted gradient so the overlay text + CTA sit on a dark
          backdrop WITHOUT darkening the middle of the video. Earlier version
          used a flat rgba(0,0,0,0.35) across 55% of the screen — that
          looked like a washed-out opaque strip over the actor's chest. */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', 'rgba(0,0,0,0.75)']}
        locations={[0, 1]}
        style={styles.scrimOverlay}
      />

      {/* Mute toggle removed — screen-level search icon is the only
          floating top-right affordance now. */}

      {/* Right rail actions. */}
      <View style={styles.rightRail}>
        {/* TikTok-style bookmark (saved toggle) — matches the player rail. */}
        <Pressable
          onPress={() => toggleFavorite(drama.id, {
            title: drama.title,
            posterUrl: drama.portraitUrl || drama.posterUrl,
          })}
          hitSlop={6}
          style={styles.railAction}
        >
          <Ionicons
            name={favorited ? 'bookmark' : 'bookmark-outline'}
            size={30}
            color={favorited ? colors.brand : colors.onMedia}
          />
          <Text style={styles.railCount}>Favourite</Text>
        </Pressable>
        <Pressable onPress={share} hitSlop={6} style={styles.railAction}>
          <Ionicons name="arrow-redo" size={30} color={colors.onMedia} />
          <Text style={styles.railCount}>Share</Text>
        </Pressable>
      </View>

      {/* Bottom-left title + chips + synopsis. */}
      <View style={styles.overlay}>
        <Pressable onPress={openDetails} hitSlop={6}>
          <View style={styles.titleRow}>
            <Text variant="h3" numberOfLines={2} style={{ color: colors.onMedia }}>
              {drama.title}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.onMedia} />
          </View>
        </Pressable>

        <View style={styles.chipsRow}>
          {drama.isExclusive ? (
            <View style={styles.chip}>
              <Text style={{ color: colors.onMedia, fontSize: 11, fontWeight: '700' }}>Exclusive</Text>
            </View>
          ) : null}
          {drama.genres.slice(0, 2).map((g) => (
            <Pressable key={g} onPress={openDetails} style={styles.chip}>
              <Text style={{ color: colors.onMedia, fontSize: 11, fontWeight: '600' }}>{g}</Text>
              <Ionicons name="chevron-forward" size={10} color={colors.onMediaMuted} />
            </Pressable>
          ))}
        </View>

        <Pressable onPress={() => setExpanded((v) => !v)}>
          <Text
            style={{ color: colors.onMediaMuted, lineHeight: 20 }}
            numberOfLines={expanded ? undefined : 2}
          >
            <Text style={{ color: colors.onMedia, fontWeight: '700' }}>EP.1  |  </Text>
            {drama.synopsis}
            {!expanded && drama.synopsis && drama.synopsis.length > 100 ? (
              <Text style={{ color: colors.onMedia, fontWeight: '700' }}> More</Text>
            ) : null}
          </Text>
        </Pressable>
      </View>

      {/* CTA — gold variant = dark text on champagne gradient, matches the
          Play Now button used elsewhere. Content-sized (no fullWidth) so it
          doesn't span the whole viewport. `alignSelf: center` overrides the
          Button's default `flex-start` so it sits in the middle of the row. */}
      <View style={styles.cta}>
        <Button
          title="Watch Full Series"
          onPress={play}
          variant="gold"
          size="md"
          style={{ alignSelf: 'center' }}
        />
      </View>

      {/* Center play icon — only when the user has paused the active
          trailer. pointerEvents="none" so the tap-to-unpause Pressable
          below it still receives the touch. */}
      {isActive && paused && mountVideo ? (
        <View style={styles.centerPlay} pointerEvents="none">
          <View style={styles.centerPlayIcon}>
            <Ionicons name="play" size={36} color={colors.onMedia} />
          </View>
        </View>
      ) : null}

      {/* Playback progress bar with drag-to-seek. Hit zone is 28pt tall
          for fat-finger targeting; the visible bar is 3pt. Thumb sits at
          the leading edge of the fill — always visible so users discover
          the bar is draggable. */}
      <View
        style={styles.progressHitZone}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          trackWidthRef.current = w;
          setTrackWidth(w);
        }}
        {...scrubResponder.panHandlers}
      >
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: trackWidth * Math.max(0, Math.min(1, progress)) }]}>
            <View style={[styles.progressThumb, { right: -6 }]} />
          </View>
        </View>
      </View>
      </View>
    </View>
  );
}
