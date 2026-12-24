// 10-foot drama card. Matches the tablet-home density: 2:3 portrait poster
// with a gradient-bottom title overlay. Font + border radius pulled from
// useTVScale so the type stays proportional at 960 dp / 1280 dp / 1920 dp.

import React, { useMemo } from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { Drama } from '@/data/types';
import { TVFocusable } from './TVFocusable';
import { useTVScale } from './tvTokens';

type Props = {
  drama: Drama;
  width?: number;
  hasTVPreferredFocus?: boolean;
};

const ASPECT = 2 / 3;

export function TVDramaCard({ drama, width, hasTVPreferredFocus }: Props) {
  const { colors } = useTheme();
  const t = useTVScale();
  const w = width ?? t.cardWidth;
  const h = Math.round(w / ASPECT);

  const imageUrl = drama.portraitUrl || drama.posterUrl || drama.backdropUrl;
  // One-time diagnostic — surfaces empty / bogus artwork URLs in Metro logs
  // so we can tell "no image" from "silently failing to decode".
  React.useEffect(() => {
    if (!imageUrl) {
      // eslint-disable-next-line no-console
      console.warn('[TVDramaCard] missing artwork', { id: drama.id, title: drama.title, portraitUrl: drama.portraitUrl, posterUrl: drama.posterUrl, backdropUrl: drama.backdropUrl });
    }
  }, [imageUrl, drama.id, drama.title, drama.portraitUrl, drama.posterUrl, drama.backdropUrl]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          width: w,
          height: h,
          borderRadius: t.s(10),
          backgroundColor: colors.surfaceAlt ?? colors.surface,
          overflow: 'hidden',
        },
        bg: StyleSheet.absoluteFillObject,
        gradient: StyleSheet.absoluteFillObject,
        titleWrap: {
          position: 'absolute',
          left: t.s(6),
          right: t.s(6),
          bottom: t.s(6),
        },
        title: {
          color: colors.text,
          fontSize: t.f(12),
          fontWeight: '800',
          textShadowColor: 'rgba(0,0,0,0.9)',
          textShadowRadius: 5,
        },
      }),
    [colors, t, w, h],
  );

  return (
    <TVFocusable
      hasTVPreferredFocus={hasTVPreferredFocus}
      style={styles.card as ViewStyle}
      onPress={() => router.push({ pathname: '/(tv)/player', params: { dramaId: drama.id } })}
    >
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={styles.bg}
          contentFit="cover"
          transition={160}
          onError={(err) => {
            // eslint-disable-next-line no-console
            console.warn('[TVDramaCard] image load failed', { url: imageUrl, err });
          }}
          onLoad={() => {
            // eslint-disable-next-line no-console
            if (!(globalThis as any).__TV_IMG_OK__) {
              (globalThis as any).__TV_IMG_OK__ = true;
              console.log('[TVDramaCard] first image loaded OK →', imageUrl);
            }
          }}
        />
      ) : (
        // No artwork URL available — show a neutral placeholder tile so the
        // card doesn't render as a bare dark rectangle (helps diagnose).
        <View style={[styles.bg, { backgroundColor: colors.surfaceAlt ?? '#1C1C21' }]} />
      )}
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.85)']}
        locations={[0.55, 1]}
        style={styles.gradient}
      />
      <View style={styles.titleWrap}>
        <Text style={styles.title} numberOfLines={1}>{drama.title}</Text>
      </View>
    </TVFocusable>
  );
}
