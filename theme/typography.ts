import { TextStyle, Platform } from 'react-native';

const fontFamily = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'System',
});

const fontFamilyBold = Platform.select({
  ios: 'System',
  android: 'sans-serif-medium',
  default: 'System',
});

export const typography = {
  display: {
    fontFamily: fontFamilyBold,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 46,
  } satisfies TextStyle,
  h1: {
    fontFamily: fontFamilyBold,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
    lineHeight: 36,
  } satisfies TextStyle,
  h2: {
    fontFamily: fontFamilyBold,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    lineHeight: 30,
  } satisfies TextStyle,
  h3: {
    fontFamily: fontFamilyBold,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 26,
  } satisfies TextStyle,
  title: {
    fontFamily: fontFamilyBold,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  } satisfies TextStyle,
  body: {
    fontFamily,
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 21,
  } satisfies TextStyle,
  bodyBold: {
    fontFamily: fontFamilyBold,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  } satisfies TextStyle,
  caption: {
    fontFamily,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  } satisfies TextStyle,
  small: {
    fontFamily,
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 14,
    letterSpacing: 0.3,
  } satisfies TextStyle,
  overline: {
    fontFamily: fontFamilyBold,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  } satisfies TextStyle,
} as const;

export type TypographyVariant = keyof typeof typography;
