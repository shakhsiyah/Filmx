import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Text as SvgText } from 'react-native-svg';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';

type Props = {
  drama: Drama;
  rank: number;
};

export function Top10Card({ drama, rank }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    wrap: {
      marginRight: spacing.md,
      width: 108 + 82 - 18, // poster + number overlap
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-end',
    },
    numberSvg: {
      marginRight: -18,
    },
    poster: {
      width: 108,
      height: 160,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    meta: {
      paddingLeft: 82 - 18, // align text under the poster, not the number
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
      <View style={styles.row}>
        <Svg width={82} height={168} style={styles.numberSvg}>
          <SvgText
            x={0}
            y={150}
            fontSize={160}
            fontWeight="900"
            fill="#0A0A0C"
            stroke={colors.borderStrong}
            strokeWidth={2}
          >
            {rank}
          </SvgText>
        </Svg>
        <View style={styles.poster}>
          <Image source={{ uri: drama.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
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

