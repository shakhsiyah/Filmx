/**
 * Rewarded ads service — platform-agnostic shell.
 *
 * Real AdMob / Unity / IronSource integration will plug in behind this
 * interface. The current implementation is a stub that:
 *   - Simulates a 3s "watch" in dev
 *   - Posts the reward to the server via the grant-ad-reward Edge Function
 *     (which verifies server-side before crediting)
 *
 * The mobile app NEVER grants coins locally based on an ad finish —
 * that would be trivial to spoof.
 */

import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';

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

/**
 * Show a rewarded ad and, if the user watches it to completion, call the
 * server to grant the reward. The server returns the authoritative result.
 */
export const showRewardedAd = async (opts: ShowRewardedOptions): Promise<RewardResult> => {
  if (shouldUseMock()) {
    // Dev fake — succeeds after a short delay so the UI flow is testable.
    await new Promise((r) => setTimeout(r, 1200));
    return { granted: true, coins: opts.unit === 'coin_bonus' ? 10 : undefined };
  }

  // Real flow:
  // 1. Call the ad SDK (AdMob) to load + show a rewarded ad.
  //    const loaded = await loadRewardedAd();
  //    const reward = await loaded.show();
  //    if (!reward) return { granted: false, reason: 'no_fill' };
  //
  // 2. Hand the SDK's server-side verification token to our Edge Function.
  //    The Edge Function talks to AdMob's SSV endpoint to confirm the
  //    callback was legitimate before crediting coin_transactions.
  const client = getSupabase();
  if (!client) return { granted: false, reason: 'not_eligible' };

  const { data, error } = await client.functions.invoke<RewardResult>('grant-ad-reward', {
    body: {
      unit: opts.unit,
      episodeId: opts.episodeId,
      // ssvToken: reward.ssvToken,  // populated once the SDK is wired in
    },
  });
  if (error) return { granted: false, reason: 'verification_failed' };
  return data ?? { granted: false, reason: 'not_eligible' };
};

/**
 * Check if the user is still within their daily rewarded-ad quota.
 * Returns the number of rewards remaining today (0 = at limit).
 */
export const dailyRewardsRemaining = async (userId: string): Promise<number> => {
  if (shouldUseMock()) return 5;
  const client = getSupabase();
  if (!client) return 0;
  const todayStart = new Date(); todayStart.setUTCHours(0, 0, 0, 0);
  const { count } = await client
    .from('coin_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('reason', 'reward_task')
    .gte('created_at', todayStart.toISOString());
  const DAILY_LIMIT = 5;
  return Math.max(0, DAILY_LIMIT - (count ?? 0));
};
