import { router } from 'expo-router';
import * as auth from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';
import { shouldUseMock } from '@/lib/env';

/**
 * Where the app goes after the animated splash, and after signing in.
 *
 *   signed out                → Login
 *   signed in                 → Home, with a profile picked automatically:
 *                               the last-used one, else the first profile
 *   profiles couldn't load    → Home if a profile is remembered on this
 *                               device, else the profile picker (which
 *                               retries the load)
 *
 * There is no onboarding and no profile picker in the normal path any more.
 * People switch profiles from Profile → Switch profile.
 */
export type LaunchDestination = '/(auth)/login' | '/(tabs)/home' | '/profile-picker';

const PROFILE_WAIT_MS = 6000;
const SESSION_WAIT_MS = 5000;

/**
 * The root layout loads the account's profiles as soon as a session exists
 * (hydrateProfiles). Wait for that instead of loading them a second time,
 * which could create the first profile twice for a new account.
 */
function waitForProfiles(timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (useAppStore.getState().profiles.length > 0) {
      resolve(true);
      return;
    }
    let unsubscribe: () => void = () => {};
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(false);
    }, timeoutMs);
    unsubscribe = useAppStore.subscribe((s) => {
      if (s.profiles.length > 0) {
        clearTimeout(timer);
        unsubscribe();
        resolve(true);
      }
    });
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(fallback); },
    );
  });
}

/** For a signed-in user: make sure a profile is active and pick the screen. */
export async function pickSignedInDestination(): Promise<LaunchDestination> {
  if (shouldUseMock()) return '/(tabs)/home';

  const loaded = await waitForProfiles(PROFILE_WAIT_MS);
  const { profiles, activeProfileId, setActiveProfile } = useAppStore.getState();

  if (activeProfileId && (!loaded || profiles.some((p) => p.id === activeProfileId))) {
    return '/(tabs)/home';
  }
  if (loaded && profiles.length > 0) {
    setActiveProfile(profiles[0].id);
    return '/(tabs)/home';
  }
  return '/profile-picker';
}

/** Used by the splash screen. */
export async function resolveLaunchDestination(): Promise<LaunchDestination> {
  const session = await withTimeout(auth.getSession(), SESSION_WAIT_MS, null);
  if (!session) return '/(auth)/login';
  return pickSignedInDestination();
}

/** Used by Login and Register once sign-in succeeds. */
export async function enterAppAfterSignIn(): Promise<void> {
  router.replace(await pickSignedInDestination());
}
