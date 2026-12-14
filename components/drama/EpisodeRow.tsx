import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Episode } from '@/data/types';
import { useDownloadsStore } from '@/store/useDownloadsStore';
import { DownloadProgressRing } from '@/components/drama/DownloadProgressRing';
import { useVideoThumbnail } from '@/hooks/useVideoThumbnail';

type Props = {
  episode: Episode;
  isUnlocked: boolean;
  isPlaying?: boolean;
  onPress: () => void;
  // When set, renders a download control next to the duration. Both state
  // and progress are subscribed with narrow selectors; progress updates
  // are throttled to 2Hz in the store so only one row re-renders at most
  // twice per second during a download.
  onToggleDownload?: () => void;
};

function EpisodeRowImpl({ episode, isUnlocked, isPlaying, onPress, onToggleDownload }: Props) {
  const downloadState = useDownloadsStore((s) => s.states[episode.id]);
  const downloadProgress = useDownloadsStore((s) => s.progress[episode.id]);
  const { colors } = useTheme();
  // Extract a frame at 15 s into the episode — past any title card, representative
  // of the actual scene. Falls back to thumbnailUrl if the native module isn't
  // linked or the URL isn't reachable.
  const generatedThumb = useVideoThumbnail(episode.videoUrl, episode.id, 15);
  const styles = useMemo(() => StyleSheet.create({
    row: {
      flexDirection: 'row',
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      marginBottom: spacing.sm,
    },
    playing: {
      borderWidth: 1,
      borderColor: colors.brand,
    },
    thumbWrap: {
      width: 72,
      aspectRatio: 9 / 16,
      borderRadius: radius.sm,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
      marginRight: spacing.md,
    },
    lockOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      padding: 4,
      backgroundColor: 'rgba(0,0,0,0.6)',
      borderBottomLeftRadius: radius.sm,
    },
    playOverlay: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.2)',
    },
    meta: {
      flex: 1,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
  }), [colors]);
  const lockIcon =
    episode.access === 'free' || isUnlocked
      ? null
      : episode.access === 'vip'
      ? 'star'
      : 'lock-closed';

  const badge = (() => {
    if (isUnlocked) return <Badge tone="free" label="Unlocked" icon="checkmark-circle" />;
    if (episode.access === 'free') return <Badge tone="free" label="Free" />;
    if (episode.access === 'vip') return <Badge tone="vip" label="VIP" icon="star" />;
    return <Badge tone="coin" label={`${episode.coinPrice} coins`} icon="lock-closed" />;
  })();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        isPlaying && styles.playing,
        pressed && { opacity: 0.85 },
      ]}
    >
      <View style={styles.thumbWrap}>
        <Image source={{ uri: generatedThumb || episode.thumbnailUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        {lockIcon && !isUnlocked ? (
          <View style={styles.lockOverlay}>
            <Ionicons name={lockIcon as any} size={20} color={colors.text} />
          </View>
        ) : (
          <View style={styles.playOverlay}>
            <Ionicons name={isPlaying ? 'pause' : 'play'} size={18} color={colors.text} />
          </View>
        )}
      </View>
      <View style={styles.meta}>
        <Text variant="caption" muted style={{ marginBottom: 2 }}>
          Episode {episode.number}
        </Text>
        <View style={styles.titleRow}>
          <Text variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>
            {episode.title}
          </Text>
          <Text variant="small" muted>
            {Math.round(episode.durationSec / 60) || 1}m
          </Text>
          {onToggleDownload ? (
            <Pressable
              onPress={(e) => { e.stopPropagation?.(); onToggleDownload(); }}
              hitSlop={10}
              style={{ marginLeft: 4, padding: 2, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 24, justifyContent: 'center' }}
            >
              {downloadState === 'downloading' ? (
                <DownloadProgressRing
                  ratio={typeof downloadProgress === 'number' ? downloadProgress : 0}
                  color={colors.brand}
                  trackColor={colors.border}
                />
              ) : (
                <Ionicons
                  name={downloadState === 'done' ? 'checkmark-circle' : 'cloud-download-outline'}
                  size={18}
                  color={downloadState === 'done' ? colors.success : colors.text}
                />
              )}
            </Pressable>
          ) : null}
        </View>
        <Text variant="caption" muted numberOfLines={2} style={{ marginTop: 2 }}>
          {episode.synopsis}
        </Text>
        <View style={{ marginTop: spacing.sm }}>{badge}</View>
      </View>
    </Pressable>
  );
}

// Memoize so a progress tick in the downloads store (which only mutates
// the *downloading* row's own state slice) can't bubble up into a parent
// re-render and trigger reconciliation of every row — that was dropping
// scroll gesture frames on the drama detail page.
export const EpisodeRow = React.memo(EpisodeRowImpl);

