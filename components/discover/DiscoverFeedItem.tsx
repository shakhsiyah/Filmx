import React, { useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Pressable, Dimensions, Share, Alert } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Video, { VideoRef } from 'react-native-video';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { useAppStore } from '@/store/useAppStore';

const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get('window');

type Props = {
  drama: Drama;
  isActive: boolean;        // currently focused page — autoplay on
  isNeighbour: boolean;     // adjacent to active — mount but paused
  muted: boolean;
  onToggleMute: () => void;
  // Fires once when the active trailer finishes so the parent can scroll
  // to the next item. The parent should guard against duplicate calls.
  onEnded?: () => void;
};

/**
 * One full-screen page in the Discover trailer feed. Mirrors the DramaBox
 * "For You" layout: autoplay vertical trailer, bottom-left title + chips +
 * synopsis, right rail bookmark + share, bottom CTA to start the series.
 *
 * Virtualisation: only `isActive` or `isNeighbour` items mount the Video
 * element. Others render just the poster so RAM stays bounded on long feeds.
 */
export function DiscoverFeedItem({ drama, isActive, isNeighbour, muted, onToggleMute, onEnded }: Props) {
  const { colors } = useTheme();
  const videoRef = useRef<VideoRef | null>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false); // user tap-pause
  const [expanded, setExpanded] = useState(false);

  // Store-backed bookmark toggle so the state follows the user's My List.
  const watchlist = useAppStore((s) => s.watchlist);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const bookmarked = watchlist.includes(drama.id);

  const styles = useMemo(() => StyleSheet.create({
    container: { width: SCREEN_WIDTH, height: SCREEN_HEIGHT, backgroundColor: '#000' },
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
    // Tab bar is 82pt tall (app/(tabs)/_layout.tsx). Everything below has
    // to clear it or it sits behind the blurred nav.
    rightRail: {
      position: 'absolute', right: spacing.md, bottom: 82 + 180,
      alignItems: 'center', gap: spacing.lg,
    },
    railAction: { alignItems: 'center', gap: 4 },
    railCount: { color: colors.onMedia, fontSize: 11, fontWeight: '600' },
    overlay: {
      position: 'absolute', left: 0, right: 80, bottom: 82 + 90,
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
      position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: 82 + 20,
    },
    progressTrack: {
      position: 'absolute', left: 0, right: 0, bottom: 82,
      height: 2, backgroundColor: 'rgba(255,255,255,0.14)',
    },
    progressFill: { height: '100%', backgroundColor: colors.brand },
    scrimOverlay: {
      // Only covers the bottom ~40% — just enough to seat the title, chips,
      // synopsis and CTA on a readable backdrop. Starts fully transparent
      // so the middle of the video stays crisp.
      position: 'absolute', left: 0, right: 0, bottom: 0, height: SCREEN_HEIGHT * 0.42,
    },
  }), [colors]);

  const mountVideo = isActive || isNeighbour;
  const videoUrl = drama.trailerUrl;

  const share = async () => {
    try {
      await Share.share({
        message: `Check out "${drama.title}" on Origin Max — ${drama.synopsis}`,
      });
    } catch { /* user cancelled */ }
  };

  const play = () => {
    router.push({
      pathname: '/player',
      params: { dramaId: drama.id, episodeNumber: '1' },
    });
  };

  const openDetails = () => router.push({ pathname: '/drama/[id]', params: { id: drama.id } });

  return (
    <View style={styles.container}>
      {/* Poster underneath — visible while video loads / off-screen. */}
      {drama.backdropUrl || drama.portraitUrl ? (
        <Image
          source={{ uri: drama.backdropUrl || drama.portraitUrl }}
          style={styles.videoLayer}
          contentFit="cover"
          transition={200}
        />
      ) : null}

      {/* Video on top of poster when mounted. */}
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
                setProgress(e.currentTime / e.seekableDuration);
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
        <Pressable onPress={() => toggleWatchlist(drama.id)} hitSlop={6} style={styles.railAction}>
          <Ionicons
            name={bookmarked ? 'bookmark' : 'bookmark-outline'}
            size={30}
            color={bookmarked ? colors.brand : colors.onMedia}
          />
          <Text style={styles.railCount}>{bookmarked ? 'Saved' : 'Save'}</Text>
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

      {/* CTA. */}
      <View style={styles.cta}>
        <Button title="Watch Full Series" onPress={play} fullWidth size="lg" />
      </View>

      {/* Playback progress bar. */}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
    </View>
  );
}
