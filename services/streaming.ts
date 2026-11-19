import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock, env } from '@/lib/env';
import { PLACEHOLDER_VIDEO_URI } from '@/data/assets';

export type SignedEpisodeUrl = {
  url: string;
  format: 'hls' | 'mp4';
  expiresInSeconds: number;
  /** Fallback to the raw MP4 if HLS isn't ready yet. */
  fallbackMp4?: string | null;
};

/**
 * Fetches a short-lived signed URL for an episode's HLS master playlist.
 *
 * In mock mode returns the bundled placeholder video so the player can still
 * render without a backend. In live mode it calls the sign-episode-url Edge
 * Function which enforces entitlement server-side — the mobile app never sees
 * the raw R2 URL and never receives one for an episode the user hasn't paid for.
 */
export const getSignedEpisodeUrl = async (episodeId: string): Promise<SignedEpisodeUrl> => {
  if (shouldUseMock()) {
    return { url: PLACEHOLDER_VIDEO_URI, format: 'mp4', expiresInSeconds: 300 };
  }

  const client = getSupabase();
  if (!client) {
    throw new Error('Supabase not configured — cannot fetch signed URL.');
  }

  const { data, error } = await client.functions.invoke<SignedEpisodeUrl>('sign-episode-url', {
    body: { episodeId },
  });
  if (error) throw error;
  if (!data?.url) throw new Error('Signed URL missing from response');
  return data;
};

/**
 * Prefetch (and cache) the signed URL for the NEXT episode so we have it ready
 * when the user swipes up. Signed URLs are short-lived so we don't aggressively
 * hold onto them — just a 2-minute in-memory window.
 */
const prefetchCache = new Map<string, { url: SignedEpisodeUrl; expiresAt: number }>();

export const prefetchEpisodeUrl = async (episodeId: string): Promise<void> => {
  const cached = prefetchCache.get(episodeId);
  if (cached && cached.expiresAt > Date.now()) return;
  try {
    const url = await getSignedEpisodeUrl(episodeId);
    prefetchCache.set(episodeId, {
      url,
      expiresAt: Date.now() + Math.min(url.expiresInSeconds * 1000, 120_000),
    });
  } catch {
    // Prefetch failures are silent — the player will retry on demand.
  }
};

export const getCachedEpisodeUrl = (episodeId: string): SignedEpisodeUrl | null => {
  const cached = prefetchCache.get(episodeId);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    prefetchCache.delete(episodeId);
    return null;
  }
  return cached.url;
};

export const evictCachedEpisodeUrl = (episodeId: string): void => {
  prefetchCache.delete(episodeId);
};
