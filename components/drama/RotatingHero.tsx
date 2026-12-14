import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, FlatList, View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { prepareForPlayback } from '@/services/playerWarmup';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = Math.round(SCREEN_WIDTH * (4 / 3));

type Props = {
  dramas: Drama[];
  /** ms between auto-advances. Default 6000. */
  intervalMs?: number;
};

export function RotatingHero({ dramas, intervalMs = 6000 }: Props) {
  const [index, setIndex] = useState(0);
  const flatRef = useRef<FlatList<Drama>>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval>>();
  const { colors } = useTheme();

  const advance = useCallback(() => {
    setIndex((i) => {
      const next = (i + 1) % dramas.length;
      flatRef.current?.scrollToIndex({ index: next, animated: true });
      return next;
    });
  }, [dramas.length]);

  const startTimer = useCallback(() => {
    if (dramas.length <= 1) return;
    clearInterval(intervalRef.current);
    intervalRef.current = setInterval(advance, intervalMs);
  }, [advance, dramas.length, intervalMs]);

  useEffect(() => {
    startTimer();
    return () => clearInterval(intervalRef.current);
  }, [startTimer]);

  const onMomentumScrollEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      const newIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
      setIndex(newIndex);
      startTimer();
    },
    [startTimer],
  );

  if (dramas.length === 0) return null;

  const drama = dramas[index] ?? dramas[0];

  const openDetails = () =>
    router.push({ pathname: '/drama/[id]', params: { id: drama.id } });
  const play = () => {
    prepareForPlayback(drama.id);
    router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: '1' } });
  };

  return (
    <View>
      {/* Swipeable image strip */}
      <FlatList
        ref={flatRef}
        data={dramas}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onMomentumScrollEnd={onMomentumScrollEnd}
        keyExtractor={(d) => d.id}
        getItemLayout={(_, i) => ({ length: SCREEN_WIDTH, offset: SCREEN_WIDTH * i, index: i })}
        renderItem={({ item }) => (
          <Image
            source={{ uri: item.portraitUrl || item.backdropUrl }}
            style={{ width: SCREEN_WIDTH, height: HERO_HEIGHT }}
            contentFit="cover"
          />
        )}
      />

      {/* Dots — below image, above meta */}
      {dramas.length > 1 && (
        <View style={styles.dotsRow}>
          {dramas.map((d, i) => (
            <View key={d.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      )}

      {/* Meta + action buttons */}
      <View style={[styles.content, { backgroundColor: colors.bg }]}>
        <View style={styles.metaRow}>
          <Text variant="caption" style={{ color: colors.textMuted }}>
            {drama.genres.slice(0, 3).join(' · ')}
          </Text>
          <View style={[styles.metaDot, { backgroundColor: colors.textMuted }]} />
          <Text variant="caption" style={{ color: colors.textMuted }}>
            {drama.episodeCount} episode{drama.episodeCount === 1 ? '' : 's'}
          </Text>
        </View>
        <View style={styles.buttonRow}>
          <Button
            title="Play"
            icon="play"
            variant="primary"
            size="md"
            onPress={play}
            style={{ flex: 1, marginRight: spacing.sm }}
          />
          <Button
            title="More Info"
            icon="information-circle-outline"
            variant="secondary"
            size="md"
            onPress={openDetails}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  dotActive: {
    width: 18,
    backgroundColor: '#fff',
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    marginHorizontal: 6,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
