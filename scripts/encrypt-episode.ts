#!/usr/bin/env bun
/**
 * encrypt-episode.ts — Phase 2 Step 5 encoder pipeline.
 *
 * Takes a source MP4, transcodes it into AES-128 encrypted HLS, uploads
 * the whole bundle (playlist + segments + key) to R2, then patches the
 * matching Episode in Payload with the `hlsMasterKey` so the mobile
 * client starts serving the encrypted stream.
 *
 * Why run this locally (for now):
 *   - Keeps the first encryption rollout infra-free. No worker, no queue.
 *   - Lets you verify the ffmpeg output on your machine before trusting
 *     an automated pipeline.
 *   - Graduates cleanly to a Fly.io / Mux / Cloudflare Stream worker
 *     later — the output contract (same R2 paths, same key URL scheme)
 *     stays the same.
 *
 * Prerequisites:
 *   - ffmpeg on PATH (brew install ffmpeg)
 *   - openssl on PATH (macOS ships with it)
 *   - .env entries: PAYLOAD_URL, PAYLOAD_API_TOKEN,
 *     R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 *
 * Usage:
 *   bun scripts/encrypt-episode.ts <input.mp4> <episode-id-in-payload>
 *
 * R2 layout produced per episode:
 *   videos/encrypted/<episodeId>/index.m3u8
 *   videos/encrypted/<episodeId>/seg001.ts, seg002.ts, ...
 *   videos/encrypted/<episodeId>/key.key   (raw 16 bytes — fetched over
 *                                           signed URL baked into m3u8)
 */

/* eslint-disable no-console */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { AwsClient } from 'aws4fetch';

const PAYLOAD_URL = process.env.PAYLOAD_URL ?? process.env.EXPO_PUBLIC_PAYLOAD_URL;
const PAYLOAD_API_TOKEN = process.env.PAYLOAD_API_TOKEN;
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET = process.env.R2_BUCKET;

function fail(msg: string): never {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

function requireEnv(name: string, val: string | undefined): string {
  if (!val) fail(`${name} is not set in environment`);
  return val!;
}

function run(cmd: string, args: string[], cwd?: string): void {
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd });
  if (res.status !== 0) fail(`${cmd} exited with ${res.status}`);
}

async function main() {
  const [inputPath, episodeId] = process.argv.slice(2);
  if (!inputPath || !episodeId) {
    console.error('Usage: bun scripts/encrypt-episode.ts <input.mp4> <episodeId>');
    process.exit(2);
  }
  if (!existsSync(inputPath)) fail(`Input file not found: ${inputPath}`);

  requireEnv('PAYLOAD_URL', PAYLOAD_URL);
  requireEnv('PAYLOAD_API_TOKEN', PAYLOAD_API_TOKEN);
  requireEnv('R2_ACCOUNT_ID', R2_ACCOUNT_ID);
  requireEnv('R2_ACCESS_KEY_ID', R2_ACCESS_KEY_ID);
  requireEnv('R2_SECRET_ACCESS_KEY', R2_SECRET_ACCESS_KEY);
  requireEnv('R2_BUCKET', R2_BUCKET);

  const workDir = join(tmpdir(), `filmx-encrypt-${episodeId}-${Date.now()}`);
  mkdirSync(workDir, { recursive: true });
  console.log(`→ workdir: ${workDir}`);

  try {
    // ---- 1. Generate a random 16-byte AES-128 key + IV --------------
    // The IV is embedded in the playlist; the key is uploaded separately
    // and referenced by URI. The key.info file is ffmpeg's way of
    // telling the encoder which URI to embed and where to read the key.
    const keyPath = join(workDir, 'key.key');
    const keyInfoPath = join(workDir, 'key.info');
    run('openssl', ['rand', '-out', keyPath, '16']);

    // The URI we write into the playlist is a placeholder. The real,
    // short-lived signed URL is injected by the hls-playlist edge
    // function on the serving side.
    const keyPlaceholderUri = `__KEY_PLACEHOLDER__`;
    writeFileSync(keyInfoPath, `${keyPlaceholderUri}\n${keyPath}\n`);

    // ---- 2. Transcode + segment + encrypt with ffmpeg ---------------
    console.log('→ ffmpeg transcoding + encrypting (this can take a while)...');
    run('ffmpeg', [
      '-y',
      '-i', inputPath,
      '-codec:v', 'libx264',
      '-codec:a', 'aac',
      '-hls_time', '6',
      '-hls_list_size', '0',
      '-hls_segment_type', 'mpegts',
      '-hls_key_info_file', keyInfoPath,
      '-hls_segment_filename', join(workDir, 'seg%03d.ts'),
      '-f', 'hls',
      join(workDir, 'index.m3u8'),
    ]);

    // ---- 3. Upload every artefact to R2 -----------------------------
    const prefix = `videos/encrypted/${episodeId}`;
    const r2 = new AwsClient({
      accessKeyId: R2_ACCESS_KEY_ID!,
      secretAccessKey: R2_SECRET_ACCESS_KEY!,
      service: 's3',
      region: 'auto',
    });
    const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}`;

    const files = readdirSync(workDir).filter((f) => f !== 'key.info');
    for (const file of files) {
      const body = readFileSync(join(workDir, file));
      const contentType =
        file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl'
        : file.endsWith('.ts') ? 'video/mp2t'
        : file.endsWith('.key') ? 'application/octet-stream'
        : 'application/octet-stream';
      const url = `${endpoint}/${prefix}/${file}`;
      const req = new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body,
      });
      const signed = await r2.sign(req);
      const res = await fetch(signed);
      if (!res.ok) fail(`R2 PUT failed for ${file}: ${res.status} ${await res.text()}`);
      console.log(`  ↑ ${file} (${body.length.toLocaleString()} bytes)`);
    }

    // ---- 4. Patch Payload Episode with hlsMasterKey -----------------
    const hlsMasterKey = `${prefix}/index.m3u8`;
    const patchUrl = `${PAYLOAD_URL!.replace(/\/$/, '')}/api/episodes/${encodeURIComponent(episodeId)}`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `users API-Key ${PAYLOAD_API_TOKEN}`,
      },
      body: JSON.stringify({ hlsMasterKey }),
    });
    if (!patchRes.ok) {
      fail(`Payload PATCH failed: ${patchRes.status} ${await patchRes.text()}`);
    }

    console.log(`✓ Done. Episode ${episodeId} now streams from ${hlsMasterKey}`);
    console.log(`  Mobile client will pick up the HLS URL on next sign-episode-url call.`);
  } finally {
    // Always clean up the workdir — it contains the raw key material.
    try { rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
