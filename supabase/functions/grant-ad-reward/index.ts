// Supabase Edge Function: grant-ad-reward
//
// Called by the mobile app immediately after a rewarded ad completes. Does
// server-side bookkeeping — rate-limit check, ledger insert (idempotent),
// coin / unlock credit. Config (daily limit, coin amount, whether ad-unlocks
// are allowed) comes from the Payload "monetization-settings" global so
// admins can tune without redeploying.
//
// This path is "local_grant" in the ad_rewards ledger — i.e. authenticated
// but not yet SSV-verified. Once the admob-ssv Edge Function lands (Step 4)
// it inserts rows with source='admob_ssv' and this function becomes the
// optimistic UX layer only.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL');

// Fallback defaults used only if the Payload global can't be fetched.
const FALLBACK_DAILY_LIMIT = Number(Deno.env.get('REWARDED_AD_DAILY_LIMIT') ?? 5);
const FALLBACK_COIN_REWARD = Number(Deno.env.get('REWARDED_AD_COIN_REWARD') ?? 10);

type GrantRequest = {
  unit: 'coin_bonus' | 'episode_unlock' | 'vip_trial';
  episodeId?: string;
  /** Optional AdMob SSV token — currently ignored; verified by admob-ssv fn in Step 4. */
  ssvToken?: string;
};

type MonetizationSettings = {
  rewardedAdEnabled: boolean;
  dailyLimitPerUser: number;
  coinsPerAd: number;
  allowEpisodeUnlockViaAd: boolean;
  episodesUnlockedPerAd: number;
  adCapResetHours: number;
};

async function loadSettings(): Promise<MonetizationSettings> {
  if (!PAYLOAD_API_URL) {
    return {
      rewardedAdEnabled: true,
      dailyLimitPerUser: FALLBACK_DAILY_LIMIT,
      coinsPerAd: FALLBACK_COIN_REWARD,
      allowEpisodeUnlockViaAd: true,
      episodesUnlockedPerAd: 1,
      adCapResetHours: 24,
    };
  }
  try {
    const res = await fetch(`${PAYLOAD_API_URL}/api/globals/monetization-settings?depth=0`);
    if (!res.ok) throw new Error(`payload ${res.status}`);
    const data = await res.json();
    return {
      rewardedAdEnabled: data.rewardedAdEnabled ?? true,
      dailyLimitPerUser: data.dailyLimitPerUser ?? FALLBACK_DAILY_LIMIT,
      coinsPerAd: data.coinsPerAd ?? FALLBACK_COIN_REWARD,
      allowEpisodeUnlockViaAd: data.allowEpisodeUnlockViaAd ?? true,
      episodesUnlockedPerAd: Math.max(1, Math.min(20, data.episodesUnlockedPerAd ?? 1)),
      adCapResetHours: Math.max(1, Math.min(168, data.adCapResetHours ?? 24)),
    };
  } catch {
    return {
      rewardedAdEnabled: true,
      dailyLimitPerUser: FALLBACK_DAILY_LIMIT,
      coinsPerAd: FALLBACK_COIN_REWARD,
      allowEpisodeUnlockViaAd: true,
      episodesUnlockedPerAd: 1,
      adCapResetHours: 24,
    };
  }
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);

  let body: GrantRequest;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }

  const settings = await loadSettings();
  if (!settings.rewardedAdEnabled) {
    return json({ granted: false, reason: 'not_eligible' });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Rate limit from the ad_rewards ledger (replaces the old coin_transactions count).
  const { data: countData } = await admin.rpc('ad_rewards_today_count', {
    p_user_id: user.id,
    p_hours: settings.adCapResetHours,
  });
  const todayCount = (countData as number | null) ?? 0;
  if (todayCount >= settings.dailyLimitPerUser) {
    return json({ granted: false, reason: 'daily_limit' });
  }

  // Server-generated idempotency id for local_grant rows. When SSV lands this
  // becomes AdMob's transaction_id instead.
  const txnId = crypto.randomUUID();

  if (body.unit === 'coin_bonus') {
    // 1. Ledger insert first (will PK-conflict harmlessly if we ever re-use the id).
    const { error: ledgerErr } = await admin.from('ad_rewards').insert({
      transaction_id: txnId,
      user_id: user.id,
      source: 'local_grant',
      signature_verified: false,
      unit: 'coin_bonus',
      coin_amount: settings.coinsPerAd,
    });
    if (ledgerErr) return json({ granted: false, reason: 'verification_failed' });

    // 2. Credit the wallet.
    const { error } = await admin.from('coin_transactions').insert({
      user_id: user.id,
      delta: settings.coinsPerAd,
      reason: 'reward_task',
      reference_id: txnId,
    });
    if (error) return json({ granted: false, reason: 'verification_failed' });

    dispatchNotificationEvent('wallet.coins_credited', {
      userId: user.id,
      amount: settings.coinsPerAd,
      source: 'rewarded_ad',
    }).catch(() => {});

    return json({ granted: true, coins: settings.coinsPerAd });
  }

  if (body.unit === 'episode_unlock' && body.episodeId) {
    if (!settings.allowEpisodeUnlockViaAd) {
      return json({ granted: false, reason: 'not_eligible' });
    }

    // Validate the triggering episode via Payload.
    if (!PAYLOAD_API_URL) return json({ granted: false, reason: 'not_eligible' });
    const epRes = await fetch(
      `${PAYLOAD_API_URL}/api/episodes/${encodeURIComponent(body.episodeId)}?depth=0`,
    );
    if (!epRes.ok) return json({ granted: false, reason: 'not_eligible' });
    const ep = await epRes.json();
    if (ep.status !== 'published' || ep.access !== 'coins') {
      return json({ granted: false, reason: 'not_eligible' });
    }
    const dramaId = typeof ep.drama === 'string' ? ep.drama : ep.drama?.id;
    if (!dramaId) return json({ granted: false, reason: 'not_eligible' });
    const startNumber = typeof ep.number === 'number' ? ep.number : 1;

    // Build the episode batch to unlock. Always includes the triggering episode;
    // if episodesUnlockedPerAd > 1, also includes the next coin-locked episodes
    // in the same drama by number.
    const unlockCount = Math.max(1, Math.min(20, settings.episodesUnlockedPerAd));
    let batch: Array<{ id: string; number: number }> = [
      { id: String(ep.id), number: startNumber },
    ];

    if (unlockCount > 1) {
      // Fetch siblings: same drama, published, coin-locked, number > start.
      // Payload REST filter syntax: where[field][op]=value
      const siblingUrl =
        `${PAYLOAD_API_URL}/api/episodes` +
        `?where[and][0][drama][equals]=${encodeURIComponent(dramaId)}` +
        `&where[and][1][status][equals]=published` +
        `&where[and][2][access][equals]=coins` +
        `&where[and][3][number][greater_than]=${startNumber}` +
        `&sort=number&limit=${unlockCount - 1}&depth=0`;
      try {
        const sibRes = await fetch(siblingUrl);
        if (sibRes.ok) {
          const sibData = await sibRes.json();
          for (const s of (sibData.docs ?? [])) {
            if (typeof s.number === 'number') {
              batch.push({ id: String(s.id), number: s.number });
            }
          }
        }
      } catch { /* non-fatal — batch stays at just the triggering ep */ }
    }

    // Filter out any episodes the user already owns (idempotency).
    const { data: owned } = await admin
      .from('episode_unlocks')
      .select('episode_id')
      .eq('user_id', user.id)
      .in('episode_id', batch.map((b) => b.id));
    const ownedSet = new Set((owned ?? []).map((r: any) => r.episode_id));
    const toInsert = batch.filter((b) => !ownedSet.has(b.id));

    // If everything in the batch is already owned, treat as a successful no-op.
    if (toInsert.length === 0) {
      return json({ granted: true, episodeUnlockedId: body.episodeId, unlockedCount: 0 });
    }

    // 1. Ledger insert (one row for the ad, references the triggering ep).
    const { error: ledgerErr } = await admin.from('ad_rewards').insert({
      transaction_id: txnId,
      user_id: user.id,
      source: 'local_grant',
      signature_verified: false,
      unit: 'episode_unlock',
      episode_id: body.episodeId,
      drama_id: dramaId,
    });
    if (ledgerErr) return json({ granted: false, reason: 'verification_failed' });

    // 2. Batch-insert the unlocks.
    const { error } = await admin.from('episode_unlocks').insert(
      toInsert.map((b) => ({
        user_id: user.id,
        drama_id: dramaId,
        episode_id: b.id,
        source: 'promo',
        coins_spent: 0,
      })),
    );
    if (error) return json({ granted: false, reason: 'verification_failed' });

    return json({
      granted: true,
      episodeUnlockedId: body.episodeId,
      unlockedCount: toInsert.length,
    });
  }

  return json({ granted: false, reason: 'not_eligible' });
});

const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');
async function dispatchNotificationEvent(event: string, payload: Record<string, unknown>) {
  if (!INTERNAL_SECRET) return;
  const projectRef = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!projectRef) return;
  await fetch(`https://${projectRef}.functions.supabase.co/dispatch-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': INTERNAL_SECRET },
    body: JSON.stringify({ event, payload, triggeredBy: 'grant-ad-reward' }),
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
