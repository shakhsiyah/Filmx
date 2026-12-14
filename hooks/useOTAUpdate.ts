import { useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';

type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export type OTAUpdateState = {
  status: UpdateStatus;
  /** Call this to apply a downloaded update (reloads the JS bundle). */
  applyUpdate: () => Promise<void>;
};

/**
 * Checks for an EAS OTA update on mount and whenever the app returns to the
 * foreground. If an update is found it downloads silently in the background.
 * Once ready, `status` becomes "ready" and you can call `applyUpdate()`.
 *
 * In development (Expo Go / dev client) Updates.isEnabled is false so the
 * hook is a no-op — no errors, no noise.
 */
export function useOTAUpdate(): OTAUpdateState {
  const [status, setStatus] = useState<UpdateStatus>('idle');
  const isBusy = useRef(false);

  const checkAndFetch = async () => {
    if (!Updates.isEnabled || isBusy.current) return;
    isBusy.current = true;
    try {
      setStatus('checking');
      const result = await Updates.checkForUpdateAsync();
      if (!result.isAvailable) {
        setStatus('idle');
        return;
      }
      setStatus('downloading');
      await Updates.fetchUpdateAsync();
      setStatus('ready');
    } catch {
      setStatus('error');
    } finally {
      isBusy.current = false;
    }
  };

  // Check on mount
  useEffect(() => {
    checkAndFetch();
  }, []);

  // Re-check whenever app comes back to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') checkAndFetch();
    });
    return () => sub.remove();
  }, []);

  const applyUpdate = async () => {
    try {
      await Updates.reloadAsync();
    } catch {
      // If reload fails, the user will get the update on next cold start
    }
  };

  return { status, applyUpdate };
}
