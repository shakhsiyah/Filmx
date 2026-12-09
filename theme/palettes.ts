/**
 * Two palettes with identical token names so every consumer works in either
 * theme without conditional logic. The runtime theme provider selects which
 * one to expose via useTheme().
 *
 * Design rationale for the light palette:
 * - bg stays near-white (#F7F7F8) rather than pure #FFF — pure white renders
 *   as glaring under OLED and makes posters look washed. A faint grey keeps
 *   content as the focal point.
 * - surface/surfaceAlt are slightly darker greys so cards still "lift" off
 *   the background without borders alone.
 * - brand stays the same crimson in both themes so streaming identity
 *   survives — but brandDeep goes slightly lighter in light mode so hover /
 *   pressed states don't disappear into near-black.
 * - text flips to near-black; textInverse flips to white for use inside
 *   coloured chips (coin pill, brand buttons).
 * - Overlays and poster/hero gradients stay dark in both modes because
 *   they sit over imagery, not the app surface.
 */

// Widened interface so both palettes assign to the same type — otherwise
// TS infers literal-string types from each and the two palettes become
// mutually incompatible in the theme context.
export interface AppColors {
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceAlt: string;
  surfaceHover: string;
  overlay: string;
  overlayStrong: string;
  brand: string;
  brandDeep: string;
  brandSoft: string;
  gold: string;
  goldSoft: string;
  vip: string;
  coin: string;
  text: string;
  textMuted: string;
  textDim: string;
  textInverse: string;
  // Semantic tokens for text/icons that sit ON TOP OF IMAGERY or a dark
  // scrim (hero banners, player chrome, poster-overlay cards). These stay
  // light in BOTH themes because the surface under them is always dark —
  // using `text` here would flip them to near-black in light mode and
  // make them unreadable on poster art.
  onMedia: string;
  onMediaMuted: string;
  onMediaDim: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  border: string;
  borderStrong: string;
  divider: string;
  heroGradient: readonly [string, string, string];
  posterGradient: readonly [string, string];
  goldGradient: readonly [string, string];
  brandGradient: readonly [string, string];
  shimmer: readonly [string, string, string];
}

export const darkColors: AppColors = {
  // Base surfaces
  bg: '#000000',
  bgElevated: '#0B0B0D',
  surface: '#141418',
  surfaceAlt: '#1C1C21',
  surfaceHover: '#23232A',
  overlay: 'rgba(0,0,0,0.55)',
  overlayStrong: 'rgba(0,0,0,0.78)',

  // Brand
  brand: '#F5B63A',
  brandDeep: '#D4941A',
  brandSoft: '#FFD27A',

  // Accents
  gold: '#F5C542',
  goldSoft: '#FFD86B',
  vip: '#F5C542',
  coin: '#FFB800',

  // Text
  text: '#FFFFFF',
  textMuted: '#B3B3B8',
  textDim: '#6E6E75',
  textInverse: '#0A0A0C',
  onMedia: '#FFFFFF',
  onMediaMuted: '#D1D1D6',
  onMediaDim: '#A0A0A6',

  // States
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#3B82F6',

  // Borders & dividers
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.14)',
  divider: 'rgba(255,255,255,0.06)',

  // Gradients — stay dark in both themes because they overlay imagery.
  heroGradient: ['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.95)'] as const,
  posterGradient: ['transparent', 'rgba(0,0,0,0.85)'] as const,
  goldGradient: ['#F5C542', '#D4A017'] as const,
  brandGradient: ['#F5B63A', '#D4941A'] as const,
  shimmer: ['#1C1C21', '#2A2A32', '#1C1C21'] as const,
};

export const lightColors: AppColors = {
  // Base surfaces — neutral greys, not pure white.
  bg: '#F7F7F8',
  bgElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F0F0F2',
  surfaceHover: '#E8E8EB',
  overlay: 'rgba(0,0,0,0.45)',
  overlayStrong: 'rgba(0,0,0,0.65)',

  // Brand
  brand: '#F5B63A',
  brandDeep: '#C9891A',
  brandSoft: '#F0B960',

  // Accents
  gold: '#C29406',
  goldSoft: '#E5B01A',
  vip: '#C29406',
  coin: '#C99100',

  // Text
  text: '#0A0A0C',
  textMuted: '#4F4F58',
  textDim: '#8A8A93',
  textInverse: '#FFFFFF',
  // Same values as dark palette — text on imagery is always light.
  onMedia: '#FFFFFF',
  onMediaMuted: '#D1D1D6',
  onMediaDim: '#A0A0A6',

  // States
  success: '#16A34A',
  warning: '#D97706',
  danger: '#DC2626',
  info: '#2563EB',

  // Borders & dividers
  border: 'rgba(0,0,0,0.10)',
  borderStrong: 'rgba(0,0,0,0.18)',
  divider: 'rgba(0,0,0,0.06)',

  // Gradients — stay dark (they overlay poster/hero images).
  heroGradient: ['transparent', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0.85)'] as const,
  posterGradient: ['transparent', 'rgba(0,0,0,0.75)'] as const,
  goldGradient: ['#F5C542', '#D4A017'] as const,
  brandGradient: ['#F5B63A', '#C9891A'] as const,
  shimmer: ['#E4E4E7', '#F0F0F2', '#E4E4E7'] as const,
};

export type ThemeMode = 'dark' | 'light' | 'system';
export type ResolvedThemeMode = 'dark' | 'light';
