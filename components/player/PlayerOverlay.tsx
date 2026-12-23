import React, { useMemo } from 'react';
import { View, StyleSheet, Pressable, Platform } from 'react-native';
import { isTVDevice } from '@/utils/isTV';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Scrubber } from '@/components/player/Scrubber';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import { Drama, Episode } from '@/data/types';
import { router } from 'expo-router';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { DownloadProgressRing } from '@/components/drama/DownloadProgressRing';

type Props = {
  drama: Drama;
  episode: Episode;
  isActive: boolean;
  isUnlocked: boolean;
  width: number;
  height: number;
  progress: number;
  paused: boolean;
  viewCount: number;
  isSaved: boolean;
  /** Download state for the current episode. Drives the Download rail
   *  button's icon (cloud-download-outline → checkmark-circle → spinner-ish
   *  pending) and its onPress behaviour. Matches the shape used on the
   *  drama-detail EpisodeRow so the UX reads the same on both surfaces. */
  downloadState?: 'idle' | 'downloading' | 'done';
  onRequestUnlock: () => void;
  onTogglePlay: () => void;
  onEpisodesPress: () => void;
  onToggleDownload: () => void;
  onToggleSave: () => void;
  /** Shown when the user hasn't paid coins or VIP for this episode's
   *  ad-free status. Tap → RemoveAdsModal in the parent. Hidden for VIP
   *  users and for already-unlocked episodes. */
  canRemoveAds?: boolean;
  onRemoveAdsPress?: () => void;
  /** Called when the user starts dragging the progress bar. Parent should
   *  gate onProgress updates so they don't fight the drag. */
  onSeekStart?: () => void;
  /** Called once when the user releases the drag. Fraction is 0 – 1; parent
   *  should map it to seconds via its duration ref and call seek(). */
  onSeekEnd?: (fraction: number) => void;
  /** Whether the controls overlay is currently visible. */
  controlsVisible: boolean;
  /** Call to show the controls and reset the auto-hide timer. */
  onShowControls: () => void;
};

/**
 * Per-episode UI overlay rendered inside the vertical pager FlatList.
 * This component does NOT host the <Video> itself — that lives at the root
 * of PlayerScreen so iOS can give AVPlayerLayer a stable backing view.
 */
const formatCount = (n: number): string => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
};

export function PlayerOverlay({
  drama,
  episode,
  isActive,
  isUnlocked,
  width,
  height,
  progress,
  paused,
  viewCount,
  isSaved,
  downloadState,
  onRequestUnlock,
  onTogglePlay,
  onEpisodesPress,
  onToggleDownload,
  onToggleSave,
  onSeekStart,
  onSeekEnd,
  controlsVisible,
  canRemoveAds,
  onRemoveAdsPress,
  onShowControls,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Android's system nav bar / gesture pill sits directly below the
  // overlay. Bake its height into every bottom-anchored element so the
  // scrubber and side-rail clear it. iOS already has a comfortable
  // bottom gradient and doesn't need the extra pad.
  const bottomInset = Platform.OS === 'android' ? Math.max(insets.bottom, 12) : 0;
  const styles = useMemo(() => StyleSheet.create({
    wrap: { position: 'relative' },
    topGradient: { position: 'absolute', top: 0, left: 0, right: 0, height: 140 },
    bottomGradient: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 220 },
    tapSurface: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    pauseIcon: {
      width: 88, height: 88, borderRadius: 44,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
    },
    lockedState: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    lockIconWrap: {
      width: 80, height: 80, borderRadius: 40,
      backgroundColor: 'rgba(255,255,255,0.08)',
      borderWidth: 1, borderColor: colors.borderStrong,
      alignItems: 'center', justifyContent: 'center',
      marginBottom: spacing.md,
    },
    rail: {
      position: 'absolute',
      right: spacing.md,
      // Lifted up by ~50pt so the rail sits clear of the bottom CTA /
      // scrubber gradient. The eye/view row is gone, so the stack needed
      // to move up by roughly the height one icon used to occupy to feel
      // balanced.
      bottom: Math.max(0, 270 + bottomInset - height * 0.10),
      alignItems: 'center',
      gap: spacing.lg,
    },
    railBtn: { alignItems: 'center', gap: 4 },
    railIcon: {
      width: 48, height: 48, borderRadius: 24,
      backgroundColor: 'rgba(0,0,0,0.5)',
      alignItems: 'center', justifyContent: 'center',
    },
    // "Unlock no Ads" pill. Pinned top-right, below the status bar AND
    // below the drama-title / coin-pill header strip, auto-hides with
    // the control overlay. Semi-transparent dark background so it
    // reads on bright content.
    noAdsChip: {
      position: 'absolute',
      top: 110,
      right: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.55)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    bottomInfo: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.huge * 1.4,
      bottom: 0,
      // paddingBottom lifts the scrubber above Android's system nav bar
      // (and keeps the existing 16pt breathing room on iOS).
      paddingBottom: spacing.lg + bottomInset,
    },
  }), [colors, bottomInset, height]);
  const controlsAnimStyle = useAnimatedStyle(() => ({
    opacity: withTiming(controlsVisible ? 1 : 0, { duration: 200 }),
  }));

  return (
    <View style={[styles.wrap, { width, height }]} pointerEvents="box-none">
      {/* Top & bottom gradients */}
      <LinearGradient
        colors={['rgba(0,0,0,0.6)', 'transparent']}
        style={styles.topGradient}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.85)']}
        style={styles.bottomGradient}
        pointerEvents="none"
      />

      {/* Tap-to-pause / show-controls surface.
          First tap when controls are hidden: reveal controls only (don't toggle
          play). Subsequent taps when controls are visible: toggle pause and
          reset the hide timer. This matches DramaBox / Netflix behaviour. */}
      {isUnlocked && isActive ? (
        <Pressable
          onPress={() => {
            if (!controlsVisible) {
              onShowControls();
            } else {
              onTogglePlay();
              onShowControls(); // reset the hide timer
            }
          }}
          style={styles.tapSurface}
        >
          {paused && controlsVisible ? (
            <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.pauseIcon}>
              <Ionicons name="play" size={48} color={colors.onMedia} />
            </Animated.View>
          ) : null}
        </Pressable>
      ) : null}

      {/* Locked-content prompt removed — every episode is free to watch
          under the ads-supported model. The "Unlock no Ads" chip in the
          header replaces the paywall for the coin-spend flow, and VIP
          is still promoted through that same modal. */}

      {/* Rail + bottom info — fade with the controls overlay */}
      <Animated.View
        style={[StyleSheet.absoluteFill, controlsAnimStyle]}
        pointerEvents={controlsVisible ? 'box-none' : 'none'}
      >
        {/* "Unlock no Ads" pill — fades with the controls so it's out of
            sight when the user just wants to watch. VIP and already-paid
            users don't see it. Kept on TV too. */}
        {canRemoveAds && onRemoveAdsPress ? (
          <Pressable onPress={onRemoveAdsPress} style={styles.noAdsChip} hitSlop={6}>
            <Ionicons name="shield-checkmark" size={14} color={colors.onMedia} />
            <Text variant="small" style={{ color: colors.onMedia, fontWeight: '700' }}>
              Unlock no Ads
            </Text>
          </Pressable>
        ) : null}

        {/* Right-side action rail. View-count row was removed so the stack
            reads as action buttons only — Download sits where the eye used
            to live, pushing Favourite / Share / Episodes up with it.
            Hidden on TV builds: remote navigation handles episode switching
            via D-pad, share/download/favourite don't fit the 10-foot UX. */}
        {!isTVDevice() ? (
          <View style={styles.rail}>
            {/* Download — mirrors the EpisodeRow icon on the drama-detail
                screen. While downloading, swap the icon for a circular
                progress ring (same component drama-detail uses) so the
                user sees concrete percent rather than a dead cloud glyph. */}
            <DownloadRailButton
              colors={colors}
              styles={styles}
              episodeId={episode.id}
              downloadState={downloadState}
              onPress={onToggleDownload}
            />
            {/* TikTok-style bookmark (saved toggle) + curved-arrow share. The
                Discover feed already uses `arrow-redo` for share, so the player
                rail now matches. */}
            <RailButton colors={colors} styles={styles} icon={isSaved ? 'bookmark' : 'bookmark-outline'} label="Favourite" active={isSaved} onPress={onToggleSave} />
            <RailButton colors={colors} styles={styles} icon="arrow-redo" label="Share" />
            <RailButton colors={colors} styles={styles} icon="list" label="Episodes" onPress={onEpisodesPress} />
          </View>
        ) : null}

        {/* Bottom info block */}
        <View style={styles.bottomInfo} pointerEvents="box-none">
          <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm }}>
            <Badge tone="default" label={`Ep ${episode.number}`} />
            {isUnlocked && isActive ? <Badge tone="free" label="Playing" /> : null}
            {drama.isExclusive ? <Badge tone="new" label="Original" /> : null}
          </View>
          <Text variant="h3" numberOfLines={1}>{drama.title}</Text>
          <Text variant="caption" muted numberOfLines={2} style={{ marginTop: 4 }}>
            {episode.title.replace(`Ep ${episode.number} · `, '')}
          </Text>
          <View style={{ marginTop: spacing.sm }}>
            <Scrubber
              progress={isActive ? progress : 0}
              durationSeconds={episode.durationSec}
              sprite={episode.scrubSprite}
              previewThumbnailUrl={episode.thumbnailUrl || episode.posterUrl || drama.portraitUrl}
              onSeekStart={onSeekStart}
              onSeekEnd={onSeekEnd}
              disabled={!isUnlocked || !isActive}
            />
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

function RailButton({
  colors,
  styles,
  icon,
  label,
  onPress,
  active,
}: {
  colors: AppColors;
  styles: { railBtn: any; railIcon: any };
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
  active?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={styles.railBtn}>
      <View style={[styles.railIcon, active && { backgroundColor: 'rgba(229,9,20,0.25)' }]}>
        <Ionicons name={icon} size={22} color={active ? colors.brand : colors.onMedia} />
      </View>
      <Text variant="small" style={{ fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Specialised rail item for the Download action. Subscribes to the downloads
 * store internally for the per-episode progress ratio, so the frequent progress
 * ticks only re-render THIS button — not the whole PlayerOverlay or its
 * parent FlatList row. Icon states:
 *   - idle          → cloud-download-outline
 *   - downloading   → DownloadProgressRing with live percent (same component
 *                     as drama-detail EpisodeRow)
 *   - done          → checkmark-circle in brand pink
 */
function DownloadRailButton({
  colors,
  styles,
  episodeId,
  downloadState,
  onPress,
}: {
  colors: AppColors;
  styles: { railBtn: any; railIcon: any };
  episodeId: string;
  downloadState?: 'idle' | 'downloading' | 'done';
  onPress?: () => void;
}) {
  const progress = useDownloadsStore((s) => s.progress[episodeId]);
  const isDownloading = downloadState === 'downloading';
  const isDone = downloadState === 'done';
  return (
    <Pressable onPress={onPress} style={styles.railBtn}>
      {/* Green tint for the completed state, matching the drama-detail
          EpisodeRow which uses colors.success for the checkmark. The
          in-flight ring stays brand pink — same as drama-detail. */}
      <View style={[styles.railIcon, isDone && { backgroundColor: 'rgba(34,197,94,0.25)' }]}>
        {isDownloading ? (
          <DownloadProgressRing
            ratio={typeof progress === 'number' ? progress : 0}
            size={22}
            stroke={2.5}
            color={colors.brand}
            trackColor="rgba(255,255,255,0.25)"
          />
        ) : (
          <Ionicons
            name={isDone ? 'checkmark-circle' : 'cloud-download-outline'}
            size={22}
            color={isDone ? colors.success : colors.onMedia}
          />
        )}
      </View>
      <Text variant="small" style={{ fontWeight: '700' }}>
        {isDone ? 'Downloaded' : isDownloading ? `${Math.round((progress ?? 0) * 100)}%` : 'Download'}
      </Text>
    </Pressable>
  );
}
