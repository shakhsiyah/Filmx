// Supabase Edge Function: sign-episode-url
//
// Verifies the caller is entitled to watch a specific episode and returns a
// short-lived signed URL to the HLS master playlist on Cloudflare R2.
//
// Entitlement rules (in order):
//   1. User must be authenticated.
//   2. Episode must exist and be published.
//   3. One of the following must hold:
//      a. Episode.access = 'free'
//      b. Episode.access = 'vip' AND profile.is_vip = true (and not expired)
//      c. Episode.access = 'coins' AND an episode_unlocks row exists for the user
//
// Returns 403 for any failure. Never leaks which specific rule failed.
//
// Deploy:  supabase functions deploy sign-episode-url
// Invoke:  POST /functions/v1/sign-episode-url  { episodeId: string }
//          with the user's JWT in Authorization

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!; // https://cms.filmx.example

const R2_ACCOUNT_ID = Deno.env.get('R2_ACCOUNT_ID')!;
const R2_ACCESS_KEY_ID = Deno.env.get('R2_ACCESS_KEY_ID')!;
const R2_SECRET_ACCESS_KEY = Deno.env.get('R2_SECRET_ACCESS_KEY')!;
const R2_BUCKET = Deno.env.get('R2_BUCKET')!;

// HMAC secret shared with the hls-playlist edge function. Tokens are
// short-lived (5 min) so a rotation only invalidates in-flight requests.
const HLS_TOKEN_SECRET = Deno.env.get('HLS_TOKEN_SECRET') ?? '';
const HLS_PLAYLIST_URL = `${SUPABASE_URL}/functions/v1/hls-playlist`;
const HLS_TOKEN_TTL = 300;

// 5-minute signed URLs are enough for an HLS session to start; the player
// then streams segments which are signed individually (or served over a
// signed cookie, depending on your CDN setup).
const URL_TTL_SECONDS = 300;

type SignRequest = { episodeId: string };

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

  // ---- 1. Authenticate user via JWT --------------------------------
  const authHeader = req.headers.get('Authorization') ?? '';
  const userSupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes } = await userSupabase.auth.getUser();
  const user = userRes?.user;
  if (!user) return json({ error: 'unauthorized' }, 401, cors);

  // ---- 2. Parse + validate input -----------------------------------
  let body: SignRequest;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400, cors); }
  if (!body?.episodeId || typeof body.episodeId !== 'string') {
    return json({ error: 'invalid_episodeId' }, 400, cors);
  }

  // ---- 3. Fetch episode metadata from Payload ----------------------
  const ep = await fetchEpisode(body.episodeId);
  if (!ep || ep.status !== 'published') return json({ error: 'forbidden' }, 403, cors);

  // ---- 4. Entitlement check ----------------------------------------
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const entitled = await isEntitled(admin, user.id, ep);
  if (!entitled) return json({ error: 'forbidden' }, 403, cors);

  // ---- 5. Sign the R2 object URL -----------------------------------
  // Priority:
  //   1. hlsMasterKey — set by the video-processing pipeline once HLS is packaged.
  //   2. videos/{filename} — the raw upload path Payload uses for the `videos` collection.
  //   3. Fall back to unsigned episode.videoUrl if the video object carries a full URL
  //      (happens when NEXT_PUBLIC_R2_PUBLIC_URL is configured and the file is public).
  const videoObj = ep.video && typeof ep.video === 'object' ? ep.video : null;

  // Only sign HLS master playlists — their key is explicit and set by the
  // processing pipeline. Plain MP4s are stored under videos/{uuid}/{filename}
  // by the clientUploads plugin; constructing the key from filename alone
  // would produce the wrong path, so we fall through to return the public URL.
  let objectKey: string | null = null;
  if (ep.hlsMasterKey) {
    objectKey = ep.hlsMasterKey;
  }

  if (!objectKey) {
    // No signable key — return the public URL directly (no R2 signing needed).
    // ep.videoUrl is set by the CMS beforeChange hook when a video is attached.
    const publicUrl = videoObj?.url ?? ep.videoUrl ?? null;
    if (!publicUrl) return json({ error: 'no_video' }, 404, cors);
    return json(
      { url: publicUrl, expiresInSeconds: 0, format: 'mp4', episodeId: ep.id, fallbackMp4: null },
      200,
      cors,
    );
  }

  // HLS → return a token-protected URL to the hls-playlist rewriter.
  // Direct R2 signed URLs don't work for HLS because the relative segment
  // paths in the playlist lose the signature when the player resolves
  // them, so R2 rejects segment fetches with 403.
  if (objectKey.endsWith('.m3u8')) {
    if (!HLS_TOKEN_SECRET) {
      return json({ error: 'hls_not_configured' }, 500, cors);
    }
    const token = await mintHlsToken(objectKey, HLS_TOKEN_TTL, HLS_TOKEN_SECRET);
    const proxyUrl = `${HLS_PLAYLIST_URL}?token=${encodeURIComponent(token)}`;
    return json(
      {
        url: proxyUrl,
        expiresInSeconds: HLS_TOKEN_TTL,
        format: 'hls',
        episodeId: ep.id,
        fallbackMp4: null,
      },
      200,
      cors,
    );
  }

  // Non-HLS (plain MP4) → direct R2 signed URL as before.
  const signedUrl = await signR2GetUrl(objectKey, URL_TTL_SECONDS);

  return json(
    {
      url: signedUrl,
      expiresInSeconds: URL_TTL_SECONDS,
      format: 'mp4',
      episodeId: ep.id,
      fallbackMp4: null,
    },
    200,
    cors,
  );
});

// HMAC-SHA256 mint. Format: base64url(payloadJson).base64url(signature).
// The hls-playlist function verifies this with the same secret.
async function mintHlsToken(masterKey: string, ttl: number, secret: string): Promise<string> {
  const payload = { k: masterKey, e: Math.floor(Date.now() / 1000) + ttl };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// --- Helpers --------------------------------------------------------

type PayloadEpisode = {
  id: string;
  status: string;
  access: 'free' | 'coins' | 'vip';
  drama: string | { id: string };
  video?: string | { id: string; url?: string; filename?: string };
  videoUrl?: string; // R2 public URL stored by the CMS beforeChange hook
  hlsMasterKey?: string; // populated by the processing pipeline once HLS is ready
};

async function fetchEpisode(episodeId: string): Promise<PayloadEpisode | null> {
  // depth=1 so ep.video resolves to the full video document (filename + url),
  // which is needed to build the R2 object key for signing.
  const res = await fetch(`${PAYLOAD_API_URL}/api/episodes/${encodeURIComponent(episodeId)}?depth=1`);
  if (!res.ok) return null;
  return (await res.json()) as PayloadEpisode;
}

async function isEntitled(
  admin: ReturnType<typeof createClient>,
  userId: string,
  ep: PayloadEpisode,
): Promise<boolean> {
  if (ep.access === 'free') return true;

  if (ep.access === 'vip') {
    const { data } = await admin
      .from('profiles')
      .select('is_vip, vip_expires_at')
      .eq('id', userId)
      .maybeSingle();
    if (!data?.is_vip) return false;
    if (data.vip_expires_at && new Date(data.vip_expires_at) < new Date()) return false;
    return true;
  }

  if (ep.access === 'coins') {
    const { data } = await admin
      .from('episode_unlocks')
      .select('id')
      .eq('user_id', userId)
      .eq('episode_id', ep.id)
      .maybeSingle();
    if (data) return true;
    // VIPs can watch coin-locked episodes too.
    const { data: profile } = await admin
      .from('profiles')
      .select('is_vip, vip_expires_at')
      .eq('id', userId)
      .maybeSingle();
    if (profile?.is_vip && (!profile.vip_expires_at || new Date(profile.vip_expires_at) > new Date())) {
      return true;
    }
    return false;
  }

  return false;
}

// R2 is S3-compatible. aws4fetch does SigV4 pre-signing in Deno.
async function signR2GetUrl(objectKey: string, ttlSeconds: number): Promise<string> {
  const client = new AwsClient({
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
  const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}/${objectKey}`;
  const url = new URL(endpoint);
  url.searchParams.set('X-Amz-Expires', String(ttlSeconds));
  const signed = await client.sign(new Request(url.toString(), { method: 'GET' }), {
    aws: { signQuery: true },
  });
  return signed.url;
}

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
