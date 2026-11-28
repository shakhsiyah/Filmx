import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  PanResponder,
  LayoutChangeEvent,
  GestureResponderEvent,
  Text,
  Image,
} from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { SpriteFrame } from '@/components/player/SpriteFrame';

type Props = {
  /** 0 – 1 progress reported by the video player. Ignored while the user is dragging. */
  progress: number;
  /** Fires when the user touches the bar. Caller should pause progress updates (otherwise the thumb jumps). */
  onSeekStart?: () => void;
  /** Fires on every drag update with the current 0 – 1 fraction. */
  onSeekUpdate?: (fraction: number) => void;
  /** Fires once when the user lifts off, with the final 0 – 1 fraction. Caller should call the player's seek() with fraction * duration. */
  onSeekEnd?: (fraction: number) => void;
  /** Episode duration in seconds. Enables the MM:SS / MM:SS readout in the preview card. */
  durationSeconds?: number;
  /** Scrub-preview sprite sheet (grid of frames). When set, the preview card
   *  renders the actual video frame at the scrub position. Falls back to
   *  `previewThumbnailUrl` when omitted. */
  sprite?: { url: string; columns: number; rows: number; intervalSec: number };
  /** Static poster shown in the preview card when no sprite is available. */
  previewThumbnailUrl?: string;
  /** Overall vertical hit area. The bar itself is 3 px tall normally, 8 px while scrubbing. */
  touchHeight?: number;
  /** Disable touch — used for locked episodes. */
  disabled?: boolean;
};

const PREVIEW_W = 130;
const PREVIEW_H = 200;
const PREVIEW_MARGIN = 8; // horizontal breathing room from the screen edges

const formatTime = (s: number): string => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const t = Math.floor(s);
  const mm = Math.floor(t / 60);
  const ss = t % 60;
  return `${mm}:${ss.toString().padStart(2, '0')}`;
};

/**
 * Scrubbable progress bar with a DramaBox-style preview overlay. Thin red
 * line during normal playback; while dragging it fattens into a chunky white
 * track with a thumb and shows a floating card above the finger containing
 * the episode thumbnail + MM:SS / MM:SS readout.
 *
 * Preview thumbnail accuracy: this does NOT show the exact frame at the scrub
 * position — that would need a sprite sheet generated per-episode on ingest.
 * The static episode poster is shown instead, which gives the user visual
 * grounding ("you're scrubbing inside this episode") even if the exact
 * contents of the moment aren't rendered.
 *
 * Uses React Native's built-in PanResponder — no extra deps required.
 */
export function Scrubber({
  progress,
  onSeekStart,
  onSeekUpdate,
  onSeekEnd,
  durationSeconds,
  sprite,
  previewThumbnailUrl,
  touchHeight = 36,
  disabled = false,
}: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [dragFraction, setDragFraction] = useState(0);

  const widthRef = useRef(0);
  const scrubbingRef = useRef(false);
  const dragFractionRef = useRef(0);

  // The parent passes inline callbacks that get new refs every render. If we
  // put them in the useMemo deps below, the PanResponder gets recreated
  // mid-gesture — which cancels the drag the moment setScrubbing triggers a
  // re-render. Keep the latest callbacks in refs so the responder stays stable.
  const disabledRef = useRef(disabled);
  const onSeekStartRef = useRef(onSeekStart);
  const onSeekUpdateRef = useRef(onSeekUpdate);
  const onSeekEndRef = useRef(onSeekEnd);
  useEffect(() => { disabledRef.current = disabled; }, [disabled]);
  useEffect(() => { onSeekStartRef.current = onSeekStart; }, [onSeekStart]);
  useEffect(() => { onSeekUpdateRef.current = onSeekUpdate; }, [onSeekUpdate]);
  useEffect(() => { onSeekEndRef.current = onSeekEnd; }, [onSeekEnd]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    widthRef.current = w;
    setWidth(w);
  };

  const fractionFromTouch = (e: GestureResponderEvent): number => {
    const x = e.nativeEvent.locationX;
    if (widthRef.current <= 0) return 0;
    return Math.min(1, Math.max(0, x / widthRef.current));
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabledRef.current,
        onMoveShouldSetPanResponder: () => !disabledRef.current,
        onStartShouldSetPanResponderCapture: () => !disabledRef.current,
        onMoveShouldSetPanResponderCapture: () => !disabledRef.current,
        // Refuse to surrender the responder to an ancestor (ScrollView/FlatList)
        // mid-drag — without this, a slight angular motion lets the pager steal
        // the gesture and the thumb stops following the finger.
        onPanResponderTerminationRequest: () => false,

        onPanResponderGrant: (e) => {
          scrubbingRef.current = true;
          setScrubbing(true);
          const f = fractionFromTouch(e);
          dragFractionRef.current = f;
          setDragFraction(f);
          onSeekStartRef.current?.();
          onSeekUpdateRef.current?.(f);
        },
        onPanResponderMove: (e) => {
          const f = fractionFromTouch(e);
          dragFractionRef.current = f;
          setDragFraction(f);
          onSeekUpdateRef.current?.(f);
        },
        onPanResponderRelease: (e) => {
          const f = fractionFromTouch(e);
          scrubbingRef.current = false;
          setScrubbing(false);
          onSeekEndRef.current?.(f);
        },
        onPanResponderTerminate: () => {
          scrubbingRef.current = false;
          setScrubbing(false);
          onSeekEndRef.current?.(dragFractionRef.current);
        },
      }),
    // No deps — this responder is created ONCE and lives for the component's
    // lifetime. All dynamic values are read through refs above.
    [],
  );

  const shown = scrubbing ? dragFraction : Math.min(1, Math.max(0, progress));
  const barHeight = scrubbing ? 8 : 3;
  const thumbSize = scrubbing ? 18 : 0;
  const trackColor = scrubbing ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.22)';
  const fillColor = scrubbing ? '#FFFFFF' : colors.brand;

  // Preview card position — centred on the thumb, clamped to the screen edges.
  const dur = durationSeconds ?? 0;
  const scrubSeconds = dur * shown;
  const rawX = width * shown - PREVIEW_W / 2;
  const previewLeft = Math.min(
    Math.max(PREVIEW_MARGIN, rawX),
    Math.max(PREVIEW_MARGIN, width - PREVIEW_W - PREVIEW_MARGIN),
  );

  return (
    <View style={styles.container}>
      {scrubbing ? (
        <View
          pointerEvents="none"
          style={[styles.previewWrap, { left: previewLeft }]}
        >
          <View style={styles.previewCard}>
            {sprite && dur > 0 ? (
              <SpriteFrame
                sprite={sprite}
                currentSec={scrubSeconds}
                width={PREVIEW_W}
                height={PREVIEW_H}
              />
            ) : previewThumbnailUrl ? (
              <Image source={{ uri: previewThumbnailUrl }} style={styles.previewImg} resizeMode="cover" />
            ) : (
              <View style={[styles.previewImg, { backgroundColor: '#111' }]} />
            )}
          </View>
          {dur > 0 ? (
            <Text style={styles.timeReadout}>
              {formatTime(scrubSeconds)}
              <Text style={styles.timeSep}>  /  </Text>
              <Text style={styles.timeTotal}>{formatTime(dur)}</Text>
            </Text>
          ) : null}
        </View>
      ) : null}

      <View
        onLayout={onLayout}
        {...responder.panHandlers}
        style={[styles.touch, { height: touchHeight }]}
      >
        <View style={[styles.track, { height: barHeight, backgroundColor: trackColor }]}>
          <View
            style={[
              styles.fill,
              {
                width: width > 0 ? width * shown : 0,
                height: barHeight,
                backgroundColor: fillColor,
              },
            ]}
          />
        </View>
        {thumbSize > 0 && width > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                width: thumbSize,
                height: thumbSize,
                borderRadius: thumbSize / 2,
                left: Math.min(
                  Math.max(0, width * shown - thumbSize / 2),
                  width - thumbSize,
                ),
                marginTop: -thumbSize / 2,
              },
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'relative' },
  touch: {
    justifyContent: 'center',
    position: 'relative',
    paddingHorizontal: 2,
  },
  track: {
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: { borderRadius: 4 },
  thumb: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    top: '50%',
    // iOS-style soft shadow around the thumb so it reads over bright content.
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  previewWrap: {
    position: 'absolute',
    bottom: 42,                  // sits above the fat bar + thumb
    width: PREVIEW_W,
    alignItems: 'center',
  },
  previewCard: {
    width: PREVIEW_W,
    height: PREVIEW_H,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    backgroundColor: '#000',
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  previewImg: { width: '100%', height: '100%' },
  timeReadout: {
    marginTop: 8,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  timeSep: { fontWeight: '400', opacity: 0.6 },
  timeTotal: { fontWeight: '500', opacity: 0.75 },
});
