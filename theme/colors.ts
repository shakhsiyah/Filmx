export const colors = {
  // Base surfaces
  bg: '#000000',
  bgElevated: '#0B0B0D',
  surface: '#141418',
  surfaceAlt: '#1C1C21',
  surfaceHover: '#23232A',
  overlay: 'rgba(0,0,0,0.55)',
  overlayStrong: 'rgba(0,0,0,0.78)',

  // Brand — a cinematic crimson, close to streaming-platform conventions but distinct
  brand: '#E50914',
  brandDeep: '#B2070F',
  brandSoft: '#F6353F',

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

  // States
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#3B82F6',

  // Borders & dividers
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.14)',
  divider: 'rgba(255,255,255,0.06)',

  // Gradients
  heroGradient: ['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.95)'] as const,
  posterGradient: ['transparent', 'rgba(0,0,0,0.85)'] as const,
  goldGradient: ['#F5C542', '#D4A017'] as const,
  brandGradient: ['#E50914', '#B2070F'] as const,
  shimmer: ['#1C1C21', '#2A2A32', '#1C1C21'] as const,
} as const;

export type AppColors = typeof colors;
