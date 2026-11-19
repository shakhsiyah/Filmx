import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock, env } from '@/lib/env';
import { PLACEHOLDER_VIDEO_URI } from '@/data/assets';

export type SignedEpisodeUrl = {
  url: string;
  format: 'hls' | 'mp4';
  expiresInSeconds: number;
  fallbackMp4?: string | null;
};

// URL cache: keyed by episodeId, holds the URL + expiry timestamp.
const urlCache = new Map<string, { url: SignedEpisodeUrl; expiresAt: number }>();

// In-flight promise deduplication: if two callers request the same episode at
// the same time (e.g. player effect + prefetch), they share one Edge Function
// call rather than triggering two concurrent cold starts.
const inFlight = new Map<string, Promise<SignedEpisodeUrl>>();

// expiresInSeconds <= 0 means a public URL that never expires (the Edge Function
// returns 0 for plain R2/Payload URLs) — keep it for hours instead of treating it
// as already expired. Signed URLs are kept until 30s before they really expire,
// so a URL prefetched while the user watches the previous episode is still
// valid when they swipe to it.
const PUBLIC_URL_CACHE_MS = 6 * 60 * 60 * 1000;
const EXPIRY_MARGIN_MS = 30_000;
const cacheExpiry = (expiresInSeconds: number): number =>
  expiresInSeconds <= 0
    ? Date.now() + PUBLIC_URL_CACHE_MS
    : Date.now() + Math.max(0, expiresInSeconds * 1000 - EXPIRY_MARGIN_MS);

/**
 * Fetch (or return cached) signed URL for an episode.
 * - Returns the cached URL immediately if still valid.
 * - Deduplicates concurrent calls for the same episode.
 * - Caches the result so revisiting an episode never hits the Edge Function again.
 */
export const getSignedEpisodeUrl = async (episodeId: string): Promise<SignedEpisodeUrl> => {
  if (shouldUseMock()) {
    return { url: PLACEHOLDER_VIDEO_URI, format: 'mp4', expiresInSeconds: 300 };
  }

  const client = getSupabase();
  if (!client) throw new Error('Supabase not configured — cannot fetch signed URL.');

  // Fast path: return valid cached URL.
  const cached = urlCache.get(episodeId);
  if (cached && cached.expiresAt > Date.now()) return cached.url;

  // Deduplicate: reuse an in-flight promise rather than making a second cold call.
  const existing = inFlight.get(episodeId);
  if (existing) return existing;

  const promise = (async () => {
    const { data, error } = await client.functions.invoke<SignedEpisodeUrl>('sign-episode-url', {
      body: { episodeId },
    });
    if (error) throw error;
    if (!data?.url) throw new Error('Signed URL missing from response');
    urlCache.set(episodeId, {
      url: data,
      expiresAt: cacheExpiry(data.expiresInSeconds),
    });
    return data;
  })();

  inFlight.set(episodeId, promise);
  // Use explicit then/catch to clean up inFlight without creating an unhandled
  // derived promise (promise.finally() re-rejects, leaving no catch handler).
  promise.then(
    () => { inFlight.delete(episodeId); },
    () => { inFlight.delete(episodeId); },
  );
  return promise;
};

/**
 * Fire-and-forget prefetch. Calling this for nearby episodes means the URL is
 * in-cache (or in-flight) before the user swipes to them.
 */
export const prefetchEpisodeUrl = (episodeId: string): void => {
  const cached = urlCache.get(episodeId);
  if (cached && cached.expiresAt > Date.now()) return; // already warm
  if (inFlight.has(episodeId)) return; // fetch already in progress
  getSignedEpisodeUrl(episodeId).catch(() => {/* silent */});
};

export const getCachedEpisodeUrl = (episodeId: string): SignedEpisodeUrl | null => {
  const cached = urlCache.get(episodeId);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    urlCache.delete(episodeId);
    return null;
  }
  return cached.url;
};

export const evictCachedEpisodeUrl = (episodeId: string): void => {
  urlCache.delete(episodeId);
  inFlight.delete(episodeId);
};
