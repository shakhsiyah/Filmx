// Supabase Edge Function: unlock-episode
//
// Server-verified replacement for the client-callable unlock_episode_with_coins
// RPC (which trusted the mobile-supplied coin price — F1 in the audit).
//
// Flow:
//   1. Verify the user's JWT.
//   2. Fetch the episode from Payload at depth=0. Verify status=published and
//      access=coins — free and VIP episodes are rejected here (they don't need
//      unlocking).
//   3. Compute the real price from the episode doc (falls back to the drama's
//      defaultCoinPrice if the episode has no override).
//   4. Call unlock_episode_server RPC under service role with the verified price.
//      That RPC is granted to service_role only — direct callers can't reach it.
//
// The mobile client never names a price. The price the user sees in the paywall
// is informational; the server charges the real catalog price.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;

type Body = { episodeId: string; mode?: 'content' | 'ad_removal' };

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  // 1. Authenticate caller.
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: userRes } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (!user) return json({ error: 'unauthorized' }, 401, cors);

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400, cors); }
  if (!body?.episodeId) return json({ error: 'episodeId required' }, 400, cors);

  // 2. Fetch episode from Payload, depth=2 so we can read the drama's defaultCoinPrice.
  const epRes = await fetch(
    `${PAYLOAD_API_URL}/api/episodes/${encodeURIComponent(body.episodeId)}?depth=2`,
  );
  if (!epRes.ok) return json({ error: 'episode_not_found' }, 404, cors);
  const ep = await epRes.json();

  if (ep.status !== 'published') return json({ error: 'not_available' }, 403, cors);

  // 'content' mode (default): charging coins to unlock paywalled content.
  // The episode must be coin-gated — free/vip episodes are rejected.
  //
  // 'ad_removal' mode: charging coins to watch THIS episode without ads.
  // The episode's own access gate is irrelevant (it can be free/coins/vip);
  // the user is buying ad-removal, not content access. Only VIP is rejected
  // because VIPs already don't see ads.
  const mode = body.mode === 'ad_removal' ? 'ad_removal' : 'content';
  if (mode === 'content') {
    if (ep.access === 'free') return json({ error: 'already_free' }, 400, cors);
    if (ep.access === 'vip') return json({ error: 'vip_only' }, 400, cors);
    if (ep.access !== 'coins') return json({ error: 'not_purchasable' }, 400, cors);
  } else {
    if (ep.access === 'vip') return json({ error: 'vip_only' }, 400, cors);
  }

  // 3. Compute real price server-side. Episode override > drama default > 15.
  const dramaObj = typeof ep.drama === 'object' ? ep.drama : null;
  const dramaId = dramaObj?.id ?? (typeof ep.drama === 'string' ? ep.drama : null);
  if (!dramaId) return json({ error: 'episode_missing_drama' }, 500, cors);

  const price =
    (typeof ep.coinPrice === 'number' && ep.coinPrice >= 0 ? ep.coinPrice : null) ??
    (dramaObj && typeof dramaObj.defaultCoinPrice === 'number' ? dramaObj.defaultCoinPrice : null) ??
    15;

  // 4. Call the server-only RPC — different RPC per mode. Each writes to its
  // own table (episode_unlocks vs episode_ad_removals) and debits the wallet
  // via coin_transactions.
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data, error } = mode === 'ad_removal'
    ? await admin.rpc('remove_episode_ads_server', {
        p_user_id: user.id,
        p_episode_id: ep.id,
        p_cost: price,
      })
    : await admin.rpc('unlock_episode_server', {
        p_user_id: user.id,
        p_drama_id: dramaId,
        p_episode_id: ep.id,
        p_cost: price,
      });

  if (error) {
    const msg = String(error.message ?? '');
    if (msg.includes('insufficient_coins')) return json({ error: 'insufficient_coins', cost: price }, 402, cors);
    if (msg.includes('wallet not found')) return json({ error: 'wallet_not_found' }, 404, cors);
    return json({ error: 'unlock_failed', detail: msg }, 500, cors);
  }

  // Shape is different per mode: content unlock returns an episode_unlocks
  // row, ad_removal returns an episode_ad_removals row. Clients only care
  // that it succeeded and how many coins were charged.
  return json({ ok: true, mode, unlock: data, chargedCoins: price }, 200, cors);
});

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
