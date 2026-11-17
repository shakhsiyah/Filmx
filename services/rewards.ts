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
  return res.docs.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    reward: t.rewardCoins,
    icon: typeof t.icon === 'string' ? '' : asMediaUrl(t.icon, 'thumbnail') ?? '',
    total: t.target,
  }));
};

// --- Daily check-in -------------------------------------------------------

export const getDailyCheckIn = async (_userId: string): Promise<DailyCheckInDay[]> => {
  if (shouldUseMock()) return [...DAILY_CHECK_IN];
  // Real implementation queries reward_claims for the current week's daily
  // check-ins. Deferred until the mobile check-in UI is wired through
  // claim_reward_task.
  return [];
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
