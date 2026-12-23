/**
 * Inter-episode interstitial ads (DramaBox pattern).
 *
 * Shown when the player autoplays from one episode to the next, for users
 * who aren't VIP. Caps at one ad per 15 minutes per device so users don't
 * get hammered during a binge session.
 *
 * Why interstitial and not mid-roll?
 *   Episodes are 60-90 seconds. A mid-roll ad at 25% would interrupt the
 *   user before they're hooked into the story, which measurably tanks
 *   retention. Showing between episodes mirrors YouTube's natural break
 *   placement and matches ReelShort/DramaBox.
 *
 * Why not VideoAd / IMA SDK?
 *   AdMob interstitial is a native full-screen modal — react-native-video
 *   pauses underneath it with no extra code. IMA SDK is a bigger
 *   integration (VAST, native dep, separate ad network pool) and its
 *   mid-roll-focused features aren't useful for short drama.
 */

import { Platform } from 'react-native';
import { env } from '@/lib/env';
import { isTVDevice } from '@/utils/isTV';

// --- Lazy-loaded native SDK --------------------------------------------------
// Same defensive pattern as rewardedAds.ts — the module import crashes in
// Expo Go / web, so we require() inside a try and skip when unavailable.
type NativeAdsModule = typeof import('react-native-google-mobile-ads');
let nativeAds: NativeAdsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  nativeAds = require('react-native-google-mobile-ads');
} catch { /* module not linked — stay a no-op */ }

// Lazy one-time SDK init. Safe to call before every show. Shared with the
// rewarded flow in rewardedAds.ts — the SDK itself dedupes inside the
// native layer.
let initPromise: Promise<unknown> | null = null;
const ensureInitialized = async (): Promise<void> => {
  if (!nativeAds) return;
  if (!initPromise) initPromise = nativeAds.default().initialize();
  await initPromise;
};

/** Pick the ad unit ID for this platform. Falls back to Google's TestIds in dev. */
const interstitialUnitId = (): string => {
  if (!nativeAds) return '';
  // TV wins: Android TV + Apple TV should register their own AdMob app and
  // issue TV-specific unit IDs — mobile units return no-fill on TV form
  // factors. Falls through to TestIds so the emulator still shows ads.
  const tvId = isTVDevice() ? env.admobTvInterstitialUnitId : undefined;
  const envId = tvId
    ?? (Platform.OS === 'ios' ? env.admobIosInterstitialUnitId : env.admobAndroidInterstitialUnitId);
  if (__DEV__ || !envId) return nativeAds.TestIds.INTERSTITIAL;
  return envId;
};

// No frequency cap on the client. Every inter-episode boundary that
// isn't VIP or coin-unlocked gets an ad. Caller is responsible for the
// unlock-tier gating — this service just serves the ad.

// --- Preload ---------------------------------------------------------------
// Preload the next interstitial so showing it is instant when the episode
// ends. Lives for the process; recreated after each show or on load error.
let primed: {
  ad: any; // InterstitialAd — typed via namespace below
  loaded: boolean;
  unitId: string;
} | null = null;

const primeNext = (): void => {
  if (!nativeAds) return;
  const unitId = interstitialUnitId();
  if (!unitId) return;
  // eslint-disable-next-line no-console
  console.log('[interstitialAds] primeNext() loading', { unitId, isTV: isTVDevice() });
  const ad = nativeAds.InterstitialAd.createForAdRequest(unitId, {
    requestNonPersonalizedAdsOnly: false,
  });
  primed = { ad, loaded: false, unitId };
  const AdEventType = nativeAds.AdEventType;
  ad.addAdEventListener(AdEventType.LOADED, () => {
    // eslint-disable-next-line no-console
    console.log('[interstitialAds] LOADED — primed and ready');
    if (primed && primed.ad === ad) primed.loaded = true;
  });
  ad.addAdEventListener(AdEventType.ERROR, (err: any) => {
    // eslint-disable-next-line no-console
    console.warn('[interstitialAds] load ERROR', err?.message ?? err);
    if (primed && primed.ad === ad) primed = null;
  });
  ad.load();
};

/**
 * Shows an interstitial if one is eligible and ready. Returns `true`
 * when we actually played an ad so the caller can wait for close.
 *
 * Skipped silently when:
 *   - User is VIP (isVip=true) — global ad-free.
 *   - The current episode has been coin-unlocked for no-ads.
 *   - Native SDK not linked, or no preload was ready in time.
 *
 * Used for all three ad slots in the player: pre-roll, mid-roll, and
 * inter-episode. The caller tracks "have I already shown a mid-roll
 * for this mount" so it only fires once per episode.
 */
export const maybeShow = async ({
  isVip,
  episodeAdFree,
}: {
  isVip: boolean;
  episodeAdFree: boolean;
}): Promise<boolean> => {
  if (!nativeAds) { primed = null; return false; }
  if (isVip) return false;
  if (episodeAdFree) return false;

  await ensureInitialized();

  // eslint-disable-next-line no-console
  console.log('[interstitialAds] maybeShow()', { hasPrimed: !!primed, loaded: primed?.loaded });

  // No preload yet (first episode of the session) → prime and skip this
  // boundary; next one will show. Not worth awaiting load here because a
  // slow load would visibly delay the next episode.
  if (!primed) { primeNext(); return false; }
  if (!primed.loaded) {
    // eslint-disable-next-line no-console
    console.warn('[interstitialAds] skipped — preload not ready (AVD AdMob quirk?)');
    return false;
  }

  const ad = primed.ad;
  // Consume the primed slot and kick off the next preload BEFORE calling
  // show() — otherwise a concurrent maybeShow() in the same tick (e.g.
  // pre-roll + mid-roll firing back-to-back) would read the same `primed`
  // and call show() on an instance that's already been requested, which
  // throws "Show has already been requested for this InterstitialAd".
  primed = null;
  primeNext();

  const AdEventType = nativeAds.AdEventType;
  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const closed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      if (settled) return;
      settled = true;
      closed();
      resolve(true);
    });
    try {
      ad.show();
    } catch {
      if (!settled) {
        settled = true;
        closed();
        resolve(false);
      }
    }
  });
};

/**
 * Start loading the first interstitial of the session. Call this once
 * the user signs in / enters the player — it kicks off the preload so the
 * first inter-episode boundary has an ad ready.
 */
export const warmUp = (): void => {
  if (!nativeAds || primed) return;
  ensureInitialized().then(primeNext).catch(() => {});
};

// Back-compat alias — some older call sites still reference this name.
export const maybeShowInterEpisode = maybeShow;
