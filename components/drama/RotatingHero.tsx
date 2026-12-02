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
 *
 * Only the `index` change triggers a fade. If the parent passes a new
 * `dramas` prop (e.g. because the catalog refetched with the same content)
 * we swap the visible drama silently — avoids the "hero reloads a few
 * times" flash you'd otherwise get on initial mount while the drama list
 * updates from cache → fresh fetch.
 */
export function RotatingHero({ dramas, intervalMs = 6000, fadeMs = 400 }: Props) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState<Drama | undefined>(dramas[0]);
  const opacity = useRef(new Animated.Value(1)).current;

  // Keep a ref to the latest dramas so timers and animation callbacks
  // always read the current list without re-subscribing on each update.
  const dramasRef = useRef(dramas);
  useEffect(() => { dramasRef.current = dramas; }, [dramas]);

  // Serialised "which dramas are featured" fingerprint. Only true content
  // changes cause this to flip — unrelated home re-renders don't.
  const key = dramas.map((d) => d.id).join('|');

  // When the featured set itself changes, reset to index 0 and swap the
  // visible drama silently (no fade — it's not a rotation tick, it's a
  // fresh content load).
  useEffect(() => {
    setIndex(0);
    setVisible(dramasRef.current[0]);
    opacity.setValue(1);
  }, [key, opacity]);

  // Auto-advance. Timer restarts only when the list length or interval
  // changes, not when the dramas array reference changes.
  useEffect(() => {
    if (dramas.length <= 1) return;
    const t = setInterval(() => {
      setIndex((i) => (i + 1) % dramasRef.current.length);
    }, intervalMs);
    return () => clearInterval(t);
  }, [dramas.length, intervalMs]);

  // Crossfade on index changes ONLY. Not on dramas-reference changes.
  // On the very first render index is 0 and visible already equals
  // dramas[0], so the effect no-ops — no spurious fade on mount.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (dramasRef.current.length <= 1) return;
    Animated.timing(opacity, {
      toValue: 0,
      duration: fadeMs / 2,
      useNativeDriver: true,
    }).start(() => {
      setVisible(dramasRef.current[index]);
      Animated.timing(opacity, {
        toValue: 1,
        duration: fadeMs / 2,
        useNativeDriver: true,
      }).start();
    });
  }, [index, opacity, fadeMs]);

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
