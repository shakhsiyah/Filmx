import { create } from 'zustand';
import * as offline from '@/services/offline';
import * as streaming from '@/services/streaming';
import { Alert } from 'react-native';
import type { Episode } from '@/data/types';
import { useAppStore } from '@/store/useAppStore';

// expo-network is a native module. Loading it via `import` at the top of
// the file crashes the entire downloads screen when the native binary
// isn't linked yet (e.g. right after `expo install` but before the next
// Xcode build). Resolve it lazily via require() so a missing module just
// makes the netcheck fail — the fail-safe path below then blocks the
// download rather than taking down the app.
let Network: typeof import('expo-network') | null = null;
let networkLoadError: string | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Network = require('expo-network');
} catch (e: any) {
  networkLoadError = e?.message ?? 'expo-network not linked';
}

/**
 * Separate store from useAppStore so download-progress updates don't force
 * re-renders of unrelated screens. Each EpisodeRow subscribes with a
 * narrow selector keyed by its own episode id — when progress for episode
 * A ticks, only row A re-renders. The drama detail page stays still.
 */

export type DownloadState = 'idle' | 'downloading' | 'done';

type DownloadsState = {
  // Indexed by episodeId for O(1) lookup by individual rows.
  states: Record<string, DownloadState>;
  progress: Record<string, number>;

  hydrate: () => Promise<void>;
  start: (args: {
    episode: Episode;
    dramaId: string;
    dramaTitle: string;
    dramaPortraitUrl?: string;
    // Full episode list of the drama, in order. When smart downloads is
    // enabled we use this to auto-queue the next undownloaded episode
    // after the current one finishes. Ignored when smart mode is off.
    siblings?: Episode[];
    // When true, chaining to the next sibling happens regardless of the
    // smart downloads preference — used by "Download All Episodes".
    forceChain?: boolean;
  }) => Promise<void>;
  remove: (episodeId: string) => Promise<void>;
  clearAll: () => Promise<void>;
};

export const useDownloadsStore = create<DownloadsState>()((set, get) => ({
  states: {},
  progress: {},

  hydrate: async () => {
    const list = await offline.listDownloads();
    // Merge, don't replace. The drama detail screen calls hydrate() on
    // every focus — if we replaced the whole states map we'd wipe any
    // 'downloading' rows still in flight (the native task survives the
    // navigation, but the UI state would blank out and the spinner would
    // disappear until the download promise resolves).
    set((s) => {
      const nextStates = { ...s.states };
      for (const e of list) nextStates[e.episodeId] = 'done';
      return { states: nextStates };
    });
  },

  start: async ({ episode, dramaId, dramaTitle, dramaPortraitUrl, siblings, forceChain }) => {
    const current = get().states[episode.id];
    if (current === 'downloading') return;
    if (__DEV__) console.log('[downloads] start()', { id: episode.id, n: episode.number });

    // Wi-Fi only guard. If the preference is on and we're on cellular
    // (or unknown / no connection), bail with a friendly alert before
    // touching the network. Fail-safe: if the native netcheck throws
    // (e.g. expo-network not linked yet), we BLOCK rather than allow —
    // otherwise the "Wi-Fi only" toggle silently lies to the user and
    // their cellular data gets eaten.
    const wifiOnly = useAppStore.getState().wifiOnlyDownloads;
    if (__DEV__) console.log('[downloads] wifiOnlyDownloads pref =', wifiOnly);
    if (wifiOnly) {
      let isWifi = false;
      let netErr: string | null = networkLoadError;
      if (Network) {
        try {
          const net = await Network.getNetworkStateAsync();
          if (__DEV__) console.log('[downloads] netstate', net);
          isWifi = net.type === Network.NetworkStateType.WIFI && net.isConnected === true;
        } catch (e: any) {
          netErr = e?.message ?? String(e);
          if (__DEV__) console.warn('[downloads] netcheck failed', netErr);
        }
      }
      if (!isWifi) {
        Alert.alert(
          'Connect to Wi-Fi to download',
          "You've set downloads to Wi-Fi only, so episodes won't save over mobile data. To continue:\n\n• Connect to a Wi-Fi network, or\n• Open Settings → Playback and turn off \"Downloads over Wi-Fi only\".",
        );
        return;
      }
    }

    set((s) => ({ states: { ...s.states, [episode.id]: 'downloading' } }));

    try {
      let url = typeof episode.videoUrl === 'string' ? episode.videoUrl : '';
      if (__DEV__) console.log('[downloads] resolved url step1', { fromEpisode: !!url });
      if (!url) {
        // Race the signing call against a 5s timeout — otherwise a hung
        // Supabase pool connection makes the row spinner stay forever and
        // the UI feels frozen even though downloadEpisode never started.
        const signed = await Promise.race([
          streaming.getSignedEpisodeUrl(episode.id).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
        if (__DEV__) console.log('[downloads] signed url', { got: !!signed, format: signed?.format, head: signed?.url?.slice(0, 80) });
        url = signed?.url ?? '';
      }
      if (!url) throw new Error('no_video_url');

      // Throttled progress → store. onProgress is called by the native
      // DownloadTask at an unspecified rate; we commit to Zustand at
      // most every 500ms so EpisodeRow re-renders at ~2Hz — enough for
      // the % display to feel live without dropping ScrollView gestures.
      let lastTick = 0;
      await offline.downloadEpisode({
        episodeId: episode.id,
        dramaId,
        dramaTitle,
        dramaPortraitUrl,
        episodeNumber: episode.number,
        videoUrl: url,
        episodeAccess: episode.access as any,
        onProgress: (ratio) => {
          const now = Date.now();
          if (now - lastTick < 500 && ratio < 1) return;
          lastTick = now;
          set((s) => ({ progress: { ...s.progress, [episode.id]: ratio } }));
        },
      });
      if (__DEV__) console.log('[downloads] done()', { id: episode.id });
      set((s) => {
        const nextProgress = { ...s.progress };
        delete nextProgress[episode.id];
        return {
          states: { ...s.states, [episode.id]: 'done' },
          progress: nextProgress,
        };
      });

      // Smart downloads: auto-queue the next undownloaded episode. We
      // look past the current episode in the provided siblings list and
      // start the first one that isn't already downloading or done.
      // Fire-and-forget — it starts a new independent download so this
      // call returns to the caller normally.
      if ((useAppStore.getState().smartDownloads || forceChain) && siblings?.length) {
        const nextIdx = siblings.findIndex((e) => e.id === episode.id) + 1;
        const nextEp = siblings.slice(nextIdx).find((e) => {
          const st = get().states[e.id];
          return st !== 'done' && st !== 'downloading';
        });
        if (nextEp) {
          if (__DEV__) console.log('[downloads] smart: queueing next', { id: nextEp.id, n: nextEp.number });
          void get().start({ episode: nextEp, dramaId, dramaTitle, dramaPortraitUrl, siblings, forceChain });
        }
      }
    } catch (e: any) {
      if (__DEV__) console.log('[downloads] FAILED', { id: episode.id, err: e?.message, stack: e?.stack?.slice(0, 200) });
      set((s) => {
        const nextProgress = { ...s.progress };
        delete nextProgress[episode.id];
        return {
          states: { ...s.states, [episode.id]: 'idle' },
          progress: nextProgress,
        };
      });
      const code = e?.message ?? '';
      Alert.alert(
        'Download failed',
        /not_allowed/.test(code)
          ? "You don't have access to this episode. Unlock it first, then try again."
          : 'Could not save this episode. Check your connection and try again.',
      );
    }
  },

  remove: async (episodeId: string) => {
    await offline.deleteDownload(episodeId);
    set((s) => {
      const states = { ...s.states };
      delete states[episodeId];
      return { states };
    });
  },

  clearAll: async () => {
    await offline.clearAllDownloads();
    set({ states: {}, progress: {} });
  },
}));
