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
import * as profilesService from '@/services/profiles';
import type { Profile } from '@/services/profiles';
import { getDeviceId } from '@/services/offline-sync';
import { getRevenueCatVip } from '@/services/purchases';
import { shouldUseMock } from '@/lib/env';

type WatchProgressEntry = {
  dramaId: string;
  episodeNumber: number;
  progress: number; // 0-1 ratio
  progressSeconds: number;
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

  // Netflix-style multi-profile picker. profiles is the full list owned by
  // the current Supabase account; activeProfileId is the one currently
  // "signed in". activeProfileId is persisted to AsyncStorage so a warm
  // launch skips the picker. Phase 1 only — Phase 2 scopes viewing data
  // (favorites, watchlist, progress) to activeProfileId.
  profiles: Profile[];
  activeProfileId: string | null;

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

  /** Load the per-profile viewing lists (favorites, watchlist, likes, saves)
   *  for the given profile. Called whenever the active profile changes so
   *  switching accounts in the picker instantly shows the right data. */
  hydrateProfileData: (profileId: string) => Promise<void>;

  /** Record a watch-progress update locally (home screen reads this; Supabase write is async). */
  cacheWatchProgress: (episodeId: string, dramaId: string, episodeNumber: number, progressSeconds: number, durationSeconds: number, ts?: string) => void;

  toggleFavorite: (
    dramaId: string,
    meta?: { title: string; posterUrl?: string },
  ) => Promise<void>;
  toggleWatchlist: (dramaId: string) => Promise<void>;
  toggleLikeEpisode: (episodeId: string) => Promise<void>;
  toggleSaveEpisode: (episodeId: string, dramaId: string) => Promise<void>;

  spendCoins: (amount: number) => boolean;
  addCoins: (amount: number) => void;
  unlockEpisode: (dramaId: string, episodeId: string, coinCost: number, mode?: 'content' | 'ad_removal') => Promise<void>;
  activateVip: () => void;
  /** VIP state from RevenueCat (purchase, restore, renewal, expiry). */
  setVipFromStore: (active: boolean, expiresAt: string | null) => void;

  // Profile actions. hydrateProfiles loads the list from Supabase and
  // auto-creates a 'Default' profile if the account has none (so existing
  // users aren't stranded on an empty picker). setActiveProfile persists
  // the choice to AsyncStorage.
  hydrateProfiles: (userId: string) => Promise<void>;
  setActiveProfile: (profileId: string) => void;
  createProfile: (args: { name: string; avatarKey: string; avatarUrl?: string | null; isKids: boolean }) => Promise<Profile>;
  updateProfile: (args: { id: string; name?: string; avatarKey?: string; avatarUrl?: string | null; isKids?: boolean }) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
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
  profiles: [],
  activeProfileId: null,
  watchProgressMap: {},
  autoplayNext: true,

  setAutoplayNext: async (v) => {
    set({ autoplayNext: v });
    if (shouldUseMock()) return;
    const activeId = get().activeProfileId;
    if (!activeId) return;
    try {
      await userService.updatePreferences(activeId, { autoplay_next: v });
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
    const activeId = get().activeProfileId;
    if (!activeId) return;
    try {
      await userService.updatePreferences(activeId, { theme_mode: m });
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
    // Wipe the home-screen widget's App Group / SharedPreferences so the
    // next account doesn't see this user's Continue Watching / My List.
    try {
      const widgetStore = await import('@/services/sharedWidgetStore');
      await widgetStore.clearWidgetStore();
    } catch {}
    // Reset offline user scope to anonymous — the index is per-user so a
    // different account logging in won't see this user's download list.
    try {
      const offlineMod = await import('@/services/offline');
      offlineMod.setCurrentUser('anonymous');
    } catch {}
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
      profiles: [],
      activeProfileId: null,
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
          [episodeId]: { dramaId, episodeNumber, progress, progressSeconds, ts: finalTs, completed },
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
    // Scope the offline index to this user so their downloads survive
    // logout/login — the same files on disk, a different index pointer.
    try {
      const offlineMod = await import('@/services/offline');
      offlineMod.setCurrentUser(userId);
    } catch {}
    // Fire-and-forget: write the device's current IANA timezone to
    // profiles.timezone so the server-side notification scheduler can
    // deliver "9:30pm bedtime" in the user's own local clock instead of
    // UTC. Failure is swallowed — next launch tries again.
    userService.syncTimezone(userId).catch(() => {});
    try {
      // Account-wide (shared across profiles) data only. Per-profile viewing
      // lists live in hydrateProfileData — called from setActiveProfile.
      const [
        unlockedEpisodes, adFreeEpisodes,
        wallet, profile, stats, checkIn,
      ] = await Promise.all([
        monetisation.listUnlockedEpisodes(userId),
        monetisation.listAdFreeEpisodes(userId),
        monetisation.getWallet(userId),
        userService.getProfile(userId),
        userService.getViewingStats(userId),
        rewards.getDailyCheckInStatus().catch(() => null),
      ]);
      set((s) => ({
        unlockedEpisodes,
        adFreeEpisodes,
        user: {
          ...s.user,
          coins: wallet?.balance ?? 0,
          // Only overwrite with real values when present; keeps the mock
          // fallback visible for brand-new accounts with no profile row yet.
          name: profile?.display_name || s.user.name,
          avatarUrl: profile?.avatar_url || s.user.avatarUrl,
          memberSince: profile?.created_at || s.user.memberSince,
          // RevenueCat's entitlement counts too: right after a purchase the
          // webhook may not have set profiles.is_vip yet, and a refresh must
          // not flip a paying user back to non-VIP.
          vipStatus: profile?.is_vip || getRevenueCatVip()?.active
            ? 'active'
            : (profile ? 'none' : s.user.vipStatus),
          vipExpiry: profile?.vip_expires_at ?? getRevenueCatVip()?.expiresAt ?? s.user.vipExpiry,
          // Profile tab Dramas/Episodes/Day-streak cards. Previously frozen
          // at MOCK_USER values (42/318/6) for every real user.
          totalDramasWatched: stats.dramasCompleted,
          totalEpisodesWatched: stats.episodesWatched,
          streakDays: checkIn?.streak ?? 0,
        },
      }));

      // Warm-launch path: if the user has a previously-selected profile
      // persisted, also pull its viewing lists + prefs + progress now so
      // Home / My List render populated instead of empty-then-populated.
      const activeId = get().activeProfileId;
      if (activeId) await get().hydrateProfileData(activeId);
    } catch (err) {
      // Don't crash the app on hydration failure — mock defaults stay in place.
      if (__DEV__) console.warn('hydrateFromServices failed', err);
    }
  },

  hydrateProfileData: async (profileId) => {
    if (shouldUseMock()) return;
    try {
      const [favorites, watchlist, likedEpisodes, savedRows, continueRows, prefs] = await Promise.all([
        viewing.listFavorites(profileId),
        viewing.listWatchlist(profileId),
        viewing.listLikedEpisodes(profileId),
        viewing.listSavedEpisodes(profileId),
        viewing.listContinueWatching(profileId, 50),
        userService.getPreferences(profileId).catch(() => null),
      ]);
      const progressMap: Record<string, WatchProgressEntry> = {};
      for (const row of continueRows) {
        if (row.duration_seconds > 0) {
          progressMap[row.episode_id] = {
            dramaId: row.drama_id,
            episodeNumber: row.episode_number,
            progress: row.progress_seconds / row.duration_seconds,
            progressSeconds: row.progress_seconds,
            ts: row.last_watched_at,
            completed: row.completed,
          };
        }
      }
      set((s) => {
        // Merge Supabase rows into existing local map (newer ts wins). A
        // plain replace would drop any local-only progress recorded before
        // the user picked a profile — the player skips Supabase writes in
        // that window, so local is the only source of truth for those
        // episodes. Keeping both avoids silent data loss across reloads.
        const merged: Record<string, WatchProgressEntry> = { ...s.watchProgressMap };
        for (const [episodeId, entry] of Object.entries(progressMap)) {
          const existing = merged[episodeId];
          if (!existing || existing.ts < entry.ts) merged[episodeId] = entry;
        }
        return {
          favorites,
          watchlist,
          likedEpisodes,
          savedEpisodes: savedRows.map((r) => r.episode_id),
          autoplayNext: prefs?.autoplay_next ?? s.autoplayNext,
          themeMode: prefs?.theme_mode ?? s.themeMode,
          watchProgressMap: merged,
        };
      });

      // Sync top 4 favourites to the iOS/Android home-screen widget. The
      // favourites array is just IDs — resolve each to a full drama so we
      // can push title + posterUrl across the native bridge. Pushed in
      // reverse order so setMyListTop's prepend semantics end up with
      // favourites[0] at index 0. Fire-and-forget: a failure here must
      // never block viewing-list hydration.
      void (async () => {
        try {
          const top = favorites.slice(0, 4);
          if (top.length === 0) return;
          const widgetStore = await import('@/services/sharedWidgetStore');
          const content = await import('@/services/content');
          const dramas = await Promise.all(top.map((id) => content.getDrama(id).catch(() => null)));
          // Reverse so the newest (favourites[0]) lands at the top after
          // successive prepends by setMyListTop.
          for (const d of dramas.slice().reverse()) {
            if (!d) continue;
            widgetStore.setMyListTop({
              dramaId: d.id,
              title: d.title,
              posterUrl: d.portraitUrl || d.posterUrl,
            });
          }
        } catch (err) {
          if (__DEV__) console.warn('[widgetStore] favourites sync failed', err);
        }
      })();
    } catch (err) {
      if (__DEV__) console.warn('hydrateProfileData failed', err);
    }
  },

  // Optimistic: flip local state immediately, sync through the service in the
  // background. If the service call fails, roll back. All four toggle actions
  // require an active profile — without one we fall back to an optimistic
  // local update so the UI stays responsive even before the picker completes.
  toggleFavorite: async (dramaId, meta) => {
    const s = get();
    const prev = s.favorites;
    const nowFaved = !prev.includes(dramaId);
    set({ favorites: nowFaved ? [dramaId, ...prev] : prev.filter((x) => x !== dramaId) });

    // Sync the iOS My List widget. Only possible when the caller provided
    // drama metadata (title / poster) — the favorites array itself is just
    // IDs, so we can't recover it on restart without a separate cache.
    // Lazy import to avoid pulling the native module into unrelated code
    // paths (and to keep this store SSR-safe on web). Remove-by-id works
    // without `meta` since we only need the drama ID; add-by-top needs the
    // title + poster so we can only do it when the caller supplied meta.
    import('@/services/sharedWidgetStore').then((widgetStore) => {
      if (nowFaved && meta) {
        widgetStore.setMyListTop({ dramaId, title: meta.title, posterUrl: meta.posterUrl });
      } else if (!nowFaved) {
        widgetStore.removeFromMyList(dramaId);
      }
    });

    if (!s.activeProfileId) return;
    try {
      if (nowFaved) await viewing.likeDrama(dramaId, s.activeProfileId);
      else await viewing.unlikeDrama(dramaId, s.activeProfileId);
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
    const s = get();
    const prev = s.watchlist;
    const nowOn = !prev.includes(dramaId);
    set({ watchlist: nowOn ? [dramaId, ...prev] : prev.filter((x) => x !== dramaId) });
    if (!s.activeProfileId) return;
    try {
      if (nowOn) await viewing.addToWatchlist(dramaId, s.activeProfileId);
      else await viewing.removeFromWatchlist(dramaId, s.activeProfileId);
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
    const s = get();
    const prev = s.likedEpisodes;
    const nowLiked = !prev.includes(episodeId);
    set({ likedEpisodes: nowLiked ? [episodeId, ...prev] : prev.filter((x) => x !== episodeId) });
    if (!s.activeProfileId) return;
    try {
      if (nowLiked) await viewing.likeEpisode(episodeId, s.activeProfileId);
      else await viewing.unlikeEpisode(episodeId, s.activeProfileId);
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
    const s = get();
    const prev = s.savedEpisodes;
    const nowSaved = !prev.includes(episodeId);
    set({ savedEpisodes: nowSaved ? [episodeId, ...prev] : prev.filter((x) => x !== episodeId) });
    if (!s.activeProfileId) {
      if (__DEV__) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('react-native').Alert.alert('Save not persisting', 'No active profile — the bookmark only lives in local state and will disappear on refresh. Open the profile picker and select a profile.');
      }
      return;
    }
    try {
      if (nowSaved) await viewing.saveEpisode(episodeId, dramaId, s.activeProfileId);
      else await viewing.unsaveEpisode(episodeId, s.activeProfileId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[toggleSaveEpisode] failed:', msg, err);
      if (__DEV__) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('react-native').Alert.alert('Save failed', msg);
      }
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

  setVipFromStore: (active, expiresAt) =>
    set((s) => ({
      user: {
        ...s.user,
        vipStatus: active ? 'active' : 'none',
        vipExpiry: expiresAt ?? undefined,
      },
    })),

  activateVip: () =>
    set((s) => ({
      user: {
        ...s.user,
        vipStatus: 'active',
        vipExpiry: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    })),

  hydrateProfiles: async (userId) => {
    let profiles = await profilesService.listProfiles(userId);
    // First-login bootstrap: every account must have at least one profile
    // or the picker screen would be empty. Seed the name and avatar from
    // the OAuth provider (Google/Apple) when available so social sign-ins
    // land on a profile that already looks like them.
    if (profiles.length === 0) {
      const identity = await auth.getProviderIdentity().catch(() => ({ name: null, avatarUrl: null }));
      const created = await profilesService.createProfile({
        userId,
        name: identity.name ?? 'You',
        avatarKey: 'default',
        avatarUrl: identity.avatarUrl,
        isKids: false,
      });
      profiles = [created];
    }
    // Resolve which profile to activate after fetching the list:
    //   1. The one already in local store (persisted across warm launches)
    //   2. The server-stored last_used_profile_id (survives cache wipes
    //      and reinstalls on any device)
    //   3. If there's only one profile, auto-pick it
    //   4. Otherwise null — the picker prompts.
    const s = get();
    let chosenId: string | null = null;
    if (s.activeProfileId && profiles.some((p) => p.id === s.activeProfileId)) {
      chosenId = s.activeProfileId;
    } else {
      const deviceId = await getDeviceId().catch(() => '');
      const serverLast = deviceId
        ? await profilesService.getLastUsedProfileId(userId, deviceId).catch(() => null)
        : null;
      if (serverLast && profiles.some((p) => p.id === serverLast)) {
        chosenId = serverLast;
      } else if (profiles.length === 1) {
        chosenId = profiles[0].id;
      }
    }
    set({ profiles, activeProfileId: chosenId });
    if (chosenId) get().hydrateProfileData(chosenId).catch(() => {});
  },

  setActiveProfile: (profileId) => {
    const s = get();
    if (!s.profiles.some((p) => p.id === profileId)) return;
    // Clear the previous profile's lists immediately so a stale watchlist
    // or Continue row doesn't flash while hydration is in-flight.
    //
    // Exception: watchProgressMap is PRESERVED on the initial profile pick
    // (null → first profile). The player writes watch progress to Supabase
    // only when activeProfileId is set, so anything watched before the
    // pick lives ONLY in the local map. Wiping it here would make Continue
    // Watching disappear forever once the user picks a profile, since the
    // hydrate call below would then find zero rows in Supabase. On a real
    // profile switch (A → B), we still wipe so Bob doesn't see Alice's
    // progress. See hydrateProfileData for the merge logic.
    const isInitialPick = !s.activeProfileId;
    set({
      activeProfileId: profileId,
      favorites: [],
      watchlist: [],
      likedEpisodes: [],
      savedEpisodes: [],
      ...(isInitialPick ? {} : { watchProgressMap: {} }),
    });
    // Fire-and-forget: UI starts rendering with empty lists, repopulates when
    // the network call returns. Keeps profile switch feeling instant.
    get().hydrateProfileData(profileId).catch(() => {});
    // Persist the choice server-side so a cache wipe or reinstall lands
    // the user back here instead of the picker.
    getDeviceId()
      .then((deviceId) => profilesService.setLastUsedProfileId(deviceId, profileId))
      .catch(() => {});
  },

  createProfile: async ({ name, avatarKey, avatarUrl, isKids }) => {
    const session = await auth.getSession();
    if (!session) throw new Error('not_authenticated');
    const created = await profilesService.createProfile({
      userId: session.userId,
      name,
      avatarKey,
      avatarUrl,
      isKids,
    });
    set((s) => ({ profiles: [...s.profiles, created] }));
    return created;
  },

  updateProfile: async ({ id, name, avatarKey, avatarUrl, isKids }) => {
    const updated = await profilesService.updateProfile({ id, name, avatarKey, avatarUrl, isKids });
    set((s) => ({
      profiles: s.profiles.map((p) => (p.id === id ? updated : p)),
    }));
  },

  deleteProfile: async (id) => {
    await profilesService.deleteProfile(id);
    set((s) => ({
      profiles: s.profiles.filter((p) => p.id !== id),
      // If the user just deleted the active profile, force the picker.
      activeProfileId: s.activeProfileId === id ? null : s.activeProfileId,
    }));
  },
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
        activeProfileId: state.activeProfileId,
      }),
    },
  )
);
