// Supabase Edge Function: admin-grant-coins
//
// Called from Payload's AppUsers "Grant coins" admin action. Authenticates
// via the shared internal secret (same pattern as send-notification), not
// an end-user JWT — Payload admins have no Supabase session. Inserts an
// append-only row into coin_transactions with reason='admin_adjustment'
// and lets the existing apply_coin_transaction trigger update the wallet.
//
// Request body:
//   {
//     userId: string         // Supabase auth.users.id
//     delta: number          // positive or negative, != 0
//     reason: string         // free text, lands in metadata.note
//     grantedBy: string      // Payload admin id/email, lands in metadata.granted_by
//   }

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Shared with the Payload hook. Rotate both sides together.
const INTERNAL_SECRET = Deno.env.get('ADMIN_GRANT_COINS_SECRET');

type GrantBody = {
  userId?: string;
  delta?: number;
  reason?: string;
  grantedBy?: string;
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  if (!INTERNAL_SECRET) return json({ error: 'not_configured' }, 500);
  if (req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: GrantBody;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }

  const userId = String(body.userId ?? '').trim();
  const delta = Math.trunc(Number(body.delta ?? 0));
  const reason = String(body.reason ?? '').trim();
  const grantedBy = String(body.grantedBy ?? '').trim();

  if (!userId) return json({ error: 'invalid_user_id' }, 400);
  if (!Number.isFinite(delta) || delta === 0) return json({ error: 'invalid_delta' }, 400);
  // Sanity cap — prevents a slipped decimal from zeroing a whale.
  if (Math.abs(delta) > 1_000_000) return json({ error: 'delta_out_of_range' }, 400);
  if (!grantedBy) return json({ error: 'invalid_granted_by' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const { data, error } = await admin.from('coin_transactions').insert({
    user_id: userId,
    delta,
    reason: 'admin_adjustment',
    reference_id: `admin:${grantedBy}:${Date.now()}`,
    metadata: { note: reason || null, granted_by: grantedBy },
  }).select('id').single();

  if (error) return json({ error: 'insert_failed', detail: error.message }, 500);

  return json({ granted: true, transactionId: data.id, delta });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
