/**
 * Shape of a FilmX promo Live Activity. Mirrored one-for-one by the Swift
 * ActivityAttributes struct in ios/FilmXLiveActivity/Shared/PlaybackAttributes.swift.
 *
 * This is a promo/pre-playback style — poster + genre tags + fire CTA line +
 * single "Watch" button that deep-links back into the player. No playback
 * controls, no progress bar.
 */

export type LiveActivityContent = {
  /** Stable drama id — used by deep link + poster cache key. */
  dramaId: string;

  // --- Immutable attributes (set at activity start) ---
  dramaTitle: string;

  // --- Mutable content state ---
  /** Remote poster URL. Native side caches to the App Group container. */
  posterUrl: string;
  /** Up to 2 genre/vibe tags rendered as chips (e.g. "Family Bonds"). */
  tags: string[];
  /** Short CTA line next to the fire emoji (e.g. "Stream Hit Drama Now!"). */
  ctaText: string;
  /** Optional poster corner badge (e.g. "Origin Max Exclusive"). */
  exclusiveBadge?: string;
  /** Current episode number — rendered as "EP.1" chip beside the CTA line.
   *  Omit when unknown to hide the chip. */
  episodeNumber?: number;
};

/** The subset of fields that can change over the activity's lifetime. */
export type LiveActivityUpdate = Partial<
  Pick<LiveActivityContent, 'posterUrl' | 'tags' | 'ctaText' | 'exclusiveBadge' | 'episodeNumber'>
>;

/**
 * Commands flow native → JS. The promo-style activity has no buttons, so the
 * queue is currently unused, but we keep the type around for forward compat
 * if we ever add interactive controls back.
 */
export type LiveActivityCommand =
  | { kind: 'open'; at: number };

export type LiveActivityCommandHandler = (cmd: LiveActivityCommand) => Promise<void> | void;
