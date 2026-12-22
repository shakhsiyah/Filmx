// Mobile → CMS pipe for creator tipping. POSTs to /api/creator-tips which
// records a `pending_payment` row and returns its id. The client then uses
// that id as the IAP applicationUsername (iOS) / obfuscatedAccountId
// (Android) so the store's webhook can settle the matching row.
//
// IAP integration is not wired yet — see docs/creator-tipping.md for the
// plan. Until it is, the row stays `pending_payment` and no money moves.

import { env, isPayloadConfigured } from '@/lib/env';
import { getSession } from '@/services/auth';

export type TipIntent = {
  tipId: string | number;
  amountMinorUnits: number;
  currency: string;
  creatorShareMinorUnits: number;
  platformShareMinorUnits: number;
  clientReferenceId: string;
};

export const submitTipIntent = async (params: {
  dramaId: string;
  amountMinorUnits: number;
  currency?: string;
  message?: string;
  paymentProvider?: 'apple_iap' | 'google_billing' | 'stripe';
}): Promise<TipIntent> => {
  if (!isPayloadConfigured()) throw new Error('App not configured for tipping.');
  const session = await getSession();
  if (!session) throw new Error('Sign in to tip creators.');

  const dramaIdNum = Number(params.dramaId);
  const body = {
    supabaseUserId: session.userId,
    dramaId: Number.isFinite(dramaIdNum) ? dramaIdNum : params.dramaId,
    amountMinorUnits: Math.floor(params.amountMinorUnits),
    currency: params.currency ?? 'gbp',
    message: params.message?.trim() || null,
    paymentProvider: params.paymentProvider,
  };

  const url = `${env.payloadBaseUrl!.replace(/\/$/, '')}/api/creator-tips`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.message || `Tip failed (${res.status}).`);
  }
  return {
    tipId: json.tipId,
    amountMinorUnits: Number(json.amountMinorUnits ?? body.amountMinorUnits),
    currency: json.currency ?? body.currency,
    creatorShareMinorUnits: Number(json.creatorShareMinorUnits ?? 0),
    platformShareMinorUnits: Number(json.platformShareMinorUnits ?? 0),
    clientReferenceId: String(json.clientReferenceId ?? json.tipId ?? ''),
  };
};
