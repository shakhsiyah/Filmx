import React, { useMemo } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useTheme, ForceDarkTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { theme } from '@/theme';
import { Drama } from '@/data/types';
import { prepareForPlayback } from '@/services/playerWarmup';

type Props = {
  drama: Drama;
};

// The hero sits over a dark backdrop image — force the dark palette inside
// so Button / Text children render white-on-dark regardless of the user's
// theme choice. Same pattern as the player.
export function HeroBanner({ drama }: Props) {
  return (
    <ForceDarkTheme>
      <HeroBannerInner drama={drama} />
    </ForceDarkTheme>
  );
}

function HeroBannerInner({ drama }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    wrap: {
      width: '100%',
      position: 'relative',
      backgroundColor: colors.bg,
    },
    content: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: spacing.xxl,
      paddingHorizontal: spacing.xl,
    },
    badgeRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginBottom: spacing.md,
    },
    title: {
      marginBottom: spacing.sm,
      // Hero sits on a dark scrim in both themes — force white so the
      // title stays legible in light mode (where `colors.text` is near-black).
      color: colors.onMedia,
      textShadowColor: 'rgba(0,0,0,0.6)',
      textShadowRadius: 8,
    },
    tagline: {
      color: colors.onMediaMuted,
      marginBottom: spacing.md,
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
      backgroundColor: colors.onMediaDim,
      marginHorizontal: 6,
    },
    meta: {
      color: colors.onMediaMuted,
    },
    buttonRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
  }), [colors]);
  const openDetails = () => router.push({ pathname: '/drama/[id]', params: { id: drama.id } });
  const play = () => {
    // Fire the drama + episodes + signed-URL prefetch BEFORE navigating so
    // the player's own on-mount effects find everything cached — cuts the
    // tap-to-first-frame latency by ~200-500ms.
    prepareForPlayback(drama.id);
    router.push({ pathname: '/player', params: { dramaId: drama.id, episodeNumber: '1' } });
  };

  return (
    <View style={[styles.wrap, { height: theme.layout.heroHeight }]}>
      <Image source={{ uri: drama.backdropUrl || drama.portraitUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />

      <LinearGradient
        colors={['rgba(0,0,0,0.25)', 'transparent', 'rgba(0,0,0,0.75)', '#000']}
        locations={[0, 0.35, 0.78, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.content}>
        <View style={styles.badgeRow}>
          {drama.isExclusive ? <Badge tone="new" label="Origin Max Original" /> : null}
          {drama.isNew ? <Badge tone="default" label="New" /> : null}
          {drama.topTenRank ? <Badge tone="top" label={`Top ${drama.topTenRank}`} /> : null}
        </View>

        <Text variant="display" style={styles.title}>
          {drama.title}
        </Text>

        {drama.tagline ? (
          <Text variant="body" style={styles.tagline}>
            {drama.tagline}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          <Text variant="caption" style={styles.meta}>
            {drama.genres.slice(0, 3).join(' · ')}
          </Text>
          <View style={styles.dot} />
          <Text variant="caption" style={styles.meta}>
            {drama.episodeCount} episodes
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

