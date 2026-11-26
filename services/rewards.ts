import { supabase } from '@/lib/supabase';
import { payload } from '@/lib/payload';
import { shouldUseMock } from '@/lib/env';
import { REWARD_TASKS, DAILY_CHECK_IN, REWARD_HISTORY } from '@/data/mock/user';
import { RewardTask, DailyCheckInDay, RewardHistoryEntry } from '@/data/types';
import { PayloadRewardTask, asMediaUrl } from './_payloadTypes';

// --- Task catalog (lives in Payload) --------------------------------------

export const listRewardTasks = async (): Promise<RewardTask[]> => {
  if (shouldUseMock()) return [...REWARD_TASKS];
  const res = await payload.find<PayloadRewardTask>('reward-tasks', {
    where: { active: { equals: true } },
    sort: 'sortOrder',
    limit: 25,
  });
  return res.docs.map((t) => {
    const ionicon = (t.ioniconName ?? '').trim();
    const mediaUrl = asMediaUrl(t.icon, 'thumbnail') ?? '';
    return {
      id: t.id,
      title: t.title,
      description: t.description ?? '',
      reward: t.rewardCoins,
      // Prefer the admin-picked Ionicon; fall back to the uploaded image URL
      // if a task was created before the ioniconName field existed.
      icon: ionicon || mediaUrl,
      iconKind: (ionicon ? 'ionicon' : mediaUrl ? 'image' : undefined) as 'ionicon' | 'image' | undefined,
      total: t.target,
      action: (t.action ?? 'none') as RewardTask['action'],
      customDeepLink: t.customDeepLink,
      // Carry through the server-side fields the progress RPC needs.
      kind: t.kind,
      cooldown: t.cooldown,
    };
  });
};

// --- Per-task progress + claim --------------------------------------------

export type RewardTaskProgress = {
  progress: number;
  target: number;
  claimable: boolean;
  periodKey: string | null;
  alreadyClaimed: boolean;
};

/**
 * Pulls today's progress for a reward task, plus whether it's claimable or
 * already claimed in the current period. Called per task on the Rewards
 * screen to size the progress bar and swap Go → Claim +N.
 */
export const getRewardTaskProgress = async (
  taskId: string,
  taskKind: string,
  target: number,
  cooldown: 'none' | 'daily' | 'weekly',
): Promise<RewardTaskProgress> => {
  if (shouldUseMock()) {
    return { progress: 0, target, claimable: false, periodKey: null, alreadyClaimed: false };
  }
  const { data, error } = await supabase().rpc('reward_task_progress', {
    p_task_id: taskId,
    p_task_kind: taskKind,
    p_target: target,
    p_cooldown: cooldown,
  });
  if (error) throw error;
  const row = (data as any[])?.[0] ?? {};
  return {
    progress: Number(row.progress ?? 0),
    target: Number(row.target ?? target),
    claimable: Boolean(row.claimable),
    periodKey: row.period_key ?? null,
    alreadyClaimed: Boolean(row.already_claimed),
  };
};


// --- Daily check-in -------------------------------------------------------

export type DailyCheckInStatus = {
  streak: number;
  dayOfCycle: number;      // 1-7
  coinsToday: number;      // what would be granted if you tapped claim now
  claimedToday: boolean;
};

export type DailyCheckInClaimResult = {
  coins: number;
  streak: number;
  alreadyClaimed: boolean;
  dayOfCycle: number;
};

export const getDailyCheckIn = async (_userId: string): Promise<DailyCheckInDay[]> => {
  if (shouldUseMock()) return [...DAILY_CHECK_IN];
  // Legacy — the 7-day grid in the Rewards tab now renders from
  // getDailyCheckInStatus() + the fixed reward_for_day table. Kept here for
  // any callers that still consume the old shape.
  return [];
};

/** Read-only snapshot of the user's check-in state. */
export const getDailyCheckInStatus = async (): Promise<DailyCheckInStatus> => {
  if (shouldUseMock()) {
    return { streak: 6, dayOfCycle: 7, coinsToday: 80, claimedToday: false };
  }
  const { data, error } = await supabase().rpc('daily_check_in_status');
  if (error) throw error;
  const row = (data as any[])?.[0] ?? {};
  return {
    streak: row.streak ?? 0,
    dayOfCycle: row.day_of_cycle ?? 1,
    coinsToday: row.coins_today ?? 0,
    claimedToday: Boolean(row.claimed_today),
  };
};

/** Claim today's check-in. Idempotent — safe to call twice the same day. */
export const claimDailyCheckIn = async (): Promise<DailyCheckInClaimResult> => {
  if (shouldUseMock()) {
    return { coins: 80, streak: 7, alreadyClaimed: false, dayOfCycle: 7 };
  }
  const { data, error } = await supabase().rpc('claim_daily_check_in');
  if (error) throw error;
  const row = (data as any[])?.[0] ?? {};
  return {
    coins: row.coins ?? 0,
    streak: row.streak ?? 0,
    alreadyClaimed: Boolean(row.already_claimed),
    dayOfCycle: row.day_of_cycle ?? 1,
  };
};

// --- Claim ----------------------------------------------------------------

/**
 * Claim a reward task. The reward amount and cooldown period are determined
 * server-side from Payload — the mobile client only names the task id. See
 * supabase/functions/claim-reward for the server-side verification.
 */
export const claimRewardTask = async (args: {
  taskId: string;
}): Promise<{ claimed: boolean; coinsAwarded: number }> => {
  if (shouldUseMock()) return { claimed: true, coinsAwarded: 0 };
  const { data, error } = await supabase().functions.invoke<{
    ok?: boolean;
    coinsAwarded?: number;
    error?: string;
    detail?: string;
  }>('claim-reward', {
    body: { taskId: args.taskId },
  });
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.error ?? 'claim_failed');
  return { claimed: true, coinsAwarded: data.coinsAwarded ?? 0 };
};

// --- History --------------------------------------------------------------

export const listRewardHistory = async (userId: string, limit = 25): Promise<RewardHistoryEntry[]> => {
  if (shouldUseMock()) return [...REWARD_HISTORY];
  const { data, error } = await supabase()
    .from('reward_claims')
    .select('id, task_kind, coins_awarded, claimed_at')
    .eq('user_id', userId)
    .order('claimed_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((r): RewardHistoryEntry => ({
    id: r.id as string,
    label: String(r.task_kind).replace(/_/g, ' '),
    amount: r.coins_awarded as number,
    timestamp: r.claimed_at as string,
    source: 'task',
  }));
};
