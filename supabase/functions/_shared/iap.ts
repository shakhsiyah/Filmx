// Shared IAP receipt verification for validate-iap.
//
// Two stores:
//   - Apple: /verifyReceipt legacy endpoint (simpler than StoreKit 2 for now).
//     Production first; falls back to sandbox on status 21007.
//   - Google: Play Developer API `purchases.products.get` and
//     `purchases.subscriptions.get`. Uses a service-account JWT to mint an
//     OAuth2 access token.
//
// Deno runtime — all crypto via SubtleCrypto.

// deno-lint-ignore-file no-explicit-any

export type VerifiedPurchase = {
  ok: true;
  // Store's own transaction / order id (the id of the purchase itself, not the sub).
  transactionId: string;
  // For subscriptions: unix-ms boundaries of the current paid cycle.
  periodStart?: number;
  periodEnd?: number;
  // Raw response for auditing.
  detail: unknown;
};

export type VerifyFailure = { ok: false; code: string; detail?: unknown };

// ============================================================================
// Apple
// ============================================================================

const APPLE_PROD = 'https://buy.itunes.apple.com/verifyReceipt';
const APPLE_SANDBOX = 'https://sandbox.itunes.apple.com/verifyReceipt';

export async function verifyAppleReceipt(args: {
  receipt: string;             // base64-encoded whole-app receipt
  sharedSecret: string;        // from App Store Connect (required for subscriptions)
  isSubscription: boolean;
  expectedProductId: string;
}): Promise<VerifiedPurchase | VerifyFailure> {
  const body = {
    'receipt-data': args.receipt,
    password: args.sharedSecret,
    'exclude-old-transactions': true,
  };
  let res = await postJson(APPLE_PROD, body);
  // 21007 = sandbox receipt sent to production → retry sandbox
  if (res?.status === 21007) {
    res = await postJson(APPLE_SANDBOX, body);
  }
  if (!res || res.status !== 0) {
    return { ok: false, code: `apple_status_${res?.status ?? 'unknown'}`, detail: res };
  }

  // Find the matching transaction for the expected product.
  const latest: any[] = Array.isArray(res.latest_receipt_info)
    ? res.latest_receipt_info
    : Array.isArray(res.receipt?.in_app)
    ? res.receipt.in_app
    : [];
  const tx = latest
    .filter((t) => String(t.product_id) === args.expectedProductId)
    // Most recent first.
    .sort((a, b) => Number(b.purchase_date_ms ?? 0) - Number(a.purchase_date_ms ?? 0))[0];

  if (!tx) {
    return { ok: false, code: 'apple_sku_not_in_receipt', detail: res };
  }

  // For non-renewing: cancellation_date disqualifies. For subscriptions:
  // expires_date_ms gives the current cycle end.
  if (tx.cancellation_date) {
    return { ok: false, code: 'apple_cancelled', detail: tx };
  }

  return {
    ok: true,
    transactionId: String(tx.transaction_id),
    periodStart: args.isSubscription ? Number(tx.purchase_date_ms) : undefined,
    periodEnd: args.isSubscription ? Number(tx.expires_date_ms) : undefined,
    detail: tx,
  };
}

// ============================================================================
// Google Play Developer API
// ============================================================================

export async function verifyGoogleReceipt(args: {
  serviceAccountJson: string;  // raw JSON string of a GCP service account
  packageName: string;
  productSku: string;
  purchaseToken: string;
  isSubscription: boolean;
}): Promise<VerifiedPurchase | VerifyFailure> {
  const sa = tryParseJson(args.serviceAccountJson);
  if (!sa?.client_email || !sa?.private_key) {
    return { ok: false, code: 'google_service_account_invalid' };
  }
  const accessToken = await mintGoogleAccessToken(sa);
  if (!accessToken) return { ok: false, code: 'google_token_mint_failed' };

  const kind = args.isSubscription ? 'subscriptions' : 'products';
  const url =
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/` +
    `${encodeURIComponent(args.packageName)}/purchases/${kind}/` +
    `${encodeURIComponent(args.productSku)}/tokens/${encodeURIComponent(args.purchaseToken)}`;

  const r = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    return { ok: false, code: `google_http_${r.status}`, detail: body };
  }

  if (args.isSubscription) {
    // paymentState: 0 pending, 1 received, 2 trial, 3 pending deferred upgrade
    if (body.paymentState !== 1 && body.paymentState !== 2) {
      return { ok: false, code: 'google_payment_not_received', detail: body };
    }
    return {
      ok: true,
      transactionId: String(body.orderId ?? args.purchaseToken),
      periodStart: Number(body.startTimeMillis ?? Date.now()),
      periodEnd: Number(body.expiryTimeMillis ?? Date.now()),
      detail: body,
    };
  }

  // One-shot purchase (coin pack). purchaseState: 0 purchased, 1 cancelled, 2 pending
  if (body.purchaseState !== 0) {
    return { ok: false, code: 'google_purchase_not_complete', detail: body };
  }
  return {
    ok: true,
    transactionId: String(body.orderId ?? args.purchaseToken),
    detail: body,
  };
}

// ============================================================================
// Helpers
// ============================================================================

async function postJson(url: string, body: unknown): Promise<any> {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await r.json();
  } catch {
    return null;
  }
}

function tryParseJson(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

async function mintGoogleAccessToken(sa: {
  client_email: string;
  private_key: string;
}): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const b64url = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };

  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claim))}`;
  const key = await importPkcs8RsaKey(sa.private_key);
  if (!key) return null;

  const sig = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    key,
    new TextEncoder().encode(signingInput),
  );
  const jwt = `${signingInput}.${b64url(new Uint8Array(sig))}`;

  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }).toString(),
  });
  if (!r.ok) return null;
  const j = await r.json();
  return (j?.access_token as string) ?? null;
}

async function importPkcs8RsaKey(pem: string): Promise<CryptoKey | null> {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return await crypto.subtle.importKey(
      'pkcs8',
      bytes,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  } catch {
    return null;
  }
}
