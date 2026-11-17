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

export const claimRewardTask = async (args: {
  taskId: string;
  taskKind: string;
  periodKey?: string;
  rewardCoins: number;
}): Promise<{ claimed: boolean; coinsAwarded: number }> => {
  if (shouldUseMock()) return { claimed: true, coinsAwarded: args.rewardCoins };
  const { data, error } = await supabase().rpc('claim_reward_task', {
    p_task_id: args.taskId,
    p_task_kind: args.taskKind,
    p_period_key: args.periodKey ?? null,
    p_reward_coins: args.rewardCoins,
  });
  if (error) throw error;
  const row = data as { coins_awarded: number } | null;
  return { claimed: !!row, coinsAwarded: row?.coins_awarded ?? 0 };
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
