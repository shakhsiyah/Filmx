/**
 * Thin wrapper that starts/stops the FilmX promo Live Activity when the user
 * opens a drama. The promo-style activity has no playback controls, so there's
 * no per-second sync — we just start it with current drama content and end it
 * when the user leaves.
 *
 * Mounted once (from the player screen or drama details screen) and torn down
 * on unmount.
 */

import { startActivity, updateActivity, endActivity, onCommand } from './LiveActivityManager';
import type { LiveActivityCommand, LiveActivityContent } from './LiveActivityTypes';

type Drama = {
  id: string;
  title: string;
  posterUrl: string;
};

type Opts = {
  drama: Drama;
  tags: string[];
  ctaText: string;
  exclusiveBadge?: string;
  /** Current episode number — rendered as "EP.1" chip on the card. */
  episodeNumber?: number;
  onCommand?: (cmd: LiveActivityCommand) => void;
};

type Handle = {
  /** Change the promo content (e.g. user swiped to a different drama). */
  updateDrama: (opts: Omit<Opts, 'onCommand'>) => void;
  /** Call when leaving the screen that owns this activity. */
  stop: () => void;
};

export const start = async (opts: Opts): Promise<Handle> => {
  const content: LiveActivityContent = {
    dramaId: opts.drama.id,
    dramaTitle: opts.drama.title,
    posterUrl: opts.drama.posterUrl,
    tags: opts.tags,
    ctaText: opts.ctaText,
    exclusiveBadge: opts.exclusiveBadge,
    episodeNumber: opts.episodeNumber,
  };

  await startActivity(content);

  const unsubscribeCommand = opts.onCommand ? onCommand(opts.onCommand) : () => {};

  return {
    updateDrama: (next) => {
      void updateActivity({
        posterUrl: next.drama.posterUrl,
        tags: next.tags,
        ctaText: next.ctaText,
        exclusiveBadge: next.exclusiveBadge,
        episodeNumber: next.episodeNumber,
      });
    },
    stop: () => {
      unsubscribeCommand();
      void endActivity();
    },
  };
};
