// Supabase Edge Function: grant-ad-reward
//
// Called by the mobile app after a rewarded ad finishes playing. Verifies
// the AdMob server-side verification (SSV) callback before crediting coins.
//
// The SDK integration piece is deferred — this function currently rate-limits
// per-user and credits coins directly. When react-native-google-mobile-ads
// is added, verify ssvToken signature against AdMob's public keys here.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const DAILY_LIMIT = Number(Deno.env.get('REWARDED_AD_DAILY_LIMIT') ?? 5);
const COIN_REWARD = Number(Deno.env.get('REWARDED_AD_COIN_REWARD') ?? 10);

type GrantRequest = {
  unit: 'coin_bonus' | 'episode_unlock' | 'vip_trial';
  episodeId?: string;
  ssvToken?: string;
};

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

  // TODO: when AdMob is wired in, verify body.ssvToken against AdMob's public keys.
  // For now we trust authenticated callers but rate-limit aggressively.

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Rate limit: count today's rewarded-ad grants for this user.
  const todayStart = new Date(); todayStart.setUTCHours(0, 0, 0, 0);
  const { count } = await admin
    .from('coin_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('reason', 'reward_task')
    .eq('reference_id', 'rewarded_ad')
    .gte('created_at', todayStart.toISOString());

  if ((count ?? 0) >= DAILY_LIMIT) {
    return json({ granted: false, reason: 'daily_limit' });
  }

  if (body.unit === 'coin_bonus') {
    const { error } = await admin.from('coin_transactions').insert({
      user_id: user.id,
      delta: COIN_REWARD,
      reason: 'reward_task',
      reference_id: 'rewarded_ad',
    });
    if (error) return json({ granted: false, reason: 'verification_failed' });
    return json({ granted: true, coins: COIN_REWARD });
  }

  if (body.unit === 'episode_unlock' && body.episodeId) {
    // Idempotent: don't double-unlock the same episode.
    const { data: existing } = await admin
      .from('episode_unlocks')
      .select('id')
      .eq('user_id', user.id)
      .eq('episode_id', body.episodeId)
      .maybeSingle();
    if (existing) return json({ granted: true, episodeUnlockedId: body.episodeId });

    // Fetch the episode from Payload so we store the REAL drama_id and only
    // unlock episodes that are published + coin-locked (free episodes don't
    // need unlocks; VIP episodes shouldn't be grantable via ads).
    const payloadUrl = Deno.env.get('PAYLOAD_API_URL');
    if (!payloadUrl) return json({ granted: false, reason: 'not_eligible' });

    const epRes = await fetch(
      `${payloadUrl}/api/episodes/${encodeURIComponent(body.episodeId)}?depth=0`,
    );
    if (!epRes.ok) return json({ granted: false, reason: 'not_eligible' });
    const ep = await epRes.json();
    if (ep.status !== 'published' || ep.access !== 'coins') {
      return json({ granted: false, reason: 'not_eligible' });
    }
    const dramaId = typeof ep.drama === 'string' ? ep.drama : ep.drama?.id;
    if (!dramaId) return json({ granted: false, reason: 'not_eligible' });

    const { error } = await admin.from('episode_unlocks').insert({
      user_id: user.id,
      drama_id: dramaId,
      episode_id: body.episodeId,
      source: 'promo',
      coins_spent: 0,
    });
    if (error) return json({ granted: false, reason: 'verification_failed' });
    return json({ granted: true, episodeUnlockedId: body.episodeId });
  }

  return json({ granted: false, reason: 'not_eligible' });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
