import React, { useEffect, useRef, useState } from 'react';
import { Animated, View, StyleSheet } from 'react-native';
import { HeroBanner } from './HeroBanner';
import { Drama } from '@/data/types';

type Props = {
  dramas: Drama[];
  /** ms between auto-advances. Default 6000 (Netflix-adjacent). */
  intervalMs?: number;
  /** ms for the crossfade. Default 400. */
  fadeMs?: number;
};

/**
 * Home hero banner that cycles through the Featured-flagged dramas with a
 * crossfade. Single-drama lists render as a static HeroBanner (no timer).
 * Zero-length lists render nothing — caller should guard before mount.
 */
export function RotatingHero({ dramas, intervalMs = 6000, fadeMs = 400 }: Props) {
  const [index, setIndex] = useState(0);
  const opacity = useRef(new Animated.Value(1)).current;
  // Keep `pending` separate so we only swap the rendered drama AT the
  // midpoint of the fade — avoids showing a half-faded old image next to
  // a half-faded new one.
  const [visible, setVisible] = useState(dramas[0]);

  useEffect(() => {
    if (dramas.length <= 1) return;
    const t = setInterval(() => {
      setIndex((i) => (i + 1) % dramas.length);
    }, intervalMs);
    return () => clearInterval(t);
  }, [dramas.length, intervalMs]);

  useEffect(() => {
    if (dramas.length <= 1) return;
    // Fade out, swap source, fade back in.
    Animated.timing(opacity, {
      toValue: 0,
      duration: fadeMs / 2,
      useNativeDriver: true,
    }).start(() => {
      setVisible(dramas[index]);
      Animated.timing(opacity, {
        toValue: 1,
        duration: fadeMs / 2,
        useNativeDriver: true,
      }).start();
    });
  }, [index, dramas, opacity, fadeMs]);

  if (dramas.length === 0) return null;

  if (dramas.length === 1) {
    return <HeroBanner drama={dramas[0]} />;
  }

  return (
    <View>
      <Animated.View style={{ opacity }}>
        <HeroBanner drama={visible ?? dramas[0]} />
      </Animated.View>
      <View style={styles.dotsRow} pointerEvents="none">
        {dramas.map((d, i) => (
          <View
            key={d.id}
            style={[styles.dot, i === index && styles.dotActive]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dotsRow: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 6, height: 6, borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  dotActive: {
    width: 18,
    backgroundColor: '#fff',
  },
});
