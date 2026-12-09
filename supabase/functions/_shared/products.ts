// SKU → product resolver.
//
// Coin packs live in Payload (`coin-packages` collection).
// Subscription SKUs live in Supabase (`subscription_products` table).
// We check coins first because the mobile app sends identical shape for both.

// deno-lint-ignore-file no-explicit-any

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

export type CoinProduct = {
  kind: 'coin';
  sku: string;
  priceCents: number;
  currency: string;
  coins: number;         // base coins + bonus coins
};

export type SubscriptionProduct = {
  kind: 'subscription';
  sku: string;
  priceCents: number;
  currency: string;
  period: 'weekly' | 'monthly' | 'yearly' | 'lifetime';
};

const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL');

export async function resolveProduct(
  sku: string,
  admin: SupabaseClient,
): Promise<CoinProduct | SubscriptionProduct | null> {
  // 1. Coin packs — Payload REST (unauthed read is allowed on this collection).
  if (PAYLOAD_API_URL) {
    try {
      const url = `${PAYLOAD_API_URL}/api/coin-packages?where[sku][equals]=${encodeURIComponent(sku)}&limit=1&depth=0`;
      const r = await fetch(url);
      if (r.ok) {
        const data = await r.json();
        const doc = data?.docs?.[0];
        if (doc && typeof doc.priceCents === 'number' && typeof doc.coins === 'number') {
          return {
            kind: 'coin',
            sku,
            priceCents: Number(doc.priceCents),
            currency: String(doc.currency ?? 'GBP'),
            coins: Number(doc.coins) + Number(doc.bonusCoins ?? 0),
          };
        }
      }
    } catch {
      // Fall through to subscription lookup.
    }
  }

  // 2. Subscription products — Supabase mirror.
  const { data, error } = await admin
    .from('subscription_products')
    .select('sku, price_cents, currency, period, active')
    .eq('sku', sku)
    .maybeSingle();
  if (!error && data && data.active !== false) {
    return {
      kind: 'subscription',
      sku: String(data.sku),
      priceCents: Number(data.price_cents),
      currency: String(data.currency),
      period: data.period as SubscriptionProduct['period'],
    };
  }

  return null;
}

// Period length in milliseconds. Used when the store doesn't return
// expires_at (shouldn't happen for subs, but defensive).
export function periodMs(period: SubscriptionProduct['period']): number {
  switch (period) {
    case 'weekly': return 7 * 24 * 3600 * 1000;
    case 'monthly': return 30 * 24 * 3600 * 1000;
    case 'yearly': return 365 * 24 * 3600 * 1000;
    case 'lifetime': return 100 * 365 * 24 * 3600 * 1000;
  }
}
