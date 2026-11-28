// Supabase Edge Function: claim-reward
//
// Server-verified replacement for the client-callable claim_reward_task RPC
// (which trusted the mobile-supplied reward_coins — F2 in the audit).
//
// Flow:
//   1. Verify the user's JWT.
//   2. Fetch the reward task from Payload by id. Verify active=true.
//   3. For daily/weekly cooldown tasks, enforce the cooldown with a period_key
//      the server computes (not one the client provides).
//   4. Call claim_reward_server under service role with the real rewardCoins.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;

// Collection the task lives in. Defaults to reward-tasks for backwards
// compatibility with existing callers.
type TaskCollection = 'reward-tasks' | 'achievements';
type Body = { taskId: string; collection?: TaskCollection };

const ALLOWED_COLLECTIONS: ReadonlySet<TaskCollection> = new Set([
  'reward-tasks',
  'achievements',
]);

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  // 1. Auth.
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) return json({ error: 'unauthorized' }, 401, cors);

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400, cors); }
  if (!body?.taskId) return json({ error: 'taskId required' }, 400, cors);

  // Validate collection against allowlist so we can't be tricked into
  // fetching an arbitrary Payload collection and treating its rewardCoins
  // field as claimable.
  const collection: TaskCollection = body.collection ?? 'reward-tasks';
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    return json({ error: 'invalid_collection' }, 400, cors);
  }

  // 2. Fetch task from Payload. Achievements are one-shot (cooldown=none)
  // so the client never has to specify a cooldown.
  const taskRes = await fetch(
    `${PAYLOAD_API_URL}/api/${collection}/${encodeURIComponent(body.taskId)}?depth=0`,
  );
  if (!taskRes.ok) return json({ error: 'task_not_found' }, 404, cors);
  const task = await taskRes.json();

  if (!task.active) return json({ error: 'task_inactive' }, 403, cors);

  const rewardCoins = typeof task.rewardCoins === 'number' && task.rewardCoins >= 0
    ? task.rewardCoins
    : 0;
  if (rewardCoins === 0) return json({ error: 'no_reward_configured' }, 400, cors);

  // 3. Server-computed period key so the client can't claim multiple times.
  // Achievements have no cooldown field (always one-shot); treat missing as 'none'.
  const cooldown = task.cooldown ?? 'none';
  const periodKey =
    cooldown === 'daily' ? todayUtc() :
    cooldown === 'weekly' ? isoWeek() :
    null; // 'none' = one-shot forever; the UNIQUE (user, task, period_key) handles that

  // 4. Call the server-only RPC.
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data, error } = await admin.rpc('claim_reward_server', {
    p_user_id: user.id,
    p_task_id: task.id,
    p_task_kind: task.kind,
    p_period_key: periodKey,
    p_reward_coins: rewardCoins,
  });

  if (error) return json({ error: 'claim_failed', detail: error.message }, 500, cors);

  // Fire wallet.coins_credited so the Coins credited template fans out.
  // Fire-and-forget — reward success must not block on push delivery.
  // `reason` is shown to the user via the template's {{reason}} placeholder,
  // so it must be a human-friendly label (not a code like "dramas_completed").
  dispatchNotificationEvent('wallet.coins_credited', {
    userId: user.id,
    coins: rewardCoins,
    reason: friendlyReasonForTaskKind(task.kind, collection),
    taskId: task.id,
  }).catch(() => {});

  return json({ ok: true, claim: data, coinsAwarded: rewardCoins, periodKey }, 200, cors);
});

// Human-friendly label for the {{reason}} placeholder in the coins_credited
// notification template. Kept in sync with the kind options on the
// RewardTasks + Achievements Payload collections — add a case when adding
// a new kind.
function friendlyReasonForTaskKind(kind: string, collection: TaskCollection): string {
  if (collection === 'achievements') {
    switch (kind) {
      case 'episodes_at_night': return 'Night Owl achievement';
      case 'dramas_completed':  return 'Marathoner achievement';
      case 'vip_signed_up':     return 'VIP Trial achievement';
      case 'genres_watched':    return 'Genre Explorer achievement';
      default:                  return 'Achievement unlocked';
    }
  }
  switch (kind) {
    case 'daily_checkin':    return 'Daily check-in';
    case 'watch_minutes':    return 'Watch-time reward';
    case 'watch_episodes':   return 'Episode-count reward';
    case 'referral':         return 'Referral bonus';
    case 'profile_complete': return 'Profile completion';
    case 'app_rating':       return 'App rating reward';
    case 'share':            return 'Share reward';
    default:                 return 'Reward earned';
  }
}

const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');
async function dispatchNotificationEvent(event: string, payload: Record<string, unknown>) {
  if (!INTERNAL_SECRET) return;
  const projectRef = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!projectRef) return;
  await fetch(`https://${projectRef}.functions.supabase.co/dispatch-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': INTERNAL_SECRET },
    body: JSON.stringify({ event, payload, triggeredBy: 'claim-reward' }),
  });
}

/** YYYY-MM-DD in UTC. */
function todayUtc(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** YYYY-Www (ISO week) in UTC. */
function isoWeek(): string {
  const d = new Date();
  const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // Thursday of the current week determines the ISO year.
  const dayNum = (tmp.getUTCDay() + 6) % 7;
  tmp.setUTCDate(tmp.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 4));
  const weekNum = 1 + Math.round(((tmp.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

const corsHeaders = (req: Request) => ({
  'Access-Control-Allow-Origin': req.headers.get('Origin') ?? '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
});

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
