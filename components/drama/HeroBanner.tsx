import React, { useMemo } from 'react';
import { Dimensions, View, StyleSheet } from 'react-native';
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
  drama: Drama;
};

export function HeroBanner({ drama }: Props) {
  return <HeroBannerInner drama={drama} />;
}

function HeroBannerInner({ drama }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    image: {
      width: '100%',
      height: HERO_HEIGHT,
    },
    content: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      paddingBottom: spacing.lg,
      backgroundColor: colors.bg,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.lg,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.textMuted,
      marginHorizontal: 6,
    },
    meta: {
      color: colors.textMuted,
    },
    buttonRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
  }), [colors]);

  const openDetails = () => router.push({ pathname: '/drama/[id]', params: { id: drama.id } });
  const play = () => {
    prepareForPlayback(drama.id);
    router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: '1' } });
  };

  return (
    <View>
      {/* Clean image — no overlay, no text */}
      <Image
        source={{ uri: drama.portraitUrl || drama.backdropUrl }}
        style={styles.image}
        contentFit="cover"
      />

      {/* Content below the image */}
      <View style={styles.content}>
        <View style={styles.metaRow}>
          <Text variant="caption" style={styles.meta}>
            {drama.genres.slice(0, 3).join(' · ')}
          </Text>
          <View style={styles.dot} />
          <Text variant="caption" style={styles.meta}>
            {drama.episodeCount} episode{drama.episodeCount === 1 ? '' : 's'}
          </Text>
        </View>

        <View style={styles.buttonRow}>
          <Button title="Play" icon="play" variant="primary" size="md" onPress={play} style={{ flex: 1, marginRight: spacing.sm }} />
          <Button title="More Info" icon="information-circle-outline" variant="secondary" size="md" onPress={openDetails} style={{ flex: 1 }} />
        </View>
      </View>
    </View>
  );
}
