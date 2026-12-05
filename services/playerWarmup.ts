/**
 * playerWarmup — called from drama cards / hero / notification taps BEFORE
 * navigating to /player.
 *
 * Shaves 400-1000ms off the "tap-to-first-frame" latency in two stages:
 *
 *   Stage 1 (option 1): content prefetch — fetch drama + episodes + signed
 *     URL in parallel. By the time the player mounts, `content.getDrama`,
 *     `content.listEpisodes`, and `streaming.getSignedEpisodeUrl` all resolve
 *     from cache instead of going over the network.
 *
 *   Stage 2 (option 2 — lever B): decoder warm-up — publish the resolved
 *     URL to a Zustand store that app/_layout.tsx subscribes to. The root
 *     renders a hidden 1x1 <Video> with that URL, which boots an AVPlayer
 *     / ExoPlayer instance and fills the HLS disk cache with the first few
 *     segments. When the player screen mounts its own <Video> for the same
 *     URL, HLSSessionManager (iOS) / SimpleCache (Android) serve from disk,
 *     no re-fetch.
 *
 * All operations are fire-and-forget. The caller invokes this then
 * `router.push` immediately.
 */

import { create } from 'zustand';
import * as content from '@/services/content';
import * as streaming from '@/services/streaming';

// Tiny dedicated store (not a slice of the main app store — this is pure UI
// plumbing, keeps blast radius small). Only the root layout subscribes.
type WarmupStore = {
  url: string | null;
  setUrl: (url: string | null) => void;
};
export const useWarmupStore = create<WarmupStore>((set) => ({
  url: null,
  setUrl: (url) => set({ url }),
}));

/** Stash the URL in the global warm-up slot so the root <Video> can boot. */
function publishWarmupUrl(url: string) {
  // Skip if we're already warming this exact URL — avoids a needless
  // unmount/remount of the root Video, which would restart the decoder.
  if (useWarmupStore.getState().url === url) return;
  useWarmupStore.getState().setUrl(url);
}

export function prepareForPlayback(dramaId: string, episodeId?: string): void {
  if (!dramaId) return;
  // Kick off drama + episodes in parallel. Both services dedupe concurrent
  // calls via their internal caches, so re-calling is cheap.
  void content.getDrama(dramaId).catch(() => {});
  (async () => {
    try {
      const episodes = await content.listEpisodes(dramaId);
      // Identify the episode the player will open on. When the caller
      // specifies episodeId, warm that one; otherwise warm the first.
      const target = episodeId
        ? episodes.find((e) => e.id === episodeId) ?? episodes[0]
        : episodes[0];
      if (!target) return;
      // Warm the next episode's URL too — the first auto-advance after
      // playback completes is otherwise the next source of black-flash.
      const idx = episodes.findIndex((e) => e.id === target.id);
      const next = episodes[idx + 1];
      if (next) streaming.prefetchEpisodeUrl(next.id);

      // Stage 2: decoder warm-up. Resolve the target's URL (if we have
      // permission) and publish it to the global warm-up slot. Skip
      // VIP/coin-locked episodes — fetching their signed URL would 403
      // when the user doesn't own them yet.
      if (typeof target.videoUrl === 'string' && target.videoUrl.length > 0) {
        publishWarmupUrl(target.videoUrl);
      } else if (target.access === 'free') {
        try {
          const signed = await streaming.getSignedEpisodeUrl(target.id);
          publishWarmupUrl(signed.url);
        } catch {
          // Silent — the player's own fetch will produce a real error later.
        }
      }
    } catch {
      // Silent — real failures will surface again in the player's own effect.
    }
  })();
}

/** Clear the global warm-up — call when leaving a screen that's unlikely to
 *  lead to playback. Not strictly required (idle Video is low cost) but
 *  frees the decoder on battery-sensitive flows. */
export function clearPlaybackWarmup(): void {
  useWarmupStore.getState().setUrl(null);
}
