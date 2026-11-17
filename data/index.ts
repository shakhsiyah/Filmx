import {
  CONTINUE_WATCHING,
  MY_LIST_FAVORITES,
  MY_WATCHLIST,
  UNLOCKED_DRAMAS,
  PURCHASED_EPISODES,
  WATCH_HISTORY,
  COIN_PACKAGES,
  VIP_PLANS,
  COIN_TRANSACTIONS,
  DAILY_CHECK_IN,
  REWARD_TASKS,
  ACHIEVEMENTS,
  REWARD_HISTORY,
  NOTIFICATIONS,
  SEARCH_SUGGESTIONS,
  MOCK_USER,
} from './mock/user';
import { Genre } from './types';

// Drama + episode content comes from Payload via `services/content.ts` — the
// static drama/episode mocks were removed to keep the catalog single-sourced.
// Watch-history-enriched helpers return [] until Supabase user data is wired
// up and we can join unlock/watch rows against Payload documents at call time.

export const getContinueWatching = () => [] as never[];

// ---- Static constants ----------------------------------------------------

export const GENRES: Genre[] = [
  'Romance',
  'Billionaire',
  'CEO',
  'Revenge',
  'Werewolf',
  'Fantasy',
  'Thriller',
  'Family',
  'Historical',
  'Comedy',
  'Action',
  'Mystery',
];

export const LANGUAGES = ['English', 'Spanish', 'Portuguese', 'French', 'German', 'Indonesian'];

// ---- User-data mocks (pass-through until Supabase is configured) ---------

export {
  COIN_PACKAGES,
  VIP_PLANS,
  COIN_TRANSACTIONS,
  DAILY_CHECK_IN,
  REWARD_TASKS,
  ACHIEVEMENTS,
  REWARD_HISTORY,
  NOTIFICATIONS,
  SEARCH_SUGGESTIONS,
  MOCK_USER,
  MY_LIST_FAVORITES,
  MY_WATCHLIST,
  UNLOCKED_DRAMAS,
  PURCHASED_EPISODES,
  CONTINUE_WATCHING,
  WATCH_HISTORY,
};
