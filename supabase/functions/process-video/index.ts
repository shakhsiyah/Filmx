// Supabase Edge Function: process-video
//
// Orchestrates video processing. Edge Functions run on Deno Deploy and cannot
// run FFmpeg themselves — this function:
//
//   1. On POST { episodeId, sourceKey } → inserts a row into video_jobs and
//      kicks off an external encoder (Cloudflare Stream / Mux / a self-hosted
//      Fly.io FFmpeg worker). Returns the job id.
//
//   2. On POST /callback (status webhook from the encoder) → updates
//      video_jobs.progress / status / hls_master_key, and when completed,
//      PATCHes the Payload episode with the HLS master key.
//
// The actual encoder integration is left as a TODO — fill in callExternalEncoder.
//
// Deploy: supabase functions deploy process-video

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;
const PAYLOAD_API_TOKEN = Deno.env.get('PAYLOAD_API_TOKEN')!;   // Users API key for a service account
const ENCODER_WEBHOOK_SECRET = Deno.env.get('ENCODER_WEBHOOK_SECRET');

type EnqueueBody = { episodeId: string; dramaId?: string; sourceKey: string; sourceBytes?: number };
type CallbackBody = {
  jobId: string;
  status: 'processing' | 'packaging' | 'uploading' | 'completed' | 'failed';
  progress?: number;
  hlsMasterKey?: string;
  thumbnailSpriteKey?: string;
  errorMessage?: string;
};

serve(async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.split('/').pop();

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  if (req.method === 'POST' && !path?.includes('callback')) {
    // --- Enqueue ---
    let body: EnqueueBody;
    try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
    if (!body?.episodeId || !body?.sourceKey) return json({ error: 'episodeId + sourceKey required' }, 400);

    const { data: job, error } = await admin
      .from('video_jobs')
      .insert({
        episode_id: body.episodeId,
        drama_id: body.dramaId,
        source_key: body.sourceKey,
        source_bytes: body.sourceBytes,
        status: 'queued',
      })
      .select('id')
      .single();
    if (error) return json({ error: error.message }, 500);

    // Kick off the encoder. In production this is non-blocking and the encoder
    // calls back when progress changes.
    await callExternalEncoder(job.id, body);

    return json({ jobId: job.id, status: 'queued' });
  }

  if (req.method === 'POST' && path === 'callback') {
    // --- Encoder → us ---
    // Fail closed: without the shared secret an attacker could POST a
    // completion callback and swap the HLS master key written back to Payload.
    if (!ENCODER_WEBHOOK_SECRET || req.headers.get('x-encoder-secret') !== ENCODER_WEBHOOK_SECRET) {
      return new Response('forbidden', { status: 403 });
    }
    let body: CallbackBody;
    try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
    if (!body?.jobId || !body?.status) return json({ error: 'jobId + status required' }, 400);

    const { data: job, error: findErr } = await admin
      .from('video_jobs')
      .select('*')
      .eq('id', body.jobId)
      .maybeSingle();
    if (findErr || !job) return json({ error: 'job_not_found' }, 404);

    const update: Record<string, any> = {
      status: body.status,
      progress: body.progress ?? job.progress,
      hls_master_key: body.hlsMasterKey ?? job.hls_master_key,
      thumbnail_sprite_key: body.thumbnailSpriteKey ?? job.thumbnail_sprite_key,
      last_error: body.errorMessage ?? null,
    };
    if (body.status === 'processing' && !job.started_at) update.started_at = new Date().toISOString();
    if (body.status === 'completed' || body.status === 'failed') update.completed_at = new Date().toISOString();

    await admin.from('video_jobs').update(update).eq('id', body.jobId);

    // When done, write the HLS master key back to the Payload episode so the
    // sign-episode-url function can find it.
    if (body.status === 'completed' && body.hlsMasterKey) {
      await patchPayloadEpisode(job.episode_id, { hlsMasterKey: body.hlsMasterKey });
    }

    return json({ ok: true });
  }

  return new Response('method_not_allowed', { status: 405 });
});

/** Stub — replace with real encoder integration (Cloudflare Stream / Mux / Fly worker). */
async function callExternalEncoder(jobId: string, body: EnqueueBody): Promise<void> {
  // Example for a self-hosted Fly.io worker that pulls from R2 + pushes back:
  //
  // await fetch(`${Deno.env.get('ENCODER_URL')}/jobs`, {
  //   method: 'POST',
  //   headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${Deno.env.get('ENCODER_TOKEN')}` },
  //   body: JSON.stringify({
  //     jobId,
  //     sourceKey: body.sourceKey,
  //     callbackUrl: `${SUPABASE_URL}/functions/v1/process-video/callback`,
  //     outputs: [
  //       { rendition: '360p',  width: 640,  bitrate: '600k' },
  //       { rendition: '480p',  width: 854,  bitrate: '1200k' },
  //       { rendition: '720p',  width: 1280, bitrate: '2500k' },
  //       { rendition: '1080p', width: 1920, bitrate: '5000k' },
  //     ],
  //   }),
  // });
  console.log('TODO encoder enqueue', jobId, body.sourceKey);
}

async function patchPayloadEpisode(episodeId: string, patch: Record<string, unknown>): Promise<void> {
  if (!PAYLOAD_API_URL || !PAYLOAD_API_TOKEN) return;
  await fetch(`${PAYLOAD_API_URL}/api/episodes/${encodeURIComponent(episodeId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `users API-Key ${PAYLOAD_API_TOKEN}`,
    },
    body: JSON.stringify(patch),
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
