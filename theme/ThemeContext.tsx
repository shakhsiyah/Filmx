import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { darkColors, lightColors, type AppColors, type ResolvedThemeMode, type ThemeMode } from './palettes';
import { useAppStore } from '@/store/useAppStore';

/**
 * Theme context: exposes the live palette and the current mode. The store
 * holds the user's preference (`'dark' | 'light' | 'system'`); 'system' is
 * resolved here against RN's useColorScheme() so the provider re-renders on
 * OS theme changes too.
 *
 * Any component can read with:
 *   const { colors } = useTheme();
 *   const styles = useMemo(() => StyleSheet.create({...}), [colors]);
 */

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedMode: ResolvedThemeMode;
  colors: AppColors;
  setMode: (m: ThemeMode) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const mode = useAppStore((s) => s.themeMode);
  const setMode = useAppStore((s) => s.setThemeMode);

  const resolvedMode: ResolvedThemeMode =
    mode === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : mode;

  const value = useMemo<ThemeContextValue>(() => ({
    mode,
    resolvedMode,
    colors: resolvedMode === 'light' ? lightColors : darkColors,
    setMode,
  }), [mode, resolvedMode, setMode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Wraps a subtree in a forced dark theme regardless of the user's chosen
 * mode. Use for immersive media screens (player, fullscreen trailers) where
 * text and icons sit over a dark video background — a light-theme caller
 * would flip `colors.text` to black and make the chrome unreadable.
 */
export function ForceDarkTheme({ children }: { children: React.ReactNode }) {
  const setMode = useAppStore((s) => s.setThemeMode);
  const value = useMemo<ThemeContextValue>(() => ({
    mode: 'dark',
    resolvedMode: 'dark',
    colors: darkColors,
    setMode,
  }), [setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    // Render in a non-provider context (e.g. a storybook) → fall back to
    // dark instead of crashing. setMode becomes a no-op.
    return {
      mode: 'dark',
      resolvedMode: 'dark',
      colors: darkColors,
      setMode: async () => {},
    };
  }
  return ctx;
}
