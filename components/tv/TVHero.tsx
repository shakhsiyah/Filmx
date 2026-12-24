// Vertical-drama TV hero. Mirrors the DramaBox / ReelShort TV pattern for
// short-form 9:16 content: a tall portrait poster of the featured drama on
// one side, and an info column (title · meta · synopsis · CTA buttons) on
// the other. A blurred backdrop fills the whole hero block so the side
// gutters feel designed instead of empty.
//
// Avoids the Netflix-style full-bleed landscape hero which would either (a)
// stretch a vertical poster across a wide screen or (b) demand landscape
// backdrop art that short-drama catalogues often don't have.

import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { Drama } from '@/data/types';
import { TVFocusable } from './TVFocusable';
import { useTVScale } from './tvTokens';

type Props = {
  drama: Drama;
  autoFocus?: boolean;
};

export function TVHero({ drama, autoFocus }: Props) {
  const { colors } = useTheme();
  const t = useTVScale();

  // Poster takes 85% of hero height, stays 9:16, pinned to the left of the
  // info column. On a 1080p TV that's ~460×(820).
  const posterH = Math.round(t.heroHeight * 0.85);
  const posterW = Math.round((posterH * 9) / 16);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          height: t.heroHeight,
          width: '100%',
          position: 'relative',
          overflow: 'hidden',
        },
        bgArt: StyleSheet.absoluteFillObject,
        bgBlur: StyleSheet.absoluteFillObject,
        bgGrad: StyleSheet.absoluteFillObject,
        row: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: t.pagePadding * 1.5,
          gap: t.pagePadding,
        },
        poster: {
          width: posterW,
          height: posterH,
          borderRadius: t.s(14),
          overflow: 'hidden',
          backgroundColor: colors.surface,
        },
        info: { flex: 1, maxWidth: t.s(720) },
        badge: {
          color: colors.gold,
          fontSize: t.f(11),
          fontWeight: '800',
          letterSpacing: 3,
          textTransform: 'uppercase',
          marginBottom: t.s(6),
        },
        title: {
          color: colors.text,
          fontSize: t.f(36),
          lineHeight: t.f(42),
          fontWeight: '900',
          marginBottom: t.s(10),
          textShadowColor: 'rgba(0,0,0,0.9)',
          textShadowRadius: 8,
        },
        meta: {
          flexDirection: 'row',
          gap: t.s(10),
          marginBottom: t.s(12),
        },
        metaText: {
          color: 'rgba(255,255,255,0.75)',
          fontSize: t.f(13),
          fontWeight: '600',
        },
        dot: {
          width: 3,
          height: 3,
          borderRadius: 2,
          backgroundColor: 'rgba(255,255,255,0.4)',
          alignSelf: 'center',
        },
        synopsis: {
          color: 'rgba(255,255,255,0.85)',
          fontSize: t.f(14),
          lineHeight: t.f(20),
          marginBottom: t.s(16),
        },
        buttonRow: {
          flexDirection: 'row',
          gap: t.s(10),
          alignItems: 'center',
        },
        btnPrimary: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.s(6),
          paddingHorizontal: t.s(20),
          paddingVertical: t.s(10),
          borderRadius: 999,
          backgroundColor: colors.gold,
        },
        btnPrimaryLabel: { color: '#000', fontSize: t.f(14), fontWeight: '800' },
        btnSecondary: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.s(6),
          paddingHorizontal: t.s(20),
          paddingVertical: t.s(10),
          borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.12)',
        },
        btnSecondaryLabel: { color: colors.text, fontSize: t.f(14), fontWeight: '700' },
      }),
    [t, colors, posterW, posterH],
  );

  const metaParts = [
    drama.episodeCount ? `${drama.episodeCount} episodes` : null,
    drama.genres[0],
    drama.rating ? `★ ${drama.rating.toFixed(1)}` : null,
  ].filter(Boolean) as string[];

  return (
    <View style={styles.root}>
      {/* Full-hero backdrop: either the drama's landscape art or a stretched
          poster, heavily blurred. Side gutters read as atmosphere. */}
      <Image
        source={{ uri: drama.backdropUrl || drama.portraitUrl || drama.posterUrl }}
        style={styles.bgArt}
        contentFit="cover"
        transition={300}
      />
      <BlurView intensity={60} tint="dark" style={styles.bgBlur} />
      <LinearGradient
        colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0.85)']}
        locations={[0, 1]}
        style={styles.bgGrad}
      />

      <View style={styles.row}>
        {/* Sharp vertical poster — the actual content artwork, not blurred. */}
        <View style={styles.poster}>
          <Image
            source={{ uri: drama.portraitUrl || drama.posterUrl || drama.backdropUrl }}
            style={StyleSheet.absoluteFillObject}
            contentFit="cover"
            transition={160}
          />
        </View>

        <View style={styles.info}>
          <Text style={styles.badge}>Origin Max · Featured</Text>
          <Text style={styles.title} numberOfLines={2}>{drama.title}</Text>

          {metaParts.length > 0 && (
            <View style={styles.meta}>
              {metaParts.map((m, i) => (
                <React.Fragment key={m}>
                  {i > 0 && <View style={styles.dot} />}
                  <Text style={styles.metaText}>{m}</Text>
                </React.Fragment>
              ))}
            </View>
          )}

          {!!drama.synopsis && (
            <Text style={styles.synopsis} numberOfLines={3}>{drama.synopsis}</Text>
          )}

          <View style={styles.buttonRow}>
            <TVFocusable
              hasTVPreferredFocus={autoFocus}
              style={styles.btnPrimary}
              onPress={() => router.push({ pathname: '/(tv)/player', params: { dramaId: drama.id } })}
            >
              <Ionicons name="play" size={t.f(14)} color="#000" />
              <Text style={styles.btnPrimaryLabel}>Play Now</Text>
            </TVFocusable>
            <TVFocusable
              style={styles.btnSecondary}
              onPress={() => router.push({ pathname: '/(tv)/player', params: { dramaId: drama.id } })}
            >
              <Ionicons name="information-circle-outline" size={t.f(14)} color={colors.text} />
              <Text style={styles.btnSecondaryLabel}>More Info</Text>
            </TVFocusable>
          </View>
        </View>
      </View>
    </View>
  );
}
