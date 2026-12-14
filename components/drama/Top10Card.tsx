import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { theme } from '@/theme';
import { Drama } from '@/data/types';

type Props = {
  drama: Drama;
  rank: number;
};

const POSTER_W = theme.layout.cardWidth.md;
const POSTER_H = Math.round(POSTER_W / theme.layout.posterVerticalAspect);

export function Top10Card({ drama, rank }: Props) {
  const { colors } = useTheme();

  const styles = useMemo(() => StyleSheet.create({
    wrap: {
      marginRight: spacing.md,
      width: POSTER_W,
    },
    poster: {
      width: POSTER_W,
      height: POSTER_H,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    rankBadge: {
      position: 'absolute',
      top: spacing.xs,
      left: spacing.xs,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    rankText: {
      fontSize: 22,
      fontWeight: '900',
      color: '#F5B63A',
      lineHeight: 24,
    },
    meta: {
      paddingTop: spacing.xs,
      gap: 2,
    },
    title: {
      fontWeight: '700',
      color: colors.text,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
  }), [colors]);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/drama/[id]', params: { id: drama.id } })}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.poster}>
        <Image source={{ uri: drama.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="bottom" />
        <View style={styles.rankBadge} pointerEvents="none">
          <Text style={styles.rankText}>{rank}</Text>
        </View>
      </View>
      <View style={styles.meta}>
        <Text variant="caption" numberOfLines={1} style={styles.title}>{drama.title}</Text>
        <View style={styles.ratingRow}>
          <Text variant="small" muted>{drama.episodeCount} eps  •  </Text>
          <Ionicons name="star" size={10} color={colors.gold} />
          <Text variant="small" muted> {drama.rating.toFixed(1)}</Text>
        </View>
      </View>
    </Pressable>
  );
}
