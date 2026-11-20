import { useEffect, useState } from 'react';
import { payload } from '@/lib/payload';
import { shouldUseMockContent } from '@/lib/env';

/**
 * Admin-tunable monetization settings, mirrored from the Payload
 * `monetization-settings` global. Read by the rewarded-ads UI (lock overlay,
 * Rewards tab card) so admins can change caps / coin values without an app
 * release.
 */
export type MonetizationSettings = {
  rewardedAdEnabled: boolean;
  dailyLimitPerUser: number;
  coinsPerAd: number;
  allowEpisodeUnlockViaAd: boolean;
  /** Cheapest coin-locked episode in the catalogue. A wallet balance below this
   *  is treated as "effectively zero" throughout the UI. */
  minEpisodeCost: number;
  /** Fallback cost used when an episode's own coinPrice isn't set. Also doubles
   *  as the UI's "typical episode cost" for the reach-for-X copy on Rewards. */
  defaultEpisodeCoinCost: number;
  freeEpisodeCount: number;
  /** How many consecutive episodes a single rewarded ad unlocks. 1 = max
   *  revenue, N > 1 trades revenue for retention. */
  episodesUnlockedPerAd: number;
  /** Rolling-window length (hours) over which `dailyLimitPerUser` applies.
   *  Default 24. Each ad watched counts against the cap for this many hours
   *  after it was watched, then "comes back". */
  adCapResetHours: number;
};

const DEFAULTS: MonetizationSettings = {
  rewardedAdEnabled: true,
  dailyLimitPerUser: 5,
  coinsPerAd: 20,
  allowEpisodeUnlockViaAd: true,
  minEpisodeCost: 20,
  defaultEpisodeCoinCost: 20,
  freeEpisodeCount: 10,
  episodesUnlockedPerAd: 1,
  adCapResetHours: 24,
};

// Settings change rarely — cache for a session but allow manual invalidation.
let cached: MonetizationSettings | null = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

export const getMonetizationSettings = async (): Promise<MonetizationSettings> => {
  if (shouldUseMockContent()) return DEFAULTS;
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    const data = await payload.findGlobal<Partial<MonetizationSettings>>('monetization-settings');
    cached = {
      rewardedAdEnabled: data.rewardedAdEnabled ?? DEFAULTS.rewardedAdEnabled,
      dailyLimitPerUser: data.dailyLimitPerUser ?? DEFAULTS.dailyLimitPerUser,
      coinsPerAd: data.coinsPerAd ?? DEFAULTS.coinsPerAd,
      allowEpisodeUnlockViaAd: data.allowEpisodeUnlockViaAd ?? DEFAULTS.allowEpisodeUnlockViaAd,
      minEpisodeCost: data.minEpisodeCost ?? DEFAULTS.minEpisodeCost,
      defaultEpisodeCoinCost: data.defaultEpisodeCoinCost ?? DEFAULTS.defaultEpisodeCoinCost,
      freeEpisodeCount: data.freeEpisodeCount ?? DEFAULTS.freeEpisodeCount,
      episodesUnlockedPerAd: data.episodesUnlockedPerAd ?? DEFAULTS.episodesUnlockedPerAd,
      adCapResetHours: data.adCapResetHours ?? DEFAULTS.adCapResetHours,
    };
    cachedAt = Date.now();
    return cached;
  } catch {
    return DEFAULTS;
  }
};

export const invalidateMonetizationSettings = (): void => {
  cached = null;
  cachedAt = 0;
};

/**
 * React hook for components that need monetization settings in render (e.g.
 * CoinPill consumers that dim the badge when balance < minEpisodeCost).
 * Returns `null` on the first render, then the resolved settings once loaded.
 */
export const useMonetizationSettings = (): MonetizationSettings | null => {
  const [settings, setSettings] = useState<MonetizationSettings | null>(cached);
  useEffect(() => {
    let cancelled = false;
    getMonetizationSettings().then((s) => { if (!cancelled) setSettings(s); });
    return () => { cancelled = true; };
  }, []);
  return settings;
};
