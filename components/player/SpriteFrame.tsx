import React from 'react';
import { View, Image, StyleSheet } from 'react-native';

type SpriteSource = {
  url: string;
  columns: number;
  rows: number;
  intervalSec: number;
};

type Props = {
  sprite: SpriteSource;
  /** Playback time in seconds that the preview should represent. */
  currentSec: number;
  /** On-screen size of the preview cell. */
  width: number;
  height: number;
};

/**
 * Renders one frame from a scrub-preview sprite sheet, selected by `currentSec`.
 *
 * Mechanic: load the whole sprite into an Image at `(width × columns, height × rows)`
 * logical size, then translate it inside an `overflow: hidden` container so
 * only the correct cell is visible. React Native caches the Image once per
 * URL, so subsequent scrubs on the same sprite are offset-only — no network.
 *
 * Expected sprite layout (produced by scripts/generate-sprite.sh):
 *   - Grid of frames, left-to-right, top-to-bottom
 *   - One frame every `intervalSec` of source video
 *   - Each cell exactly matches the frameWidth/frameHeight recorded in the
 *     metadata JSON (we re-scale here, so any aspect-preserving size works)
 */
export function SpriteFrame({ sprite, currentSec, width, height }: Props) {
  const totalCells = Math.max(1, sprite.columns * sprite.rows);
  const rawIndex = Math.floor(Math.max(0, currentSec) / Math.max(0.1, sprite.intervalSec));
  const frameIndex = Math.min(totalCells - 1, rawIndex);

  const col = frameIndex % sprite.columns;
  const row = Math.floor(frameIndex / sprite.columns);

  const sheetWidth = width * sprite.columns;
  const sheetHeight = height * sprite.rows;

  return (
    <View style={[styles.wrap, { width, height }]}>
      <Image
        source={{ uri: sprite.url }}
        style={{
          width: sheetWidth,
          height: sheetHeight,
          // Shift the sheet so the target cell lines up with (0, 0).
          // Separate translateX/translateY entries work on both platforms.
          transform: [
            { translateX: -col * width },
            { translateY: -row * height },
          ],
        }}
        // No resizeMode — we're intentionally rendering at exact sheet size.
        fadeDuration={0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: '#000',
  },
});
