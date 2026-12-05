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
import { prepareForPlayback } from '@/services/playerWarmup';

type Props = {
  drama: Drama;
  episode: Episode;
  progress: number;
  width?: number;
};

export function ContinueWatchingCard({ drama, episode, progress, width = 140 }: Props) {
  const { colors } = useTheme();
  // 9:16 portrait (matches drama poster aspect and the player itself).
  // Previously 16:9 landscape via backdropUrl — switched because the home
  // rail needs to show more cards per screen and match the vertical
  // orientation of the trailer feed + player.
  const h = Math.round(width * (16 / 9));
  const styles = useMemo(() => StyleSheet.create({
    imageWrap: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    playBadge: {
      // Slightly smaller + more translucent play badge — the taller card
      // has more vertical breathing room so the badge doesn't need to
      // dominate.
      position: 'absolute',
      left: '50%',
      top: '50%',
      marginLeft: -18,
      marginTop: -18,
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: 'rgba(255,255,255,0.92)',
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
      onPress={() => {
        prepareForPlayback(drama.id, episode.id);
        router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: String(episode.number) } });
      }}
      style={({ pressed }) => [{ width }, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.imageWrap, { width, height: h }]}>
        {/* Prefer portraitUrl (the drama's poster); fall back to backdropUrl
            when the CMS hasn't supplied a portrait variant. */}
        <Image
          source={{ uri: drama.portraitUrl || drama.backdropUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.65)', 'rgba(0,0,0,0.9)']}
          locations={[0.4, 0.75, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.playBadge}>
          <Ionicons name="play" size={16} color="#000" />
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

