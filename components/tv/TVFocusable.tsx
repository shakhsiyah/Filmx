// TV-aware Pressable wrapper.
//
// On TV (Platform.isTV === true) a Pressable gets a focus state that the
// D-pad drives. React Native Pressable surfaces this via the `focused` prop
// on its render callback. We wrap it so TV screens don't have to re-implement
// the focus ring / scale / haptic on every button.
//
// On mobile (iOS / Android phones / iPad / web) this component is a no-op
// passthrough — same behaviour as a plain Pressable, so you can use it in
// shared components without branching.

import React, { useRef } from 'react';
import {
  Pressable,
  PressableProps,
  View,
  ViewStyle,
  StyleSheet,
  Platform,
  findNodeHandle,
} from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { radius } from '@/theme/spacing';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  /** Content rendered inside the focusable surface. */
  children: React.ReactNode;
  /** Resting (unfocused) style. */
  style?: ViewStyle | ViewStyle[];
  /** Overrides applied on top of `style` when focused. */
  focusedStyle?: ViewStyle | ViewStyle[];
  /**
   * Request initial focus when this element mounts. Set on the first/most
   * prominent control of each TV screen so the D-pad has somewhere to land.
   */
  hasTVPreferredFocus?: boolean;
  /**
   * Scale factor applied to the surface when focused. tvOS defaults to 1.1
   * on focused buttons; we use the same across both TV platforms for parity.
   */
  focusScale?: number;
};

export function TVFocusable({
  children,
  style,
  focusedStyle,
  hasTVPreferredFocus,
  focusScale = 1.08,
  ...rest
}: Props) {
  const { colors } = useTheme();
  const ref = useRef<View>(null);

  // On non-TV platforms, skip all the focus plumbing — just render a plain
  // Pressable so shared components that use TVFocusable still behave
  // identically on mobile.
  if (!Platform.isTV) {
    return (
      <Pressable ref={ref as any} style={style as any} {...rest}>
        {children}
      </Pressable>
    );
  }

  const focusRing: ViewStyle = {
    borderWidth: 2,
    borderColor: colors.gold,
    borderRadius: radius.md,
    shadowColor: colors.gold,
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  };

  return (
    <Pressable
      ref={ref as any}
      // @ts-expect-error — hasTVPreferredFocus is only typed on react-native-tvos
      hasTVPreferredFocus={hasTVPreferredFocus}
      // @ts-expect-error — tvParallaxProperties is tvOS-specific
      tvParallaxProperties={{ enabled: false }}
      style={({ focused }) =>
        StyleSheet.flatten([
          style,
          focused && { transform: [{ scale: focusScale }] },
          focused && focusRing,
          focused && focusedStyle,
        ])
      }
      {...rest}
    >
      {children}
    </Pressable>
  );
}

/**
 * Programmatically move focus to a node handle. Needed for focus restoration
 * (e.g. coming back from the player, focus the resume button).
 */
export function requestFocus(ref: React.RefObject<View>) {
  if (!Platform.isTV || !ref.current) return;
  const handle = findNodeHandle(ref.current);
  if (handle == null) return;
  // On react-native-tvos: TVFocusGuide.requestTVFocus(handle). We export this
  // thin wrapper so callers don't need the platform check.
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN: any = require('react-native');
    RN.TVFocusGuideView?.requestTVFocus?.(handle);
  } catch {
    // no-op outside tvOS fork
  }
}
