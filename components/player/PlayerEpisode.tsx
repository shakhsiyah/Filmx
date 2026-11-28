import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import Video, { VideoRef, OnProgressData, OnLoadData } from 'react-native-video';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import { Drama, Episode } from '@/data/types';

type Props = {
  drama: Drama;
  episode: Episode;
  isActive: boolean;
  isUnlocked: boolean;
  height: number;
  width: number;
  onRequestUnlock: () => void;
  onEnded: () => void;
};

export function PlayerEpisode({
  drama,
  episode,
  isActive,
  isUnlocked,
  height,
  width,
  onRequestUnlock,
  onEnded,
}: Props) {
  const { colors } = useTheme();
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
    centerState: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    lockedState: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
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
      bottom: 220,
      alignItems: 'center',
      gap: spacing.lg,
    },
    railBtn: { alignItems: 'center', gap: 4 },
    railIcon: {
      width: 48, height: 48, borderRadius: 24,
      backgroundColor: 'rgba(0,0,0,0.5)',
      alignItems: 'center', justifyContent: 'center',
    },
    bottomInfo: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.huge * 1.4,
      bottom: 0,
      paddingBottom: spacing.lg,
    },
  }), [colors]);
  const videoRef = useRef<VideoRef>(null);
  const [paused, setPaused] = useState(!isActive);
  const [buffering, setBuffering] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [firstFrameDrawn, setFirstFrameDrawn] = useState(false);
  const durationRef = useRef(0);
  const endedRef = useRef(false);

  // Keep paused state in sync with activeness.
  useEffect(() => {
    if (!isUnlocked) {
      setPaused(true);
      return;
    }
    if (isActive) {
      setPaused(false);
      // Rewind to start when becoming active again
      videoRef.current?.seek(0);
      endedRef.current = false;
    } else {
      setPaused(true);
      setProgress(0);
      setFirstFrameDrawn(false);
    }
  }, [isActive, isUnlocked]);

  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);

  const togglePlay = () => {
    if (!isUnlocked) return;
    setPaused((p) => !p);
  };

  const onLoad = (data: OnLoadData) => {
    durationRef.current = data.duration;
    setBuffering(false);
    setError(null);
  };

  const onProgressChange = ({ currentTime }: OnProgressData) => {
    const d = durationRef.current;
    if (d > 0) {
      setProgress(currentTime / d);
      if (!endedRef.current && currentTime >= d - 0.3) {
        endedRef.current = true;
        onEnded();
      }
    }
  };

  return (
    <View
      style={[styles.wrap, { width, height }]}
      // Keep Fabric from flattening this view — otherwise the AVPlayerLayer
      // hosted inside <Video/> loses its backing CALayer and renders black.
      collapsable={false}
    >
      {/* Only mount the video when this episode is active — one player at a time. */}
      {isUnlocked && isActive ? (
        <View
          style={StyleSheet.absoluteFill}
          collapsable={false}
        >
          <Video
            ref={videoRef}
            source={{ uri: episode.videoUrl as string }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            paused={paused}
            repeat={false}
            controls={false}
            muted={false}
            playInBackground={false}
            playWhenInactive={false}
            onLoad={onLoad}
            onProgress={onProgressChange}
            onBuffer={({ isBuffering }) => setBuffering(isBuffering)}
            onReadyForDisplay={() => setFirstFrameDrawn(true)}
            onError={(e: any) => {
              setBuffering(false);
              setError(e?.error?.errorString ?? 'Playback error');
            }}
            onEnd={() => {
              if (!endedRef.current) {
                endedRef.current = true;
                onEnded();
              }
            }}
            progressUpdateInterval={300}
            ignoreSilentSwitch="ignore"
          />
        </View>
      ) : null}

      {/* Poster — covers the video until the first frame paints, then fades out.
          Also stays visible while the episode is offscreen or locked. */}
      {!firstFrameDrawn || !isActive || !isUnlocked ? (
        <Animated.View
          entering={FadeIn.duration(80)}
          exiting={FadeOut.duration(260)}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Image
            source={{ uri: episode.posterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={160}
          />
          {!isUnlocked ? (
            <LinearGradient colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0.9)']} style={StyleSheet.absoluteFill} />
          ) : null}
        </Animated.View>
      ) : null}

      {/* Top gradient */}
      <LinearGradient colors={['rgba(0,0,0,0.65)', 'transparent']} style={styles.topGradient} />
      {/* Bottom gradient */}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} style={styles.bottomGradient} />

      {/* Tap-to-pause surface */}
      {isUnlocked ? (
        <Pressable onPress={togglePlay} style={styles.tapSurface}>
          {paused ? (
            <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.pauseIcon}>
              <Ionicons name="play" size={48} color={colors.onMedia} />
            </Animated.View>
          ) : null}
        </Pressable>
      ) : null}

      {/* Loading / error */}
      {buffering && isUnlocked && !error ? (
        <View pointerEvents="none" style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.onMedia} />
        </View>
      ) : null}
      {error ? (
        <View style={styles.centerState}>
          <Ionicons name="cloud-offline-outline" size={48} color={colors.onMediaMuted} />
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>{error}</Text>
          <Button
            title="Retry"
            icon="refresh"
            variant="outline"
            onPress={() => { setError(null); setBuffering(true); videoRef.current?.seek(0); setPaused(false); }}
            style={{ marginTop: spacing.md }}
          />
        </View>
      ) : null}

      {/* Locked prompt */}
      {!isUnlocked ? (
        <View style={styles.lockedState}>
          <View style={styles.lockIconWrap}>
            <Ionicons name={episode.access === 'vip' ? 'star' : 'lock-closed'} size={34} color={colors.onMedia} />
          </View>
          <Text variant="h2" align="center">{episode.access === 'vip' ? 'VIP episode' : 'Unlock this episode'}</Text>
          <Text variant="body" muted align="center" style={{ marginTop: spacing.sm, paddingHorizontal: spacing.xxl }}>
            {episode.access === 'vip'
              ? 'Go VIP to stream every episode of every drama, ad-free.'
              : `Spend ${episode.coinPrice} coins to unlock Ep ${episode.number} and keep watching.`}
          </Text>
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl }}>
            <Button
              title={episode.access === 'vip' ? 'Get VIP' : `Unlock · ${episode.coinPrice}`}
              icon={episode.access === 'vip' ? 'star' : 'lock-open-outline'}
              variant={episode.access === 'vip' ? 'gold' : 'primary'}
              size="md"
              onPress={onRequestUnlock}
            />
            <Button title="Back" variant="outline" size="md" onPress={() => router.back()} />
          </View>
        </View>
      ) : null}

      {/* Right-side action rail */}
      <View style={styles.rail}>
        <RailButton colors={colors} styles={styles} icon={liked ? 'heart' : 'heart-outline'} label="Like" active={liked} onPress={() => setLiked((v) => !v)} />
        <RailButton colors={colors} styles={styles} icon={saved ? 'bookmark' : 'bookmark-outline'} label="Save" active={saved} onPress={() => setSaved((v) => !v)} />
        <RailButton colors={colors} styles={styles} icon="chatbubble-outline" label="3.2K" />
        <RailButton colors={colors} styles={styles} icon="share-social-outline" label="Share" />
        <RailButton colors={colors} styles={styles} icon="list" label="Episodes" />
      </View>

      {/* Bottom info block */}
      <View style={styles.bottomInfo} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm }}>
          <Badge tone="default" label={`Ep ${episode.number}`} />
          {isUnlocked ? <Badge tone="free" label="Playing" /> : null}
          {drama.isExclusive ? <Badge tone="new" label="Original" /> : null}
        </View>
        <Text variant="h3" numberOfLines={1}>{drama.title}</Text>
        <Text variant="caption" muted numberOfLines={2} style={{ marginTop: 4 }}>
          {episode.title.replace(`Ep ${episode.number} · `, '')}
        </Text>
        <ProgressBar progress={progress} height={2} style={{ marginTop: spacing.md }} />
      </View>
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
