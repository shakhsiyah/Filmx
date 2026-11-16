import { create } from 'zustand';
import {
  MOCK_USER,
  MY_LIST_FAVORITES,
  MY_WATCHLIST,
  UNLOCKED_DRAMAS,
  PURCHASED_EPISODES,
} from '@/data';
import { User } from '@/data/types';

type AppState = {
  user: User;
  authed: boolean;
  onboardingComplete: boolean;

  favorites: string[]; // drama ids
  watchlist: string[]; // drama ids
  unlockedDramas: string[]; // drama ids (VIP-unlocked / trial)
  unlockedEpisodes: string[]; // episode ids

  // Actions
  login: () => void;
  logout: () => void;
  completeOnboarding: () => void;

  toggleFavorite: (dramaId: string) => void;
  toggleWatchlist: (dramaId: string) => void;

  spendCoins: (amount: number) => boolean;
  addCoins: (amount: number) => void;
  unlockEpisode: (episodeId: string, coinCost: number) => boolean;
  activateVip: () => void;
};

export const useAppStore = create<AppState>((set, get) => ({
  user: MOCK_USER,
  authed: true, // start authed for UI-only review; splash/onboarding/login still reachable
  onboardingComplete: true,

  favorites: [...MY_LIST_FAVORITES],
  watchlist: [...MY_WATCHLIST],
  unlockedDramas: [...UNLOCKED_DRAMAS],
  unlockedEpisodes: [...PURCHASED_EPISODES],

  login: () => set({ authed: true }),
  logout: () => set({ authed: false }),
  completeOnboarding: () => set({ onboardingComplete: true }),

  toggleFavorite: (dramaId) =>
    set((s) => ({
      favorites: s.favorites.includes(dramaId)
        ? s.favorites.filter((x) => x !== dramaId)
        : [dramaId, ...s.favorites],
    })),

  toggleWatchlist: (dramaId) =>
    set((s) => ({
      watchlist: s.watchlist.includes(dramaId)
        ? s.watchlist.filter((x) => x !== dramaId)
        : [dramaId, ...s.watchlist],
    })),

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

  unlockEpisode: (episodeId, coinCost) => {
    const s = get();
    if (s.unlockedEpisodes.includes(episodeId)) return true;
    if (s.user.coins < coinCost) return false;
    set({
      user: { ...s.user, coins: s.user.coins - coinCost },
      unlockedEpisodes: [...s.unlockedEpisodes, episodeId],
    });
    return true;
  },

  activateVip: () =>
    set((s) => ({
      user: {
        ...s.user,
        vipStatus: 'active',
        vipExpiry: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    })),
}));
