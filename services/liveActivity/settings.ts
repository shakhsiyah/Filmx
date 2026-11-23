/**
 * User-facing toggle for FilmX Live Activities. Separate from the system
 * permission — a user can grant OS-level permission but turn the feature
 * off inside FilmX, and vice-versa.
 *
 * Persisted via AsyncStorage so the choice survives relaunches. Defaults
 * to ON so the feature reaches everyone who has the OS permission enabled;
 * the Settings screen exposes a toggle that writes the opposite value.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'filmx.liveActivity.enabled';

// Mirror cache so synchronous getters work after an initial async hydrate.
let cached: boolean = true;
let hydrated = false;

export const hydrateLiveActivitySetting = async (): Promise<void> => {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw !== null) cached = raw === '1';
  } catch {
    // Leave default
  } finally {
    hydrated = true;
  }
};

export const getLiveActivitySetting = (): boolean => cached;

export const setLiveActivitySetting = async (enabled: boolean): Promise<void> => {
  cached = enabled;
  try {
    await AsyncStorage.setItem(KEY, enabled ? '1' : '0');
  } catch {
    // No-op: cache still reflects the new value for this session.
  }
};

export const isHydrated = (): boolean => hydrated;
