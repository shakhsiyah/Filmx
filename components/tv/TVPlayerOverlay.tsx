// Bottom-anchored overlay chrome for the TV player. Shows title + episode,
// time + duration, a focus-aware progress bar, and Play/Pause + Previous
// / Next buttons. Scrubbing happens via the D-pad (see app/(tv)/player.tsx
// useTVEventHandler) — the progress bar here is a read-only visualisation
// plus a thumb that doubles as the "scrub mode" focus target.

import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import { TVFocusable } from './TVFocusable';

type Props = {
  title: string;
  episodeLabel: string;
  currentTime: number;    // seconds
  duration: number;       // seconds
  paused: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
};

const formatTime = (s: number): string => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};

export function TVPlayerOverlay({
  title,
  episodeLabel,
  currentTime,
  duration,
  paused,
  hasPrevious,
  hasNext,
  onPlayPause,
  onPrevious,
  onNext,
}: Props) {
  const { colors } = useTheme();
  const pct = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: spacing.xl * 2,
          paddingTop: spacing.xl * 2,
          paddingBottom: spacing.xl,
        },
        titleRow: { marginBottom: spacing.md },
        title: { color: colors.text, fontSize: 28, fontWeight: '800' },
        episode: { color: colors.textMuted, fontSize: 16, marginTop: 2 },
        progressRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          marginBottom: spacing.md,
        },
        time: {
          color: colors.textMuted,
          fontVariant: ['tabular-nums'],
          fontSize: 14,
          minWidth: 60,
        },
        track: {
          flex: 1,
          height: 6,
          backgroundColor: 'rgba(255,255,255,0.18)',
          borderRadius: 3,
          overflow: 'hidden',
        },
        fill: {
          height: '100%',
          backgroundColor: colors.gold,
        },
        buttonRow: {
          flexDirection: 'row',
          gap: spacing.md,
          alignItems: 'center',
        },
        iconBtn: {
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: 'rgba(255,255,255,0.14)',
          alignItems: 'center',
          justifyContent: 'center',
        },
        playBtn: {
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: colors.gold,
          alignItems: 'center',
          justifyContent: 'center',
        },
        disabled: { opacity: 0.35 },
      }),
    [colors],
  );

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']}
        locations={[0.45, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.root}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.episode}>{episodeLabel}</Text>
        </View>

        <View style={styles.progressRow}>
          <Text style={styles.time}>{formatTime(currentTime)}</Text>
          <View style={styles.track}>
            <View style={{ ...styles.fill, width: `${pct * 100}%` }} />
          </View>
          <Text style={{ ...styles.time, textAlign: 'right' }}>
            -{formatTime(Math.max(0, duration - currentTime))}
          </Text>
        </View>

        <View style={styles.buttonRow}>
          <TVFocusable
            style={{ ...styles.iconBtn, ...(hasPrevious ? {} : styles.disabled) }}
            onPress={() => hasPrevious && onPrevious()}
            disabled={!hasPrevious}
          >
            <Ionicons name="play-skip-back" size={24} color={colors.text} />
          </TVFocusable>

          <TVFocusable hasTVPreferredFocus style={styles.playBtn} onPress={onPlayPause}>
            <Ionicons name={paused ? 'play' : 'pause'} size={30} color="#000" />
          </TVFocusable>

          <TVFocusable
            style={{ ...styles.iconBtn, ...(hasNext ? {} : styles.disabled) }}
            onPress={() => hasNext && onNext()}
            disabled={!hasNext}
          >
            <Ionicons name="play-skip-forward" size={24} color={colors.text} />
          </TVFocusable>
        </View>
      </View>
    </View>
  );
}
