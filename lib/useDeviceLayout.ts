import { useWindowDimensions } from 'react-native';
import { isTVDevice } from '@/utils/isTV';

/**
 * Tablet detection shared by every screen that has a tablet layout.
 *
 * A device counts as a tablet when its SHORTEST side is at least 600dp — the
 * same threshold Android uses for `sw600dp` resources, and it catches every
 * iPad (smallest is 744pt) while no phone reaches it. Using the shortest side
 * means the answer doesn't flip when the device rotates.
 *
 * **TVs also count as tablets.** Every screen branches `isTablet ? <TabletX />
 * : <PhoneX />`, and the tablet landscape layout IS the right 10-foot
 * experience on a TV. Android TV emulators sometimes report 1080p at
 * density 2x (→ 960×540 dp), which would fail the 600-side threshold and
 * render the mobile phone UI by mistake — this short-circuit prevents that.
 *
 * Phones never see any tablet code path: PhoneX is the original, untouched
 * implementation.
 */
export const TABLET_MIN_SHORTEST_SIDE = 600;

export function useDeviceLayout() {
  const { width, height } = useWindowDimensions();
  const isTV = isTVDevice();
  const isTablet = isTV || Math.min(width, height) >= TABLET_MIN_SHORTEST_SIDE;
  const isLandscape = isTV ? true : width > height;
  return { width, height, isTablet, isLandscape };
}

export function useIsTablet(): boolean {
  return useDeviceLayout().isTablet;
}
