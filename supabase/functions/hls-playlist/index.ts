// Supabase Edge Function: hls-playlist
//
// Serves a per-request AES-128 HLS master playlist with every segment URL
// AND the key URI rewritten to a short-lived R2 signed URL. The mobile
// player fetches this playlist directly and then streams the encrypted
// segments + key over those signed URLs.
//
// Why this exists:
//   R2 signed URLs sign a single object. The m3u8 produced by ffmpeg
//   contains *relative* segment paths — when the player resolves them
//   against the signed m3u8 URL, the derived segment URLs don't carry
//   the signature and R2 rejects the request.
//
//   The fix is to rewrite the m3u8 server-side, replacing every segment
//   path with its own signed URL, before handing it to the player.
//
// Why the key URL isn't just a Supabase RPC:
//   react-native-video (AVPlayer under the hood) doesn't let us attach
//   Authorization headers to the key fetch. We have to make the key URL
//   itself prove entitlement — a short-lived R2 signed URL does that.
//
// Entry point is a plain GET with a signed token in the query string.
// sign-episode-url mints the token after checking entitlement; this
// function is write-amplifier-free (no DB writes, no Payload calls).
//
// Request: GET /functions/v1/hls-playlist?token=<JWT>
// Response: 200 text/vnd.apple.mpegurl — the rewritten playlist
//           401 if token is invalid/expired, 404 if R2 object missing

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';
import { decode as decodeBase64Url } from 'https://deno.land/std@0.224.0/encoding/base64url.ts';

const HLS_TOKEN_SECRET = Deno.env.get('HLS_TOKEN_SECRET')!;
const R2_ACCOUNT_ID = Deno.env.get('R2_ACCOUNT_ID')!;
const R2_ACCESS_KEY_ID = Deno.env.get('R2_ACCESS_KEY_ID')!;
const R2_SECRET_ACCESS_KEY = Deno.env.get('R2_SECRET_ACCESS_KEY')!;
const R2_BUCKET = Deno.env.get('R2_BUCKET')!;

const SEGMENT_TTL = 600; // 10 min — enough for a continuous play session

serve(async (req) => {
  if (req.method !== 'GET') return new Response('method_not_allowed', { status: 405 });

  const url = new URL(req.url);
  const token = url.searchParams.get('token');
  if (!token) return new Response('missing_token', { status: 401 });

  const payload = await verifyToken(token, HLS_TOKEN_SECRET);
  if (!payload) return new Response('invalid_token', { status: 401 });
  const { k: masterKey, e: exp } = payload;
  if (!masterKey || typeof masterKey !== 'string') return new Response('bad_payload', { status: 401 });
  if (!exp || Date.now() / 1000 > exp) return new Response('expired_token', { status: 401 });

  // Fetch the raw m3u8 from R2 using service creds (admin access).
  const r2 = new AwsClient({
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
  const r2Base = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}`;
  const playlistUrl = `${r2Base}/${masterKey}`;
  const raw = await r2.fetch(playlistUrl, { method: 'GET' });
  if (!raw.ok) return new Response('not_found', { status: 404 });
  let text = await raw.text();

  // Rewrite:
  //   - the placeholder key URI → signed URL for key.key
  //   - each relative segment path (seg001.ts etc) → signed URL
  //
  // Everything in the same directory as the playlist.
  const prefix = masterKey.substring(0, masterKey.lastIndexOf('/'));
  const signRelative = async (filename: string): Promise<string> =>
    await signR2GetUrl(r2, r2Base, `${prefix}/${filename}`, SEGMENT_TTL);

  // Key URI rewrite.
  const keyMatch = text.match(/URI="([^"]+)"/);
  if (keyMatch) {
    const signedKeyUrl = await signRelative('key.key');
    text = text.replace(keyMatch[0], `URI="${signedKeyUrl}"`);
  }

  // Segment path rewrite — any non-comment, non-blank line that isn't
  // already a full URL. HLS spec allows absolute URLs in the playlist,
  // so replacing in place is safe.
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('http')) continue;
    lines[i] = await signRelative(line);
  }

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.apple.mpegurl',
      'Cache-Control': 'private, no-store',
    },
  });
});

async function signR2GetUrl(client: AwsClient, base: string, objectKey: string, ttl: number): Promise<string> {
  const u = new URL(`${base}/${objectKey}`);
  u.searchParams.set('X-Amz-Expires', String(ttl));
  const signed = await client.sign(new Request(u.toString(), { method: 'GET' }), {
    aws: { signQuery: true },
  });
  return signed.url;
}

// HMAC-SHA256 token verification (same shape produced by sign-episode-url).
// Compact format: <payloadBase64Url>.<sigBase64Url>
async function verifyToken(token: string, secret: string): Promise<any | null> {
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const sigBytes = decodeBase64Url(sigB64);
  const ok = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payloadB64));
  if (!ok) return null;
  try {
    const payloadJson = new TextDecoder().decode(decodeBase64Url(payloadB64));
    return JSON.parse(payloadJson);
  } catch { return null; }
}
