import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { VttCue } from '@/hooks/useParsedVtt';
import { findActiveCue } from '@/hooks/useParsedVtt';

/**
 * Renders the WebVTT cue active at the given playback position, styled to
 * the user's chosen size. We render our own overlay instead of relying on
 * react-native-video's native text tracks because iOS AVPlayer ignores the
 * library's `subtitleStyle.fontSize` — sizing captions is controlled by iOS
 * system accessibility prefs, which users shouldn't have to leave the app to
 * change. This gives us complete parity with the modal's Subtitle Size chips
 * and works identically on both platforms.
 *
 * Deliberately simple styling: white text, semi-transparent black pill, drop
 * shadow. Matches the look every major streaming app settled on and avoids
 * yet another "customise your captions" sub-sheet.
 */
export function SubtitleOverlay({
  cues,
  positionSec,
  fontSize,
  bottomInset = 56,
}: {
  cues: VttCue[];
  positionSec: number;
  fontSize: number;
  /** Lifted up from the video bottom edge so controls / seek bar don't cover captions. */
  bottomInset?: number;
}) {
  const cue = useMemo(() => findActiveCue(cues, positionSec), [cues, positionSec]);
  if (!cue) return null;

  return (
    <View style={[styles.container, { bottom: bottomInset }]} pointerEvents="none">
      <View style={styles.bg}>
        <Text style={[styles.text, { fontSize, lineHeight: Math.round(fontSize * 1.3) }]}>
          {cue.text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0, right: 0,
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  bg: {
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 4,
    maxWidth: '100%',
  },
  text: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
