import { create } from 'zustand';
import * as offline from '@/services/offline';
import * as streaming from '@/services/streaming';
import { Alert } from 'react-native';
import type { Episode } from '@/data/types';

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
  }) => Promise<void>;
  remove: (episodeId: string) => Promise<void>;
  clearAll: () => Promise<void>;
};

export const useDownloadsStore = create<DownloadsState>()((set, get) => ({
  states: {},
  progress: {},

  hydrate: async () => {
    const list = await offline.listDownloads();
    const states: Record<string, DownloadState> = {};
    for (const e of list) states[e.episodeId] = 'done';
    set({ states, progress: {} });
  },

  start: async ({ episode, dramaId, dramaTitle }) => {
    const current = get().states[episode.id];
    if (current === 'downloading') return;
    if (__DEV__) console.log('[downloads] start()', { id: episode.id, n: episode.number });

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

      // No onProgress: native FileSystem fires chunk-level callbacks across
      // the RN bridge that saturate the JS thread with batched invocations
      // — even an empty handler is enough to drop ScrollView gesture frames
      // on the drama detail page. Since the UI shows only an indeterminate
      // spinner (no %), there's nothing to render from progress anyway.
      await offline.downloadEpisode({
        episodeId: episode.id,
        dramaId,
        dramaTitle,
        episodeNumber: episode.number,
        videoUrl: url,
        episodeAccess: episode.access as any,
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
