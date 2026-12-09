import { useWindowDimensions } from 'react-native';

/**
 * Tablet detection shared by every screen that has a tablet layout.
 *
 * A device counts as a tablet when its SHORTEST side is at least 600dp — the
 * same threshold Android uses for `sw600dp` resources, and it catches every
 * iPad (smallest is 744pt) while no phone reaches it. Using the shortest side
 * means the answer doesn't flip when the device rotates.
 *
 * Phones never see any tablet code path: every screen does
 *   `return isTablet ? <TabletX /> : <PhoneX />`
 * and PhoneX is the original, untouched implementation.
 */
export const TABLET_MIN_SHORTEST_SIDE = 600;

export function useDeviceLayout() {
  const { width, height } = useWindowDimensions();
  const isTablet = Math.min(width, height) >= TABLET_MIN_SHORTEST_SIDE;
  const isLandscape = width > height;
  return { width, height, isTablet, isLandscape };
}

export function useIsTablet(): boolean {
  return useDeviceLayout().isTablet;
}
