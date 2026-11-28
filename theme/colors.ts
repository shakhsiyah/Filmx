/**
 * Backwards-compat export of the dark palette. Existing modules that
 * `import { colors } from '@/theme/colors'` keep working against dark only.
 *
 * NEW code should prefer the useTheme() hook from theme/ThemeContext so it
 * reacts to light/dark/system switches. Over time all static consumers get
 * migrated to the hook and this file can be removed.
 */
export { darkColors as colors, type AppColors } from './palettes';
