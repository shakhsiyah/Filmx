import { useEffect, useState } from 'react';
import { payload } from '@/lib/payload';
import { shouldUseMockContent } from '@/lib/env';

/**
 * Admin-tunable account policy. Pulled from the Payload `account-settings`
 * global, which is the UI on top of the Supabase `app_settings` table that
 * the account_profiles_enforce_cap trigger actually reads. If this fetch
 * fails, we fall back to the historical Netflix default of 5 — the server
 * still enforces the real value, so the UI just over-promises briefly.
 */
export type ForYouStrategy = 'trending' | 'genres' | 'off';

export type AccountSettings = {
  maxProfilesPerAccount: number;
  /** Which picker the home "Your Next Favourite" interstitial uses. */
  forYouStrategy: ForYouStrategy;
};

const DEFAULTS: AccountSettings = {
  maxProfilesPerAccount: 5,
  forYouStrategy: 'trending',
};

let cached: AccountSettings | null = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

export const getAccountSettings = async (): Promise<AccountSettings> => {
  if (shouldUseMockContent()) return DEFAULTS;
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    const data = await payload.findGlobal<any>('account-settings');
    const raw = Number(data?.maxProfilesPerAccount);
    const strategy = data?.forYouStrategy as ForYouStrategy | undefined;
    cached = {
      maxProfilesPerAccount: Number.isFinite(raw) && raw >= 1 ? Math.trunc(raw) : DEFAULTS.maxProfilesPerAccount,
      forYouStrategy:
        strategy === 'trending' || strategy === 'genres' || strategy === 'off'
          ? strategy
          : DEFAULTS.forYouStrategy,
    };
    cachedAt = Date.now();
    return cached;
  } catch {
    return DEFAULTS;
  }
};

export const invalidateAccountSettings = (): void => {
  cached = null;
  cachedAt = 0;
};

/** React hook — profile picker reads this to size its "Add" affordance. */
export const useAccountSettings = (): AccountSettings => {
  const [s, setS] = useState<AccountSettings>(cached ?? DEFAULTS);
  useEffect(() => {
    let cancelled = false;
    getAccountSettings().then((v) => { if (!cancelled) setS(v); });
    return () => { cancelled = true; };
  }, []);
  return s;
};
