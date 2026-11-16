import { Dimensions } from 'react-native';
import { colors } from './colors';
import { typography } from './typography';
import { spacing, radius, shadow } from './spacing';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export const theme = {
  colors,
  typography,
  spacing,
  radius,
  shadow,
  screen: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
  },
  layout: {
    heroHeight: SCREEN_HEIGHT * 0.62,
    tabBarHeight: 72,
    headerHeight: 56,
    posterAspect: 2 / 3, // width:height
    posterWideAspect: 16 / 9,
    posterVerticalAspect: 9 / 16,
    cardWidth: {
      sm: 112,
      md: 136,
      lg: 160,
      xl: 196,
    },
  },
  easing: {
    standard: [0.4, 0, 0.2, 1] as const,
    accelerate: [0.4, 0, 1, 1] as const,
    decelerate: [0, 0, 0.2, 1] as const,
  },
  timing: {
    fast: 150,
    base: 240,
    slow: 400,
  },
} as const;

export type Theme = typeof theme;

export { colors, typography, spacing, radius, shadow };
