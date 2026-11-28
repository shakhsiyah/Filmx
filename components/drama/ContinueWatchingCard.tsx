import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Drama, Episode } from '@/data/types';

type Props = {
  drama: Drama;
  episode: Episode;
  progress: number;
  width?: number;
};

export function ContinueWatchingCard({ drama, episode, progress, width = 220 }: Props) {
  const { colors } = useTheme();
  const h = Math.round(width / (16 / 9));
  const styles = useMemo(() => StyleSheet.create({
    imageWrap: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    playBadge: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      marginLeft: -22,
      marginTop: -22,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(255,255,255,0.95)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    infoRow: {
      position: 'absolute',
      left: spacing.sm,
      right: spacing.sm,
      bottom: 10,
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    trackOuter: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 3,
      backgroundColor: 'rgba(255,255,255,0.18)',
    },
    trackFill: {
      height: 3,
      backgroundColor: colors.brand,
    },
  }), [colors]);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: String(episode.number) } })}
      style={({ pressed }) => [{ width }, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.imageWrap, { width, height: h }]}>
        <Image source={{ uri: drama.backdropUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} style={StyleSheet.absoluteFill} />
        <View style={styles.playBadge}>
          <Ionicons name="play" size={18} color="#000" />
        </View>
        <View style={styles.infoRow}>
          <Text variant="small" style={{ color: colors.onMedia, fontWeight: '700' }}>
            Ep {episode.number}
          </Text>
          <Text variant="small" style={{ color: colors.onMediaMuted }}>
            {Math.round(progress * 100)}%
          </Text>
        </View>
        <View style={styles.trackOuter}>
          <View style={[styles.trackFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      </View>
      <Text variant="caption" numberOfLines={1} style={{ marginTop: spacing.sm, fontWeight: '700' }}>
        {drama.title}
      </Text>
      <Text variant="small" muted numberOfLines={1}>
        {episode.title}
      </Text>
    </Pressable>
  );
}

