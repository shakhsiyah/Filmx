import React, { useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { theme } from '@/theme';
import { Drama } from '@/data/types';
import { DislikeContentSheet } from '@/components/drama/DislikeContentSheet';

const fmtViews = (n: number): string => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
};

export type DramaCardVariant = 'poster' | 'posterLarge' | 'wide' | 'continue';

type Props = {
  drama: Drama;
  variant?: DramaCardVariant;
  progress?: number;
  width?: number;
  style?: ViewStyle;
  onPress?: () => void;
  showMeta?: boolean;
  rank?: number;
};

export function DramaCard({
  drama,
  variant = 'poster',
  progress,
  width,
  style,
  onPress,
  showMeta = true,
  rank,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    imageWrapper: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    badgeRow: {
      position: 'absolute',
      top: spacing.sm,
      left: spacing.sm,
      flexDirection: 'row',
      gap: 4,
    },
    statusRow: {
      position: 'absolute',
      bottom: spacing.sm,
      left: spacing.sm,
      flexDirection: 'row',
      gap: 4,
    },
    rankBadge: {
      position: 'absolute',
      top: spacing.sm,
      right: spacing.sm,
      backgroundColor: colors.brand,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: radius.sm,
    },
    progressTrack: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 3,
      backgroundColor: 'rgba(255,255,255,0.2)',
    },
    progressFill: {
      height: 3,
      backgroundColor: colors.brand,
    },
    meta: {
      marginTop: spacing.sm,
    },
    subMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 2,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.textDim,
      marginHorizontal: 6,
    },
  }), [colors]);
  // Only fall back to the drama-detail route when the caller DIDN'T pass an
  // onPress. The previous `onPress?.() ?? router.push(...)` fired both — the
  // optional-call returns undefined, which the `??` then treats as "no
  // handler," pushing the drama screen on top of whatever the caller just
  // navigated to.
  const handlePress = () => {
    if (onPress) { onPress(); return; }
    router.push({ pathname: '/drama/[id]', params: { id: drama.id } });
  };

  const [dislikeOpen, setDislikeOpen] = useState(false);
  const handleLongPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setDislikeOpen(true);
  };

  const w = width ?? (variant === 'posterLarge' ? theme.layout.cardWidth.lg : variant === 'wide' || variant === 'continue' ? theme.layout.cardWidth.xl : theme.layout.cardWidth.md);
  const h =
    variant === 'wide' || variant === 'continue'
      ? Math.round(w / (16 / 9))
      : Math.round(w / theme.layout.posterVerticalAspect);

  const imageUrl = variant === 'wide' || variant === 'continue' ? drama.backdropUrl : drama.posterUrl;

  return (
    <Pressable
      onPress={handlePress}
      onLongPress={handleLongPress}
      delayLongPress={450}
      style={({ pressed }) => [{ width: w }, pressed && { opacity: 0.85 }, style]}
    >
      <View style={[styles.imageWrapper, { width: w, height: h }]}>
        <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="bottom" transition={160} />

        <View style={styles.badgeRow}>
          {drama.isExclusive ? <Badge tone="new" label="Original" /> : null}
          {drama.isNew && !drama.isExclusive ? <Badge tone="new" label="New" /> : null}
        </View>

        {rank ? (
          <View style={styles.rankBadge}>
            <Text variant="small" style={{ color: colors.onMedia, fontWeight: '900' }}>
              #{rank}
            </Text>
          </View>
        ) : null}

        <View style={styles.statusRow}>
          {drama.isCompleted ? <Badge tone="free" label="Complete" icon="checkmark-circle" /> : null}
        </View>

        {progress !== undefined ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
        ) : null}
      </View>

      {showMeta ? (
        <View style={styles.meta}>
          <Text variant="caption" numberOfLines={1} style={{ fontWeight: '700' }}>
            {drama.title}
          </Text>
          <View style={styles.subMeta}>
            <Text variant="small" muted numberOfLines={1}>
              {drama.episodeCount} eps
            </Text>
            <View style={styles.dot} />
            <Ionicons name="star" size={10} color={colors.gold} />
            <Text variant="small" muted style={{ marginLeft: 2 }}>
              {drama.rating.toFixed(1)}
            </Text>
            <View style={styles.dot} />
            <Ionicons name="play" size={9} color={colors.textMuted} />
            <Text variant="small" muted style={{ marginLeft: 2 }}>
              {fmtViews(drama.totalViews ?? 0)}
            </Text>
          </View>
        </View>
      ) : null}

      <DislikeContentSheet
        visible={dislikeOpen}
        drama={drama}
        onClose={() => setDislikeOpen(false)}
      />
    </Pressable>
  );
}

