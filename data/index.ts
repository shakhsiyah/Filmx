import { DRAMAS, DRAMA_BY_ID } from './mock/dramas';
import { EPISODES_BY_DRAMA } from './mock/episodes';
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
import { Drama, Episode, Genre } from './types';

// ---- Catalog queries ------------------------------------------------------

export const getAllDramas = (): Drama[] => DRAMAS;

export const getDramaById = (id: string): Drama | undefined => DRAMA_BY_ID[id];

export const getEpisodesForDrama = (dramaId: string): Episode[] =>
  EPISODES_BY_DRAMA[dramaId] ?? [];

export const getEpisodeById = (dramaId: string, episodeId: string): Episode | undefined =>
  (EPISODES_BY_DRAMA[dramaId] ?? []).find((e) => e.id === episodeId);

export const getTrending = (): Drama[] =>
  DRAMAS.filter((d) => d.trending).sort((a, b) => b.popularity - a.popularity);

export const getTopTen = (): Drama[] =>
  DRAMAS.filter((d) => d.topTenRank).sort((a, b) => (a.topTenRank ?? 99) - (b.topTenRank ?? 99));

export const getNewReleases = (): Drama[] =>
  [...DRAMAS].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 12);

export const getPopular = (): Drama[] =>
  [...DRAMAS].sort((a, b) => b.popularity - a.popularity).slice(0, 15);

export const getExclusives = (): Drama[] =>
  DRAMAS.filter((d) => d.isExclusive);

export const getCompleted = (): Drama[] =>
  DRAMAS.filter((d) => d.isCompleted);

export const getRecentlyAdded = (): Drama[] =>
  [...DRAMAS].filter((d) => d.isNew).sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));

export const getMostWatched = (): Drama[] =>
  [...DRAMAS].sort((a, b) => b.popularity - a.popularity).slice(0, 12);

export const getRecommendedForYou = (): Drama[] =>
  // Mock personalisation: shuffle-ish by genre preference.
  DRAMAS.filter((d) => d.genres.some((g) => ['Romance', 'Werewolf', 'CEO'].includes(g))).slice(0, 12);

export const getBecauseYouWatched = (seedDramaId = 'd-03'): { seed: Drama; items: Drama[] } => {
  const seed = getDramaById(seedDramaId) ?? DRAMAS[0];
  const items = DRAMAS.filter(
    (d) => d.id !== seed.id && d.genres.some((g) => seed.genres.includes(g))
  ).slice(0, 10);
  return { seed, items };
};

export const getByGenre = (genre: Genre): Drama[] =>
  DRAMAS.filter((d) => d.genres.includes(genre));

export const getSimilarDramas = (dramaId: string): Drama[] => {
  const d = getDramaById(dramaId);
  if (!d) return [];
  return DRAMAS.filter(
    (x) => x.id !== d.id && x.genres.some((g) => d.genres.includes(g))
  ).slice(0, 10);
};

export const searchDramas = (query: string): Drama[] => {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return DRAMAS.filter(
    (d) =>
      d.title.toLowerCase().includes(q) ||
      d.synopsis.toLowerCase().includes(q) ||
      d.genres.some((g) => g.toLowerCase().includes(q))
  );
};

// ---- User queries ---------------------------------------------------------

export const getContinueWatching = () =>
  CONTINUE_WATCHING.map((c) => {
    const drama = getDramaById(c.dramaId);
    const episode = drama ? getEpisodeById(drama.id, c.episodeId) : undefined;
    return drama && episode ? { ...c, drama, episode } : null;
  }).filter((x): x is NonNullable<typeof x> => x !== null);

export const getMyListFavorites = () =>
  MY_LIST_FAVORITES.map(getDramaById).filter((d): d is Drama => !!d);

export const getMyWatchlist = () =>
  MY_WATCHLIST.map(getDramaById).filter((d): d is Drama => !!d);

export const getUnlockedDramas = () =>
  UNLOCKED_DRAMAS.map(getDramaById).filter((d): d is Drama => !!d);

export const getPurchasedEpisodeIds = () => PURCHASED_EPISODES;

export const getWatchHistoryEnriched = () =>
  WATCH_HISTORY.map((h) => {
    const drama = getDramaById(h.dramaId);
    const episode = drama ? getEpisodeById(drama.id, h.episodeId) : undefined;
    return drama && episode ? { ...h, drama, episode } : null;
  }).filter((x): x is NonNullable<typeof x> => x !== null);

// ---- Static re-exports ----------------------------------------------------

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
