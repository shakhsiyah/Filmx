import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MOCK_USER,
  MY_LIST_FAVORITES,
  MY_WATCHLIST,
  UNLOCKED_DRAMAS,
  PURCHASED_EPISODES,
} from '@/data';
import { User } from '@/data/types';
import * as viewing from '@/services/viewing';
import * as monetisation from '@/services/monetisation';
import * as auth from '@/services/auth';
import * as userService from '@/services/user';
import * as rewards from '@/services/rewards';
import { shouldUseMock } from '@/lib/env';

type WatchProgressEntry = {
  dramaId: string;
  episodeNumber: number;
  progress: number; // 0-1 ratio
  ts: string; // ISO timestamp — used to sort and deduplicate
  completed: boolean;
};

type AppState = {
  user: User;
  authed: boolean;
  onboardingComplete: boolean;

  // Playback preferences — mirrored from public.user_preferences on hydrate,
  // written back on toggle. Player reads these synchronously so `onEnd`
  // doesn't need to await a round-trip.
  autoplayNext: boolean;
  setAutoplayNext: (v: boolean) => Promise<void>;

  // Theme choice. Mirrored to public.user_preferences.theme_mode so the
  // selection follows the account across devices.
  themeMode: 'dark' | 'light' | 'system';
  setThemeMode: (m: 'dark' | 'light' | 'system') => Promise<void>;

  // Download-over-cellular guard. Device-local (not DB-synced) because it's
  // a per-network preference — the user's Wi-Fi at home vs. their mobile
  // data allowance is a device thing, not an account thing.
  wifiOnlyDownloads: boolean;
  setWifiOnlyDownloads: (v: boolean) => void;

  // Netflix-style smart downloads. When on:
  //   - finishing a downloaded episode (≥90% watched) auto-deletes it
  //   - starting a download auto-queues the next unwatched episode
  // Device-local like wifiOnlyDownloads — a storage/data-consumption pref.
  smartDownloads: boolean;
  setSmartDownloads: (v: boolean) => void;

  favorites: string[]; // drama ids (My List tab)
  watchlist: string[]; // drama ids (My List tab)
  likedEpisodes: string[]; // episode ids — TikTok-style per-video like
  savedEpisodes: string[]; // episode ids — TikTok-style per-video save/bookmark
  unlockedDramas: string[]; // drama ids (VIP-unlocked / trial)
  unlockedEpisodes: string[]; // episode ids
  adFreeEpisodes: string[]; // episode ids where user paid to remove ads

  // In-memory watch progress cache, keyed by episodeId.
  // Updated synchronously by the player so the home screen reflects new progress
  // immediately without waiting for the Supabase write to complete.
  watchProgressMap: Record<string, WatchProgressEntry>;

  // Actions
  login: () => void;
  logout: () => Promise<void>;
  completeOnboarding: () => void;

  /** Replace local state with values fetched from services. Called once at app boot. */
  hydrateFromServices: (userId: string) => Promise<void>;

  /** Record a watch-progress update locally (home screen reads this; Supabase write is async). */
  cacheWatchProgress: (episodeId: string, dramaId: string, episodeNumber: number, progressSeconds: number, durationSeconds: number, ts?: string) => void;

  toggleFavorite: (dramaId: string) => Promise<void>;
  toggleWatchlist: (dramaId: string) => Promise<void>;
  toggleLikeEpisode: (episodeId: string) => Promise<void>;
  toggleSaveEpisode: (episodeId: string, dramaId: string) => Promise<void>;

  spendCoins: (amount: number) => boolean;
  addCoins: (amount: number) => void;
  unlockEpisode: (dramaId: string, episodeId: string, coinCost: number, mode?: 'content' | 'ad_removal') => Promise<void>;
  activateVip: () => void;
};

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
  user: { ...MOCK_USER, coins: 0 },
  authed: true, // start authed for UI-only review; splash/onboarding/login still reachable
  onboardingComplete: true,

  // Seed from mock arrays only in mock mode — otherwise the real-mode session
  // would inherit mock drama/episode IDs and incorrectly show Like/Save/unlocks
  // as active for any real content whose ID happens to collide with the mock list.
  // In real mode these are populated by hydrateFromServices from Supabase.
  favorites: shouldUseMock() ? [...MY_LIST_FAVORITES] : [],
  watchlist: shouldUseMock() ? [...MY_WATCHLIST] : [],
  likedEpisodes: [],
  savedEpisodes: [],
  unlockedDramas: shouldUseMock() ? [...UNLOCKED_DRAMAS] : [],
  unlockedEpisodes: shouldUseMock() ? [...PURCHASED_EPISODES] : [],
  adFreeEpisodes: [],
  watchProgressMap: {},
  autoplayNext: true,

  setAutoplayNext: async (v) => {
    set({ autoplayNext: v });
    if (shouldUseMock()) return;
    const session = await auth.getSession();
    if (!session) return;
    try {
      await userService.updatePreferences(session.userId, { autoplay_next: v });
    } catch (e) {
      if (__DEV__) console.warn('setAutoplayNext persist failed', e);
      // Rollback if the write fails so the UI stays truthful.
      set({ autoplayNext: !v });
    }
  },

  themeMode: 'system',

  wifiOnlyDownloads: false,
  setWifiOnlyDownloads: (v) => set({ wifiOnlyDownloads: v }),

  smartDownloads: false,
  setSmartDownloads: (v) => set({ smartDownloads: v }),

  setThemeMode: async (m) => {
    const prev = get().themeMode;
    set({ themeMode: m });
    if (shouldUseMock()) return;
    const session = await auth.getSession();
    if (!session) return;
    try {
      await userService.updatePreferences(session.userId, { theme_mode: m });
    } catch (e) {
      if (__DEV__) console.warn('setThemeMode persist failed', e);
      set({ themeMode: prev });
    }
  },

  login: () => set({ authed: true }),
  logout: async () => {
    // Clear the Supabase session FIRST — otherwise the SecureStore token
    // survives the reload and getSession() restores it on next cold start,
    // which the auth listener then flips back to authed:true.
    try { await auth.signOut(); } catch (e) { console.error('[auth] signOut failed', e); }
    // Wipe downloaded episodes — they were encrypted-at-rest via sandbox
    // only; without the owning user's session they shouldn't linger.
    try {
      const offline = await import('@/services/offline');
      await offline.clearAllDownloads();
    } catch (e) { console.warn('[auth] clearAllDownloads failed', e); }
    // Drop hydrated per-user state so the next account doesn't briefly see
    // the previous user's favorites/watchlist/unlocks after sign-in.
    set({
      authed: false,
      favorites: [],
      watchlist: [],
      likedEpisodes: [],
      savedEpisodes: [],
      unlockedDramas: [],
      unlockedEpisodes: [],
      adFreeEpisodes: [],
      watchProgressMap: {},
      user: { ...MOCK_USER, coins: 0 },
    });
  },
  completeOnboarding: () => set({ onboardingComplete: true }),

  cacheWatchProgress: (episodeId, dramaId, episodeNumber, progressSeconds, durationSeconds, ts) => {
    if (durationSeconds <= 0) return;
    const progress = progressSeconds / durationSeconds;
    const completed = progressSeconds >= durationSeconds - 5;
    const finalTs = ts ?? new Date().toISOString();
    set((s) => {
      const existing = s.watchProgressMap[episodeId];
      // Don't overwrite a more recent local entry with older Supabase data
      if (existing && existing.ts > finalTs) return s;
      return {
        watchProgressMap: {
          ...s.watchProgressMap,
          [episodeId]: { dramaId, episodeNumber, progress, ts: finalTs, completed },
        },
      };
    });
    // Smart downloads: auto-delete a downloaded episode as soon as it's
    // been watched end-to-end. Dynamic require avoids a circular import
    // (useDownloadsStore already imports from this file for the Wi-Fi
    // preference). Fire-and-forget; failure is silent.
    if (completed && get().smartDownloads) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require('@/store/useDownloadsStore');
        const ds = mod.useDownloadsStore?.getState?.();
        if (ds && ds.states[episodeId] === 'done') {
          ds.remove(episodeId).catch(() => {});
        }
      } catch {}
    }
  },

  hydrateFromServices: async (userId) => {
    if (shouldUseMock()) return;
    // Fire-and-forget: write the device's current IANA timezone to
    // profiles.timezone so the server-side notification scheduler can
    // deliver "9:30pm bedtime" in the user's own local clock instead of
    // UTC. Failure is swallowed — next launch tries again.
    userService.syncTimezone(userId).catch(() => {});
    try {
      const [
        favorites, watchlist, likedEpisodes, savedRows, unlockedEpisodes,
        adFreeEpisodes,
        wallet, continueRows, profile, stats, checkIn, prefs,
      ] = await Promise.all([
        viewing.listFavorites(userId),
        viewing.listWatchlist(userId),
        viewing.listLikedEpisodes(userId),
        viewing.listSavedEpisodes(userId),
        monetisation.listUnlockedEpisodes(userId),
        monetisation.listAdFreeEpisodes(userId),
        monetisation.getWallet(userId),
        viewing.listContinueWatching(userId, 50),
        userService.getProfile(userId),
        userService.getViewingStats(userId),
        rewards.getDailyCheckInStatus().catch(() => null),
        userService.getPreferences(userId).catch(() => null),
      ]);
      const savedEpisodes = savedRows.map((r) => r.episode_id);
      const progressMap: Record<string, WatchProgressEntry> = {};
      for (const row of continueRows) {
        if (row.duration_seconds > 0) {
          progressMap[row.episode_id] = {
            dramaId: row.drama_id,
            episodeNumber: row.episode_number,
            progress: row.progress_seconds / row.duration_seconds,
            ts: row.last_watched_at,
            completed: row.completed,
          };
        }
      }
      set((s) => ({
        favorites,
        watchlist,
        likedEpisodes,
        savedEpisodes,
        unlockedEpisodes,
        adFreeEpisodes,
        autoplayNext: prefs?.autoplay_next ?? s.autoplayNext,
        themeMode: prefs?.theme_mode ?? s.themeMode,
        user: {
          ...s.user,
          coins: wallet?.balance ?? 0,
          // Only overwrite with real values when present; keeps the mock
          // fallback visible for brand-new accounts with no profile row yet.
          name: profile?.display_name || s.user.name,
          avatarUrl: profile?.avatar_url || s.user.avatarUrl,
          memberSince: profile?.created_at || s.user.memberSince,
          vipStatus: profile?.is_vip ? 'active' : (profile ? 'none' : s.user.vipStatus),
          vipExpiry: profile?.vip_expires_at ?? s.user.vipExpiry,
          // Profile tab Dramas/Episodes/Day-streak cards. Previously frozen
          // at MOCK_USER values (42/318/6) for every real user.
          totalDramasWatched: stats.dramasCompleted,
          totalEpisodesWatched: stats.episodesWatched,
          streakDays: checkIn?.streak ?? 0,
        },
        watchProgressMap: { ...s.watchProgressMap, ...progressMap },
      }));
    } catch (err) {
      // Don't crash the app on hydration failure — mock defaults stay in place.
      if (__DEV__) console.warn('hydrateFromServices failed', err);
    }
  },

  // Optimistic: flip local state immediately, sync through the service in the
  // background. If the service call fails, roll back.
  toggleFavorite: async (dramaId) => {
    const prev = get().favorites;
    const nowFaved = !prev.includes(dramaId);
    set({ favorites: nowFaved ? [dramaId, ...prev] : prev.filter((x) => x !== dramaId) });
    try {
      if (nowFaved) await viewing.likeDrama(dramaId);
      else await viewing.unlikeDrama(dramaId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[toggleFavorite] failed:', msg, err);
      // Keep optimistic update if unauthenticated — like persists for the session.
      if (msg !== 'not_authenticated') {
        set({ favorites: prev });
      }
    }
  },

  toggleWatchlist: async (dramaId) => {
    const prev = get().watchlist;
    const nowOn = !prev.includes(dramaId);
    set({ watchlist: nowOn ? [dramaId, ...prev] : prev.filter((x) => x !== dramaId) });
    try {
      if (nowOn) await viewing.addToWatchlist(dramaId);
      else await viewing.removeFromWatchlist(dramaId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[toggleWatchlist] failed:', msg, err);
      if (msg !== 'not_authenticated') {
        set({ watchlist: prev });
      }
    }
  },

  // Per-episode like — syncs to Supabase likes table with target_type='episode'.
  toggleLikeEpisode: async (episodeId) => {
    const prev = get().likedEpisodes;
    const nowLiked = !prev.includes(episodeId);
    set({ likedEpisodes: nowLiked ? [episodeId, ...prev] : prev.filter((x) => x !== episodeId) });
    try {
      if (nowLiked) await viewing.likeEpisode(episodeId);
      else await viewing.unlikeEpisode(episodeId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[toggleLikeEpisode] failed:', msg, err);
      if (msg !== 'not_authenticated') {
        set({ likedEpisodes: prev });
      }
    }
  },

  // Per-episode save — syncs to Supabase episode_bookmarks table. dramaId is
  // stored alongside so the My List tab can group/filter bookmarks by drama.
  toggleSaveEpisode: async (episodeId, dramaId) => {
    const prev = get().savedEpisodes;
    const nowSaved = !prev.includes(episodeId);
    set({ savedEpisodes: nowSaved ? [episodeId, ...prev] : prev.filter((x) => x !== episodeId) });
    try {
      if (nowSaved) await viewing.saveEpisode(episodeId, dramaId);
      else await viewing.unsaveEpisode(episodeId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[toggleSaveEpisode] failed:', msg, err);
      if (msg !== 'not_authenticated') {
        set({ savedEpisodes: prev });
      }
    }
  },

  spendCoins: (amount) => {
    const s = get();
    if (s.user.coins < amount) return false;
    set({ user: { ...s.user, coins: s.user.coins - amount } });
    return true;
  },

  addCoins: (amount) => {
    const s = get();
    set({ user: { ...s.user, coins: s.user.coins + amount } });
  },

  unlockEpisode: async (dramaId, episodeId, coinCost, mode = 'content') => {
    const s = get();
    // Idempotency: content unlock and ad-removal each check their own list.
    // (A user can own content but not ad-removal on the same episode, so
    // these are tracked independently.)
    if (mode === 'content' && s.unlockedEpisodes.includes(episodeId)) return;
    if (mode === 'ad_removal' && s.adFreeEpisodes.includes(episodeId)) return;

    // Optimistic update — snappy UI. Append to whichever list matches the
    // mode; the other list stays untouched.
    set({
      user: { ...s.user, coins: s.user.coins - coinCost },
      unlockedEpisodes: mode === 'content'
        ? [...s.unlockedEpisodes, episodeId]
        : s.unlockedEpisodes,
      adFreeEpisodes: mode === 'ad_removal'
        ? [...s.adFreeEpisodes, episodeId]
        : s.adFreeEpisodes,
    });

    try {
      // expectedCost is informational only — the Edge Function determines the
      // real price from Payload server-side (prevents price spoofing).
      const result = await monetisation.unlockEpisodeWithCoins({ dramaId, episodeId, expectedCost: coinCost, mode });
      // Adjust local balance for any server-side price difference (e.g. drama
      // default overrides the episode coinPrice shown in the UI).
      const actualCharged = result.chargedCoins ?? coinCost;
      if (actualCharged !== coinCost) {
        set((curr) => ({ user: { ...curr.user, coins: curr.user.coins + (coinCost - actualCharged) } }));
      }
    } catch (err) {
      // Roll back on failure (insufficient_coins, network, etc.)
      set({
        user: { ...s.user, coins: s.user.coins },
        unlockedEpisodes: s.unlockedEpisodes,
        adFreeEpisodes: s.adFreeEpisodes,
      });
      const msg = err instanceof Error ? err.message : 'unlock_failed';
      console.error('[unlockEpisode] failed:', msg);
      throw new Error(msg);
    }
  },

  activateVip: () =>
    set((s) => ({
      user: {
        ...s.user,
        vipStatus: 'active',
        vipExpiry: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    })),
    }),
    {
      name: 'filmx-watch-progress',
      storage: createJSONStorage(() => AsyncStorage),
      // Only persist watch progress — likes and saves come back from Supabase on
      // hydrate, so they don't need to be written to AsyncStorage.
      partialize: (state) => ({
        watchProgressMap: state.watchProgressMap,
        wifiOnlyDownloads: state.wifiOnlyDownloads,
        smartDownloads: state.smartDownloads,
      }),
    },
  )
);
