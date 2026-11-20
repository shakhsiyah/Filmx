/**
 * Rewarded ads service.
 *
 * Flow:
 *   1. Load + show a Google Mobile Ads rewarded video. The user must watch to
 *      the end to earn the reward.
 *   2. AdMob fires EARNED_REWARD on the client (satisfies the UX).
 *   3. AdMob also fires a Server-Side Verification (SSV) callback to our
 *      admob-ssv Edge Function (Step 4 of the rollout). That's the real source
 *      of truth for credit.
 *   4. In parallel, we call grant-ad-reward for *optimistic* credit so the
 *      wallet updates instantly — SSV reconciles on the server side.
 *
 * The mobile app NEVER grants coins locally based solely on the client-side
 * EARNED_REWARD event in production — the whole point of SSV is that the
 * client event is spoofable.
 *
 * Fallback: if the native module isn't available (Expo Go, web preview, or
 * before an EAS dev-client rebuild), we silently fall back to the 1.2s mock so
 * downstream UI keeps working.
 */

import { Platform } from 'react-native';
import { getSupabase } from '@/lib/supabase';
import { shouldUseMock, env } from '@/lib/env';
import { getSession } from '@/services/auth';

export type RewardUnit = 'coin_bonus' | 'episode_unlock' | 'vip_trial';

export type ShowRewardedOptions = {
  unit: RewardUnit;
  /** For episode_unlock: the specific episode we want to unlock. */
  episodeId?: string;
};

export type RewardResult = {
  granted: boolean;
  coins?: number;
  episodeUnlockedId?: string;
  reason?: 'daily_limit' | 'no_fill' | 'not_eligible' | 'verification_failed';
};

// --- Lazy-loaded native SDK --------------------------------------------------
// Use require() inside a try so the whole file doesn't crash in Expo Go or on
// web, where the native module doesn't exist. nativeAds is null when unavailable.
type NativeAdsModule = typeof import('react-native-google-mobile-ads');
let nativeAds: NativeAdsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  nativeAds = require('react-native-google-mobile-ads');
} catch { /* module not installed / wrong runtime — stay on mock path */ }

let initPromise: Promise<unknown> | null = null;

/** Lazy one-time SDK init. Safe to call before every show. */
const ensureInitialized = async (): Promise<void> => {
  if (!nativeAds) return;
  if (!initPromise) initPromise = nativeAds.default().initialize();
  await initPromise;
};

/** Pick the ad unit ID for this platform. Falls back to Google's TestIds in dev. */
const rewardedUnitId = (): string => {
  if (!nativeAds) return '';
  const envId = Platform.OS === 'ios'
    ? env.admobIosRewardedUnitId
    : env.admobAndroidRewardedUnitId;
  if (__DEV__ || !envId) return nativeAds.TestIds.REWARDED;
  return envId;
};

// --- Public API -------------------------------------------------------------

/**
 * Load, show, and credit a rewarded ad. Returns the server's authoritative
 * result (not just the AdMob client event).
 */
export const showRewardedAd = async (opts: ShowRewardedOptions): Promise<RewardResult> => {
  if (shouldUseMock()) {
    await new Promise((r) => setTimeout(r, 1200));
    return { granted: true, coins: opts.unit === 'coin_bonus' ? 10 : undefined };
  }

  const session = await getSession();
  if (!session) return { granted: false, reason: 'not_eligible' };

  // Path A — native SDK available. Load + show, wait for EARNED_REWARD.
  if (nativeAds) {
    try {
      await ensureInitialized();
      await showNativeRewardedAd(session.userId, opts);
    } catch {
      return { granted: false, reason: 'no_fill' };
    }
  } else {
    // Path B — mock delay for Expo Go / web so the UX still demos.
    await new Promise((r) => setTimeout(r, 1200));
  }

  // Server credits via grant-ad-reward. SSV (admob-ssv) is the long-term
  // source of truth; this call provides fast optimistic credit.
  const client = getSupabase();
  if (!client) return { granted: false, reason: 'not_eligible' };
  const { data, error } = await client.functions.invoke<RewardResult>('grant-ad-reward', {
    body: { unit: opts.unit, episodeId: opts.episodeId },
  });
  if (error) return { granted: false, reason: 'verification_failed' };
  return data ?? { granted: false, reason: 'not_eligible' };
};

/**
 * How many rewarded ads the user can still be credited for today.
 * Reads the ad_rewards ledger via RPC so the count matches the Edge Function's
 * rate-limit check exactly.
 */
export const dailyRewardsRemaining = async (
  userId: string,
  dailyLimit = 5,
  windowHours = 24,
): Promise<number> => {
  if (shouldUseMock()) return dailyLimit;
  const client = getSupabase();
  if (!client) return 0;
  const { data, error } = await client.rpc('ad_rewards_today_count', {
    p_user_id: userId,
    p_hours: windowHours,
  });
  if (error) return 0;
  return Math.max(0, dailyLimit - ((data as number | null) ?? 0));
};

// --- Internal ---------------------------------------------------------------

/**
 * Load + show a rewarded ad and resolve when the user earns the reward (or
 * reject if the ad fails to load / closes early). Passes userId + customData
 * to AdMob so the SSV callback can tie the reward back to the user + unit.
 */
const showNativeRewardedAd = (userId: string, opts: ShowRewardedOptions): Promise<void> => {
  if (!nativeAds) return Promise.reject(new Error('native_ads_unavailable'));
  const { RewardedAd, RewardedAdEventType, AdEventType } = nativeAds;

  return new Promise((resolve, reject) => {
    // customData encodes which reward the SSV callback should grant.
    const customData = opts.episodeId
      ? `${opts.unit}|${opts.episodeId}`
      : opts.unit;

    const ad = RewardedAd.createForAdRequest(rewardedUnitId(), {
      requestNonPersonalizedAdsOnly: false,
      serverSideVerificationOptions: { userId, customData },
    });

    let earned = false;
    const subs: Array<() => void> = [];
    const cleanup = () => { for (const u of subs) u(); };

    subs.push(ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
      ad.show().catch((err) => { cleanup(); reject(err); });
    }));
    subs.push(ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
      earned = true;
    }));
    subs.push(ad.addAdEventListener(AdEventType.CLOSED, () => {
      cleanup();
      if (earned) resolve();
      else reject(new Error('closed_without_reward'));
    }));
    subs.push(ad.addAdEventListener(AdEventType.ERROR, (err: unknown) => {
      cleanup();
      reject(err);
    }));

    ad.load();
  });
};
