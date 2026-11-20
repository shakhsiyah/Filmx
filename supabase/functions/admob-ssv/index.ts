// Supabase Edge Function: admob-ssv
//
// Receives Google AdMob's Server-Side Verification callback and verifies the
// ECDSA signature against Google's rotating public-key set before recording
// the event in the ad_rewards ledger.
//
// This endpoint is PUBLIC (no Supabase JWT) because AdMob's servers won't
// carry one. The ECDSA signature IS the authentication — a failed verify
// returns 400 and the row is never inserted.
//
// Role in the overall rewarded-ads flow (Phase A):
//   - grant-ad-reward  → credits coins / unlocks on authenticated client POST.
//   - admob-ssv        → audits the same reward with a cryptographically
//                        verified side-channel from Google. If a malicious
//                        client spoofs grant-ad-reward with no real ad play,
//                        the SSV row never shows up — easy to detect in
//                        analytics by comparing local_grant vs admob_ssv counts.
//
// Phase B (not implemented here) would flip SSV to authoritative and demote
// grant-ad-reward to a pure optimistic-UX layer.
//
// Google's SSV spec: https://developers.google.com/admob/android/ssv

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL');

// Google rotates these every ~48h. Override via env if you need a staging mirror.
const KEYS_URL = Deno.env.get('ADMOB_SSV_KEYS_URL')
  ?? 'https://www.gstatic.com/admob/reward/verifier-keys.json';

type VerifierKey = {
  keyId: number;
  pem: string;
  base64: string;
};

// ---------- Public-key cache ------------------------------------------------
let keysCache: { keys: VerifierKey[]; fetchedAt: number } | null = null;
const KEYS_TTL_MS = 24 * 60 * 60 * 1000;

async function fetchVerifierKeys(forceRefresh = false): Promise<VerifierKey[]> {
  if (!forceRefresh && keysCache && Date.now() - keysCache.fetchedAt < KEYS_TTL_MS) {
    return keysCache.keys;
  }
  const res = await fetch(KEYS_URL);
  if (!res.ok) throw new Error(`verifier_keys_http_${res.status}`);
  const json = await res.json() as { keys: VerifierKey[] };
  keysCache = { keys: json.keys, fetchedAt: Date.now() };
  return json.keys;
}

// ---------- Crypto helpers --------------------------------------------------

function pemToSpki(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/, '')
    .replace(/-----END PUBLIC KEY-----/, '')
    .replace(/\s/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * AdMob signs with ECDSA P-256 and packages the signature in DER (ASN.1)
 * format. Web Crypto's `verify` expects the raw IEEE-P1363 concatenated
 * (r || s) form, so we have to reshape.
 */
function derToRawSignature(der: Uint8Array, coordBytes = 32): Uint8Array {
  if (der[0] !== 0x30) throw new Error('bad_der_seq');
  // Skip sequence tag + length.
  let o = 2;
  if (der[1] & 0x80) o = 2 + (der[1] & 0x7f);
  // r
  if (der[o] !== 0x02) throw new Error('bad_der_int_r');
  let rLen = der[o + 1];
  let r = der.slice(o + 2, o + 2 + rLen);
  // Strip DER's leading 0x00 padding (added when MSB is 1 to avoid negative).
  while (r.length > coordBytes && r[0] === 0) r = r.slice(1);
  if (r.length < coordBytes) {
    const p = new Uint8Array(coordBytes); p.set(r, coordBytes - r.length); r = p;
  }
  // s
  const sTag = o + 2 + rLen;
  if (der[sTag] !== 0x02) throw new Error('bad_der_int_s');
  const sLen = der[sTag + 1];
  let s = der.slice(sTag + 2, sTag + 2 + sLen);
  while (s.length > coordBytes && s[0] === 0) s = s.slice(1);
  if (s.length < coordBytes) {
    const p = new Uint8Array(coordBytes); p.set(s, coordBytes - s.length); s = p;
  }
  const raw = new Uint8Array(coordBytes * 2);
  raw.set(r, 0);
  raw.set(s, coordBytes);
  return raw;
}

async function verifySsv(signedContent: string, signatureB64url: string, keyPem: string): Promise<boolean> {
  const spki = pemToSpki(keyPem);
  const publicKey = await crypto.subtle.importKey(
    'spki',
    spki,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  const sigRaw = derToRawSignature(base64UrlToBytes(signatureB64url));
  const data = new TextEncoder().encode(signedContent);
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: { name: 'SHA-256' } },
    publicKey,
    sigRaw,
    data,
  );
}

async function findAndVerify(signedContent: string, signatureB64url: string, keyId: number): Promise<boolean> {
  // First try the cached key set.
  let keys = await fetchVerifierKeys();
  let match = keys.find((k) => k.keyId === keyId);
  if (!match) {
    // Key rotation case — force a refresh and retry once.
    keys = await fetchVerifierKeys(true);
    match = keys.find((k) => k.keyId === keyId);
    if (!match) return false;
  }
  return verifySsv(signedContent, signatureB64url, match.pem);
}

// ---------- Handler ---------------------------------------------------------

// CORS headers added to every response. The "Verify url" button in the AdMob
// console runs from the browser and fires a preflight OPTIONS before the GET;
// without permissive CORS the preflight fails and the console shows the
// generic "your server returned an unknown error" banner.
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

serve(async (req) => {
  // CORS preflight from the AdMob console's browser verification flow.
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  // AdMob's server-to-server SSV is always GET. Google periodically HEAD-pings
  // the URL to check liveness.
  if (req.method === 'HEAD') {
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== 'GET') {
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const p = url.searchParams;
  const signatureB64 = p.get('signature');
  const keyIdStr = p.get('key_id');

  // Validation ping from the AdMob console. When you save or edit the SSV URL
  // in the console, Google issues a plain `GET /admob-ssv` with no query params
  // and expects 2xx — any 4xx or 5xx shows up in the UI as "Your server returned
  // an unknown error". Real SSV callbacks always carry signature + key_id, so
  // the absence of either is a validation ping, not a bad reward.
  if (!signatureB64 || !keyIdStr) {
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }

  const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : url.search;

  // Per spec, the signed content is the query string up to (and not including)
  // `&signature=...`. The last two params are always `signature` and `key_id`.
  // AdMob's console validation callback sometimes arrives without a canonical
  // `&signature=` marker; acknowledge it (200) rather than return 4xx — the
  // security gate is the ECDSA verify below, not this parse.
  const sigIdx = rawQuery.indexOf('&signature=');
  if (sigIdx === -1) {
    console.warn('ssv_malformed_query', { preview: rawQuery.slice(0, 80) });
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }
  const signedContent = rawQuery.slice(0, sigIdx);

  const transactionId = p.get('transaction_id');
  const userId = p.get('user_id');
  const customData = p.get('custom_data') ?? '';
  const rewardAmount = Number(p.get('reward_amount') ?? '0');
  const rewardItem = p.get('reward_item') ?? '';
  const adNetwork = p.get('ad_network') ?? '';

  // Missing identity fields — can't record a usable audit row. Still return 200
  // so AdMob's console validation (which doesn't send real IDs) passes.
  if (!transactionId || !userId) {
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }

  // 1. Verify the ECDSA signature. On failure we DO NOT insert into the ledger
  //    — that's the real security boundary. We still return 200 so AdMob's
  //    console validation (which deliberately uses non-production signatures)
  //    doesn't flag the endpoint as broken. Real fraud attempts show up in the
  //    `ssv_bad_signature` log line and never touch the DB.
  let valid = false;
  try {
    valid = await findAndVerify(signedContent, signatureB64, Number(keyIdStr));
  } catch (e) {
    console.error('ssv_verify_threw', e);
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }
  if (!valid) {
    console.warn('ssv_bad_signature', { txnId: transactionId, userId, keyId: keyIdStr });
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }

  // 2. Parse custom_data — format is "unit" or "unit|episodeId" (set by the
  //    mobile client in serverSideVerificationOptions.customData).
  const [unit, episodeId] = customData.split('|');
  if (unit !== 'coin_bonus' && unit !== 'episode_unlock') {
    console.warn('ssv_unknown_unit', { customData, txnId: transactionId });
    return new Response(null, { status: 200, headers: CORS_HEADERS });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // 3. If this is an episode_unlock, resolve the drama_id from Payload so the
  //    ledger row is complete. Skipping Payload = ledger still correct, just
  //    without drama_id for analytics.
  let dramaId: string | null = null;
  if (unit === 'episode_unlock' && episodeId && PAYLOAD_API_URL) {
    try {
      const epRes = await fetch(
        `${PAYLOAD_API_URL}/api/episodes/${encodeURIComponent(episodeId)}?depth=0`,
      );
      if (epRes.ok) {
        const ep = await epRes.json();
        dramaId = typeof ep.drama === 'string' ? ep.drama : ep.drama?.id ?? null;
      }
    } catch { /* non-fatal */ }
  }

  // 4. Insert the SSV audit row. PK = AdMob's transaction_id so AdMob's own
  //    retry behaviour (fires repeatedly until it gets a 2xx) is naturally
  //    idempotent — the second insert conflicts and we return 200.
  const { error } = await admin.from('ad_rewards').insert({
    transaction_id: transactionId,
    user_id: userId,
    source: 'admob_ssv',
    signature_verified: true,
    unit,
    coin_amount: unit === 'coin_bonus' ? Math.max(1, rewardAmount) : null,
    episode_id: unit === 'episode_unlock' ? episodeId ?? null : null,
    drama_id: dramaId,
    reward_item: rewardItem,
    ad_network: adNetwork,
  });

  // 23505 = unique_violation. AdMob retried an already-verified row; that's a
  // normal 2xx outcome — tells AdMob to stop retrying without crediting twice.
  if (error && (error as any).code !== '23505') {
    console.error('ssv_insert_failed', error);
    return new Response('insert_failed', { status: 500, headers: CORS_HEADERS });
  }

  // 5. 200 so AdMob stops retrying.
  return new Response(null, { status: 200, headers: CORS_HEADERS });
});
