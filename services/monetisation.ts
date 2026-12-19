import { supabase } from '@/lib/supabase';
import { payload } from '@/lib/payload';
import { shouldUseMock } from '@/lib/env';
import { COIN_PACKAGES, COIN_TRANSACTIONS, PURCHASED_EPISODES } from '@/data/mock/user';
import { CoinPackage, CoinTransaction } from '@/data/types';
import { PayloadCoinPackage } from './_payloadTypes';

// --- Wallet ---------------------------------------------------------------

export type WalletRow = {
  user_id: string;
  balance: number;
  lifetime_earned: number;
  lifetime_spent: number;
};

/**
 * Credits a demo coin purchase to the signed-in user. Pre-launch stopgap
 * while real App Store / Play Store IAP is still wired up — writes a real
 * coin_transactions row via a SECURITY DEFINER RPC so the purchase survives
 * an app reload. Returns the new wallet balance.
 */
export const creditDemoPurchase = async (args: {
  packageSku: string;
  coins: number;
  bonus?: number;
}): Promise<number> => {
  if (shouldUseMock()) return 0;
  const { data, error } = await supabase().rpc('credit_demo_coin_purchase', {
    p_package_sku: args.packageSku,
    p_coins: args.coins,
    p_bonus: args.bonus ?? 0,
  });
  if (error) throw error;
  return Number(data ?? 0);
};

export const getWallet = async (userId: string): Promise<WalletRow | null> => {
  if (shouldUseMock()) {
    return { user_id: userId, balance: 0, lifetime_earned: 0, lifetime_spent: 0 };
  }
  const { data, error } = await supabase()
    .from('coin_wallets')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as WalletRow | null;
};

export const listCoinTransactions = async (userId: string, limit = 50): Promise<CoinTransaction[]> => {
  if (shouldUseMock()) return [...COIN_TRANSACTIONS];
  const { data, error } = await supabase()
    .from('coin_transactions')
    .select('id, delta, reason, reference_id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map(
    (r: any): CoinTransaction => ({
      id: r.id as string,
      type: classifyType(r.delta as number, r.reason as string),
      amount: r.delta as number,
      label: labelFor(r.reason as string, r.reference_id as string | null),
      timestamp: r.created_at as string,
    }),
  );
};

// Map (delta, reason) → 4 user-visible buckets. Only reason='purchase'
// counts as a real money purchase; every other credit (promo, daily
// check-in, ad, referral, admin grant, gift) is a reward of some kind.
const classifyType = (delta: number, reason: string): CoinTransaction['type'] => {
  if (reason === 'refund') return 'refund';
  if (delta < 0) return 'spend';
  if (reason === 'purchase') return 'purchase';
  return 'reward';
};

// Friendly label per (reason, reference_id). Falls back to the prettified
// reason when the combination isn't specifically handled.
const labelFor = (reason: string, ref: string | null): string => {
  switch (reason) {
    case 'reward_task':
      if (ref === 'rewarded_ad') return 'Rewarded ad';
      if (ref === 'daily_check_in') return 'Daily check-in';
      return 'Reward task';
    case 'promo':
      if (ref === 'signup_bonus') return 'Welcome bonus';
      return 'Promo';
    case 'referral_bonus':   return 'Referral bonus';
    case 'daily_checkin':    return 'Daily check-in';
    case 'episode_unlock':   return 'Episode unlock';
    case 'purchase':         return 'Coin purchase';
    case 'gift':             return 'Gift';
    case 'admin_adjustment': return 'Admin adjustment';
    case 'refund':           return 'Refund';
    default:                 return reason.replace(/_/g, ' ');
  }
};

// --- Episode unlocks ------------------------------------------------------

export type EpisodeUnlockRow = {
  user_id: string;
  drama_id: string;
  episode_id: string;
  source: 'coins' | 'vip' | 'promo' | 'gift' | 'admin';
  coins_spent: number;
  unlocked_at: string;
};

export const listUnlockedEpisodes = async (userId: string): Promise<string[]> => {
  if (shouldUseMock()) return [...PURCHASED_EPISODES];
  const { data, error } = await supabase()
    .from('episode_unlocks')
    .select('episode_id')
    .eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.episode_id as string);
};

// Episodes the user has bought ad-removal on. Distinct from content unlock —
// ad-free is a separate purchase that persists across sessions. Player skips
// pre-roll / mid-roll / inter-episode ads when the current episode is in this
// list.
export const listAdFreeEpisodes = async (userId: string): Promise<string[]> => {
  if (shouldUseMock()) return [];
  const { data, error } = await supabase()
    .from('episode_ad_removals')
    .select('episode_id')
    .eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.episode_id as string);
};

/**
 * Unlocks an episode by spending coins. The price is determined server-side
 * from Payload — the `expectedCost` arg is only used to show the user what
 * they're about to be charged. Server may charge a different amount; check
 * `chargedCoins` on the response.
 *
 * Throws with message `insufficient_coins` if the user doesn't have enough.
 */
export const unlockEpisodeWithCoins = async (args: {
  dramaId: string;
  episodeId: string;
  expectedCost?: number;
  mode?: 'content' | 'ad_removal';
}): Promise<EpisodeUnlockRow & { chargedCoins: number }> => {
  if (shouldUseMock()) {
    return {
      user_id: 'mock-user',
      drama_id: args.dramaId,
      episode_id: args.episodeId,
      source: 'coins',
      coins_spent: args.expectedCost ?? 15,
      unlocked_at: new Date().toISOString(),
      chargedCoins: args.expectedCost ?? 15,
    };
  }
  const { data, error } = await supabase().functions.invoke<{
    ok?: boolean;
    unlock?: EpisodeUnlockRow;
    chargedCoins?: number;
    error?: string;
    cost?: number;
    detail?: string;
  }>('unlock-episode', {
    body: { episodeId: args.episodeId, mode: args.mode ?? 'content' },
  });
  if (error) {
    // FunctionsHttpError wraps the raw Response in .context — parse it for the real message.
    try {
      const body = await (error as any).context?.json?.();
      const msg = body?.error ?? body?.message ?? error.message;
      const detail = body?.detail ? `: ${body.detail}` : '';
      throw new Error(`${msg}${detail}`);
    } catch (parseErr) {
      if (parseErr instanceof Error && parseErr.message !== error.message) throw parseErr;
    }
    throw error;
  }
  if (!data?.ok) {
    throw new Error(data?.error ?? 'unlock_failed');
  }
  return { ...(data.unlock as EpisodeUnlockRow), chargedCoins: data.chargedCoins ?? 0 };
};

// --- Coin packages (catalog lives in Payload) ----------------------------

export const listCoinPackages = async (): Promise<CoinPackage[]> => {
  if (shouldUseMock()) return [...COIN_PACKAGES];
  const res = await payload.find<PayloadCoinPackage>('coin-packages', {
    where: { active: { equals: true } },
    sort: 'sortOrder',
    limit: 25,
  });
  return res.docs.map((p) => ({
    id: p.id,
    sku: p.sku,
    coins: p.coins,
    bonus: p.bonusCoins ?? 0,
    price: `${p.currency} ${(p.priceCents / 100).toFixed(2)}`,
    popular: p.highlight,
  }));
};
