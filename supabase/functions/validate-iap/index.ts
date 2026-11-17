// Supabase Edge Function: validate-iap
//
// Validates an App Store / Play Store receipt, verifies it against the
// store's server, then credits coin_transactions or activates a subscription
// via the service role (bypassing RLS).
//
// Deploy:  supabase functions deploy validate-iap
// Invoke:  POST /functions/v1/validate-iap  with the user's JWT in Authorization
//
// Mobile calls this immediately after a purchase succeeds on-device. The server
// re-fetches the receipt from Apple/Google — never trusts the client payload
// as proof of payment.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

type PurchasePayload = {
  platform: 'ios' | 'android';
  productSku: string;
  transactionId: string;
  receipt: string; // base64 for iOS, JSON blob for Android
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const APPLE_SHARED_SECRET = Deno.env.get('APPLE_SHARED_SECRET');
const GOOGLE_SERVICE_ACCOUNT_JSON = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');

serve(async (req) => {
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

  // SAFETY: verifyReceipt() below is a STUB that returns success for any input.
  // Deploying it as-is would let any authenticated user grant themselves
  // unlimited coins. The function refuses to run until an operator has
  // explicitly opted in by setting IAP_VERIFICATION_ENABLED=true AND
  // implemented the real Apple/Google verification in verifyReceipt().
  if (Deno.env.get('IAP_VERIFICATION_ENABLED') !== 'true') {
    return json({ error: 'not_implemented', detail: 'IAP verification not yet wired. Set IAP_VERIFICATION_ENABLED=true and implement verifyReceipt().' }, 503);
  }

  // Auth: this function requires a signed-in user.
  const authHeader = req.headers.get('Authorization') ?? '';
  const userSupabase = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes } = await userSupabase.auth.getUser();
  const user = userRes?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);

  const payload = (await req.json()) as PurchasePayload;
  if (!payload?.platform || !payload?.productSku || !payload?.receipt) {
    return json({ error: 'invalid_payload' }, 400);
  }

  // === 1. Verify with store ===========================================
  // Stubbed — fill in with Apple's /verifyReceipt v2 or App Store Server API,
  // and Google Play Developer API /androidpublisher/v3/applications/...
  const verification = await verifyReceipt(payload);
  if (!verification.ok) return json({ error: 'receipt_invalid', detail: verification.detail }, 400);

  // === 2. Idempotency ================================================
  // Service role client — bypasses RLS to write to coin_transactions.
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data: existing } = await admin
    .from('purchase_transactions')
    .select('id')
    .eq('platform', payload.platform)
    .eq('platform_transaction_id', payload.transactionId)
    .maybeSingle();
  if (existing) return json({ ok: true, idempotent: true });

  // === 3. Record purchase + credit ledger ============================
  await admin.from('purchase_transactions').insert({
    user_id: user.id,
    product_sku: payload.productSku,
    platform: payload.platform,
    platform_transaction_id: payload.transactionId,
    status: 'verified',
    receipt: verification.detail,
    verified_at: new Date().toISOString(),
  });

  // Look up product in Payload-synced subscription_products OR a mirrored
  // coin_packages table. For now, demo-grant 500 coins.
  await admin.from('coin_transactions').insert({
    user_id: user.id,
    delta: verification.coins ?? 500,
    reason: 'purchase',
    reference_id: payload.productSku,
  });

  return json({ ok: true, coinsCredited: verification.coins ?? 500 });
});

async function verifyReceipt(_p: PurchasePayload): Promise<{ ok: boolean; detail?: any; coins?: number }> {
  // TODO: wire real receipt verification. Return shape kept stable so the
  // Edge Function logic above does not change when implemented.
  return { ok: true, detail: { mock: true }, coins: 500 };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
