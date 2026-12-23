// Centralised design tokens for the TV UI. Everything that scales with the
// panel (padding, card width, font sizes, sidebar width) derives from here,
// so a single tweak restyles every TV screen consistently.
//
// Baseline is 1280 dp (the width most Android TV emulators report after
// density scaling). Multiply raw values by `scale` to get device-native dp.

import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

const BASELINE_W = 1280;
const MIN_SCALE = 0.85;
const MAX_SCALE = 1.5;

export type TVScale = {
  /** Raw screen width in dp as reported by react-native. */
  screenW: number;
  /** Raw screen height in dp. */
  screenH: number;
  /** Scale factor relative to 1280 dp baseline (clamped 0.85 – 1.5). */
  scale: number;
  /** Scales a design value (in 1280 dp dp) to the current device. */
  s: (n: number) => number;
  /** Rounded font size for a given 1280 dp design pt. Floors at 11 so TV
   *  text never becomes illegible, caps at 1.4× so 4K doesn't go cartoon. */
  f: (pt: number) => number;
  /** Sidebar collapsed / expanded widths, scaled. */
  sidebar: { collapsed: number; expanded: number };
  /** Page padding (horizontal edges + between hero and sidebar). */
  pagePadding: number;
  /** Vertical gap between stacked shelves. */
  shelfGap: number;
  /** Gap between cards inside a shelf. */
  cardGap: number;
  /** Number of portrait cards that should fit in one shelf row. */
  cardsPerRow: number;
  /** Target width of a single portrait poster card (height = width / 2 * 3). */
  cardWidth: number;
  /** Hero block height (the top panel that shows the featured drama). */
  heroHeight: number;
};

export function useTVScale(): TVScale {
  const { width: screenW, height: screenH } = useWindowDimensions();

  return useMemo(() => {
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, screenW / BASELINE_W));
    const s = (n: number) => Math.round(n * scale);
    const f = (pt: number) => Math.max(11, Math.round(pt * Math.min(scale, 1.4)));

    // Derive the shelf layout from screen width so density is honest.
    // Portrait posters pack tighter than landscape cards.
    const cardsPerRow = screenW >= 1600 ? 7 : screenW >= 1200 ? 6 : screenW >= 900 ? 5 : 4;

    const sidebar = { collapsed: s(56), expanded: s(180) };
    const pagePadding = s(28);
    const shelfGap = s(18);
    const cardGap = s(12);

    const contentW = screenW - sidebar.collapsed - pagePadding * 2;
    const rawCard = (contentW - cardGap * (cardsPerRow - 1)) / cardsPerRow;
    const cardWidth = Math.max(110, Math.min(200, Math.floor(rawCard)));

    // Hero takes 50 % of screen height — tight enough that the first shelf
    // peeks even on a 1080p panel, loose enough for a tall 9:16 poster.
    const heroHeight = Math.round(screenH * 0.5);

    return {
      screenW, screenH, scale, s, f,
      sidebar, pagePadding, shelfGap, cardGap,
      cardsPerRow, cardWidth, heroHeight,
    };
  }, [screenW, screenH]);
}
