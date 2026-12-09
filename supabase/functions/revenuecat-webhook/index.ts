// Supabase Edge Function: revenuecat-webhook
//
// Receives RevenueCat server-to-server webhooks and syncs VIP / subscription
// state into Supabase. Protects against replay by checking the Authorization
// header against a shared secret configured in the RevenueCat dashboard.
//
// Deploy:  supabase functions deploy revenuecat-webhook --no-verify-jwt
// Configure in RevenueCat → Project → Integrations → Webhooks:
//   URL:       https://<project-ref>.functions.supabase.co/revenuecat-webhook
//   Header:    Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_SECRET = Deno.env.get('REVENUECAT_WEBHOOK_SECRET')!;
const VIP_ENTITLEMENT = Deno.env.get('REVENUECAT_VIP_ENTITLEMENT') ?? 'vip';

type RCEvent = {
  event: {
    type:
      | 'INITIAL_PURCHASE'
      | 'RENEWAL'
      | 'CANCELLATION'
      | 'UNCANCELLATION'
      | 'EXPIRATION'
      | 'BILLING_ISSUE'
      | 'PRODUCT_CHANGE'
      | 'SUBSCRIBER_ALIAS'
      | 'NON_RENEWING_PURCHASE'
      | 'SUBSCRIPTION_PAUSED'
      | 'TRANSFER';
    app_user_id: string;
    original_app_user_id?: string;
    product_id: string;
    entitlement_ids?: string[] | null;
    expiration_at_ms?: number | null;
    purchased_at_ms?: number | null;
    store: 'APP_STORE' | 'PLAY_STORE' | 'STRIPE' | 'PROMOTIONAL';
    transaction_id?: string;
    // Price fields — RevenueCat sends these on purchase/renewal events.
    price_in_purchased_currency?: number;  // in major units (e.g. 14.99)
    currency?: string;                      // e.g. 'GBP'
  };
};

serve(async (req) => {
  // --- Auth ---
  const auth = req.headers.get('Authorization') ?? '';
  if (!WEBHOOK_SECRET || auth !== `Bearer ${WEBHOOK_SECRET}`) {
    return new Response('forbidden', { status: 403 });
  }

  let body: RCEvent;
  try { body = await req.json(); } catch { return new Response('bad_json', { status: 400 }); }

  const e = body?.event;
  if (!e?.type || !e?.app_user_id) return new Response('invalid_event', { status: 400 });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const isVipEvent = e.entitlement_ids?.includes(VIP_ENTITLEMENT) ?? false;
  const expiresAt = e.expiration_at_ms ? new Date(e.expiration_at_ms).toISOString() : null;
  const platform =
    e.store === 'APP_STORE' ? 'ios' :
    e.store === 'PLAY_STORE' ? 'android' :
    e.store === 'STRIPE' ? 'web' : 'promo';

  // --- Update profiles.is_vip for VIP-related events ---
  if (isVipEvent) {
    switch (e.type) {
      case 'INITIAL_PURCHASE':
      case 'RENEWAL':
      case 'UNCANCELLATION':
      case 'PRODUCT_CHANGE':
      case 'NON_RENEWING_PURCHASE':
        await admin.from('profiles').update({ is_vip: true, vip_expires_at: expiresAt })
          .eq('id', e.app_user_id);
        break;
      case 'CANCELLATION':
        // Cancellation only means auto-renew off — user still has access until expiration.
        await admin.from('profiles').update({ vip_expires_at: expiresAt })
          .eq('id', e.app_user_id);
        break;
      case 'EXPIRATION':
      case 'BILLING_ISSUE':
        await admin.from('profiles').update({ is_vip: false }).eq('id', e.app_user_id);
        break;
    }
  }

  // --- Upsert into subscriptions table ---
  if (e.product_id && e.transaction_id) {
    // Make sure the product exists in subscription_products (idempotent).
    await admin.from('subscription_products')
      .upsert({ sku: e.product_id, name: e.product_id, period: 'monthly', price_cents: 0, currency: 'USD', active: true });

    const status =
      e.type === 'EXPIRATION' ? 'expired' :
      e.type === 'CANCELLATION' ? 'cancelled' :
      e.type === 'BILLING_ISSUE' ? 'grace' :
      e.type === 'SUBSCRIPTION_PAUSED' ? 'paused' :
      'active';

    const { data: subRows } = await admin.from('subscriptions').upsert(
      {
        user_id: e.app_user_id,
        product_sku: e.product_id,
        status,
        started_at: e.purchased_at_ms ? new Date(e.purchased_at_ms).toISOString() : new Date().toISOString(),
        renews_at: expiresAt,
        expires_at: expiresAt,
        platform,
        platform_transaction_id: e.transaction_id,
      },
      { onConflict: 'platform,platform_transaction_id' as any },
    ).select('id').limit(1);

    // Open a creator-earnings billing period on paid events (initial +
    // renewals + non-renewing purchases). Idempotent on (sub_id, starts_at).
    // Skipped for cancellation/expiration/pause which don't represent new money.
    const isPaidEvent =
      e.type === 'INITIAL_PURCHASE' ||
      e.type === 'RENEWAL' ||
      e.type === 'NON_RENEWING_PURCHASE' ||
      e.type === 'UNCANCELLATION';
    if (isPaidEvent && subRows?.[0]?.id && e.purchased_at_ms && expiresAt) {
      const priceCents = typeof e.price_in_purchased_currency === 'number'
        ? Math.round(e.price_in_purchased_currency * 100)
        : null;
      await admin.rpc('open_subscription_period', {
        p_subscription_id: subRows[0].id,
        p_user_id: e.app_user_id,
        p_product_sku: e.product_id,
        p_starts_at: new Date(e.purchased_at_ms).toISOString(),
        p_ends_at: expiresAt,
        p_price_cents: priceCents,
        p_currency: e.currency ?? 'GBP',
        p_platform_transaction_id: e.transaction_id ?? null,
      });
    }
  }

  // --- Audit log ---
  await admin.from('audit_logs').insert({
    actor_user_id: e.app_user_id,
    actor_role: 'system',
    action: `revenuecat.${e.type.toLowerCase()}`,
    target_type: 'subscription',
    target_id: e.transaction_id ?? e.product_id,
    payload: { ...e },
  });

  // --- Fan out notification events ---
  // Only fire for the user-visible subscription state transitions. Transient
  // things like PRODUCT_CHANGE / SUBSCRIBER_ALIAS / TRANSFER don't need a push.
  if (isVipEvent) {
    const notifPayload = {
      userId: e.app_user_id,
      productId: e.product_id,
      expiresAt,
    };
    if (e.type === 'EXPIRATION') {
      dispatchNotificationEvent('subscription.expired', notifPayload).catch(() => {});
    } else if (e.type === 'BILLING_ISSUE') {
      dispatchNotificationEvent('subscription.payment_failed', notifPayload).catch(() => {});
    }
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
});

const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');
async function dispatchNotificationEvent(event: string, payload: Record<string, unknown>) {
  if (!INTERNAL_SECRET) return;
  const projectRef = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!projectRef) return;
  await fetch(`https://${projectRef}.functions.supabase.co/dispatch-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': INTERNAL_SECRET },
    body: JSON.stringify({ event, payload, triggeredBy: 'revenuecat-webhook' }),
  });
}
