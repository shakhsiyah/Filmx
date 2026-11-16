import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import Svg, { Text as SvgText } from 'react-native-svg';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';

type Props = {
  drama: Drama;
  rank: number;
};

export function Top10Card({ drama, rank }: Props) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/drama/[id]', params: { id: drama.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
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
        <Image source={{ uri: drama.posterUrl }} style={StyleSheet.absoluteFillObject} contentFit="cover" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginRight: spacing.md,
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
});
