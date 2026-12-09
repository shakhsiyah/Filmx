// Supabase Edge Function: validate-iap
//
// Validates an App Store / Play Store receipt, credits coins OR activates a
// subscription + opens a billing period for creator earnings (M2).
//
// Deploy:  supabase functions deploy validate-iap
// Invoke:  POST /functions/v1/validate-iap  with the user's JWT in Authorization
//
// Request body:
//   { platform: 'ios' | 'android',
//     productSku: string,
//     transactionId: string,     // Apple tx id or Google orderId
//     receipt: string,           // iOS: base64 whole-app receipt
//     purchaseToken?: string }   // Android: purchaseToken from Play Billing

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { verifyAppleReceipt, verifyGoogleReceipt } from '../_shared/iap.ts';
import { resolveProduct, periodMs } from '../_shared/products.ts';

type PurchasePayload = {
  platform: 'ios' | 'android';
  productSku: string;
  transactionId: string;
  receipt: string;
  purchaseToken?: string;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const APPLE_SHARED_SECRET = Deno.env.get('APPLE_SHARED_SECRET') ?? '';
const GOOGLE_SERVICE_ACCOUNT_JSON = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON') ?? '';
const GOOGLE_PACKAGE_NAME = Deno.env.get('GOOGLE_PACKAGE_NAME') ?? '';

serve(async (req) => {
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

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

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // === 1. Resolve the SKU so we know coin vs sub + price =======================
  const product = await resolveProduct(payload.productSku, admin);
  if (!product) return json({ error: 'unknown_sku', sku: payload.productSku }, 400);

  // === 2. Verify with the store =============================================
  let verified;
  if (payload.platform === 'ios') {
    if (!APPLE_SHARED_SECRET) {
      return json({ error: 'apple_secret_missing' }, 500);
    }
    verified = await verifyAppleReceipt({
      receipt: payload.receipt,
      sharedSecret: APPLE_SHARED_SECRET,
      isSubscription: product.kind === 'subscription',
      expectedProductId: payload.productSku,
    });
  } else {
    if (!GOOGLE_SERVICE_ACCOUNT_JSON || !GOOGLE_PACKAGE_NAME) {
      return json({ error: 'google_config_missing' }, 500);
    }
    const token = payload.purchaseToken ?? payload.receipt;
    verified = await verifyGoogleReceipt({
      serviceAccountJson: GOOGLE_SERVICE_ACCOUNT_JSON,
      packageName: GOOGLE_PACKAGE_NAME,
      productSku: payload.productSku,
      purchaseToken: token,
      isSubscription: product.kind === 'subscription',
    });
  }
  if (!verified.ok) {
    return json({ error: 'receipt_invalid', code: verified.code, detail: verified.detail }, 400);
  }

  // Use the store's authoritative transaction id so a replay from the client
  // with a spoofed id can't side-step idempotency.
  const txId = verified.transactionId;

  // === 3. Idempotency =======================================================
  const { data: existing } = await admin
    .from('purchase_transactions')
    .select('id')
    .eq('platform', payload.platform)
    .eq('platform_transaction_id', txId)
    .maybeSingle();
  if (existing) return json({ ok: true, idempotent: true });

  // === 4. Record purchase + branch by product type ==========================
  const basePurchase = {
    user_id: user.id,
    product_sku: payload.productSku,
    platform: payload.platform,
    platform_transaction_id: txId,
    price_cents: product.priceCents,
    currency: product.currency,
    status: 'verified',
    receipt: verified.detail as any,
    verified_at: new Date().toISOString(),
  };

  if (product.kind === 'coin') {
    await admin.from('purchase_transactions').insert({
      ...basePurchase,
      coins_credited: product.coins,
    });
    await admin.from('coin_transactions').insert({
      user_id: user.id,
      delta: product.coins,
      reason: 'purchase',
      reference_id: payload.productSku,
    });
    return json({ ok: true, type: 'coin', coinsCredited: product.coins });
  }

  // --- Subscription --------------------------------------------------------
  const start = new Date(verified.periodStart ?? Date.now());
  const end = new Date(
    verified.periodEnd ?? start.getTime() + periodMs(product.period),
  );

  await admin.from('purchase_transactions').insert(basePurchase);

  // Upsert the subscription row (new or renewal).
  const { data: subRows, error: subErr } = await admin
    .from('subscriptions')
    .upsert(
      {
        user_id: user.id,
        product_sku: product.sku,
        status: 'active',
        started_at: start.toISOString(),
        renews_at: end.toISOString(),
        expires_at: end.toISOString(),
        platform: payload.platform,
        platform_transaction_id: txId,
      },
      { onConflict: 'platform,platform_transaction_id', ignoreDuplicates: false },
    )
    .select('id')
    .limit(1);
  if (subErr || !subRows?.[0]) {
    return json({ error: 'sub_write_failed', detail: subErr?.message }, 500);
  }
  const subscriptionId = subRows[0].id as string;

  // Open a billing period for creator attribution (M2). Idempotent via
  // (subscription_id, starts_at).
  await admin.rpc('open_subscription_period', {
    p_subscription_id: subscriptionId,
    p_user_id: user.id,
    p_product_sku: product.sku,
    p_starts_at: start.toISOString(),
    p_ends_at: end.toISOString(),
    p_price_cents: product.priceCents,
    p_currency: product.currency,
    p_platform_transaction_id: txId,
  });

  return json({
    ok: true,
    type: 'subscription',
    subscriptionId,
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
