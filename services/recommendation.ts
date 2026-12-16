import type { Drama } from '@/data/types';

/**
 * Picker for the "Your Next Favourite" daily interstitial.
 *
 * Strategy (in order):
 *   1. If the user has any signal (watched OR favorited), score every
 *      candidate drama by genre overlap with that signal and return the
 *      highest scorer. Favourites weigh more than watch-history because an
 *      explicit heart is a stronger preference than just pressing play.
 *   2. If there's no signal yet (fresh install, Day 1), fall back to the
 *      top-trending drama they haven't started.
 *
 * Candidates excluded in both strategies:
 *   - dramas already in watchProgressMap (user is mid-watch)
 *   - dramas in favorites (they've already picked these)
 *
 * All inputs come straight off the home screen's existing state — no new
 * fetches needed, no network cost on the daily trigger.
 */

export type ForYouStrategy = 'trending' | 'genres' | 'off';

export type PickerInputs = {
  /** Every drama the app has loaded, pre-sorted by popularity (view count). */
  dramas: Drama[];
  /** episodeId → { dramaId, ... } map from useAppStore.watchProgressMap. */
  watchProgressMap: Record<string, { dramaId: string }>;
  /** Drama IDs the user has hearted. */
  favorites: string[];
  /**
   * Which ranker to use. Driven by the CMS `account-settings.forYouStrategy`
   * toggle so ops can A/B or kill-switch the modal without a mobile release.
   *   - 'trending': first eligible drama in popularity order (cold-start safe)
   *   - 'genres':   weighted overlap with user's watch + favorite genres
   *   - 'off':      returns null → home modal never shows
   * Defaults to 'trending' when omitted so callers that pre-date the toggle
   * keep their existing behaviour.
   */
  strategy?: ForYouStrategy;
};

const FAVORITE_WEIGHT = 2;
const HISTORY_WEIGHT = 1;

export function pickForYouDrama({ dramas, watchProgressMap, favorites, strategy = 'trending' }: PickerInputs): Drama | null {
  if (strategy === 'off') return null;
  if (dramas.length === 0) return null;

  const startedIds = new Set(Object.values(watchProgressMap).map((v) => v.dramaId));
  const favSet = new Set(favorites);
  const candidates = dramas.filter((d) => !startedIds.has(d.id) && !favSet.has(d.id));
  if (candidates.length === 0) return null;

  // 'trending' explicitly skips the genre scoring and returns the top-viewed
  // eligible drama. This is the cold-start-safe baseline; keep it dumb and
  // fast so A/B comparisons with 'genres' measure the ranker itself, not
  // differences in filtering logic.
  if (strategy === 'trending') return candidates[0];

  // Build a weighted genre bag from everything the user has signalled interest in.
  const genreWeights = new Map<string, number>();
  const bump = (genres: string[] | undefined, weight: number) => {
    if (!genres) return;
    for (const g of genres) {
      const key = g.toLowerCase();
      genreWeights.set(key, (genreWeights.get(key) ?? 0) + weight);
    }
  };
  for (const dramaId of startedIds) {
    const d = dramas.find((x) => x.id === dramaId);
    bump(d?.genres, HISTORY_WEIGHT);
  }
  for (const dramaId of favSet) {
    const d = dramas.find((x) => x.id === dramaId);
    bump(d?.genres, FAVORITE_WEIGHT);
  }

  // Cold-start: no signal → fall back to top-trending that isn't already started/favorited.
  // `dramas` is already view-sorted, so the first eligible candidate IS the trending pick.
  if (genreWeights.size === 0) return candidates[0];

  // Score each candidate by summed weight of its genres. Ties broken by
  // array position (which is popularity order) so the modal still skews
  // toward content that's broadly working, not obscure niche matches.
  let best: Drama | null = null;
  let bestScore = -Infinity;
  for (const d of candidates) {
    let score = 0;
    for (const g of d.genres ?? []) {
      score += genreWeights.get(g.toLowerCase()) ?? 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  // If NO candidate shares any of the user's genres (unlikely, but possible
  // on a tiny catalogue), bestScore stays 0 and `best` is the first one —
  // that's fine, it falls back to popularity order too.
  return best ?? candidates[0];
}
