// Genre names come from the CMS Genres collection — anything staff type in
// Payload is a valid genre on mobile. Previously this was a closed union of
// hand-picked labels and the mapper dropped unknown names, which meant new
// genres (Adventure, Documentary, Horror, …) silently disappeared from the
// search filter until the type was widened. Treating it as a free-form
// string keeps the CMS as the single source of truth.
export type Genre = string;

export type Language = 'English' | 'Spanish' | 'Portuguese' | 'French' | 'German' | 'Indonesian';

export type EpisodeAccess = 'free' | 'unlocked' | 'coin' | 'vip';

// expo-video accepts either a remote URL string or a require()'d local asset
// (which resolves to a number — the Metro asset id).
export type VideoSourceLike = string | number;

export type Episode = {
  id: string;
  dramaId: string;
  number: number;
  title: string;
  synopsis: string;
  durationSec: number;
  thumbnailUrl: string;
  videoUrl: VideoSourceLike;
  posterUrl: string;
  access: EpisodeAccess;
  coinPrice?: number;
  releasedAt: string;
  /** Scrub-preview sprite — only set when the episode has one uploaded. */
  scrubSprite?: {
    url: string;
    columns: number;
    rows: number;
    intervalSec: number;
  };
  /** Subtitle tracks the player can switch between. Absent / empty means the
   *  Playback Settings sheet only shows "Off" — no "English/Spanish/..." chips. */
  subtitles?: SubtitleTrack[];
};

/** A single subtitle rendition on an episode. Sourced from the CMS Episodes
 *  collection's `subtitles` array. `code` is the ISO language code used by
 *  react-native-video's selectedTextTrack; `label` is what the UI chip shows. */
export type SubtitleTrack = {
  /** ISO language code, e.g. 'en', 'es', 'pt-BR'. Keyed into the player
   *  when the user picks this track in Playback Settings. */
  code: string;
  /** Human-readable name for the chip, e.g. 'English', 'Español'. */
  label: string;
  /** Public URL of the WebVTT (or SRT) file. */
  url: string;
};

export type CastMember = {
  id: string;
  name: string;
  role: string;
  avatarUrl: string;
  thumbnailUrl?: string;
  headshotUrl?: string;
  bio?: string;
  country?: string;
};

export type Drama = {
  id: string;
  title: string;
  /** Full plot description — plain text, paragraph-break aware. Shown on
   *  the detail screen with an expandable Read-more. */
  synopsis: string;
  /** One-line hook (≤ 200 chars). Used on posters, catalogue cards and
   *  push notifications. Optional during the migration from the old
   *  single-synopsis field. */
  shortDescription?: string;
  tagline?: string;
  genres: Genre[];
  language: Language;
  countryOfOrigin?: string;
  releasedAt: string; // ISO date
  episodeCount: number;
  totalDurationMin: number;
  rating: number; // 0 - 10
  popularity: number; // 0 - 100
  totalViews?: number;
  trending?: boolean;
  isExclusive?: boolean;
  isCompleted?: boolean;
  isNew?: boolean;
  topTenRank?: number;
  posterUrl: string;
  portraitUrl: string;
  backdropUrl: string;
  trailerUrl?: string;
  // Multiple trailer clips (CMS `trailers` array). First entry mirrors the
  // legacy `trailerUrl` for back-compat. Each clip may ship a dedicated 16:9
  // thumbnail; falls back to drama cover art in the UI when empty.
  trailers?: Array<{ url: string; label?: string; thumbnailUrl?: string }>;
  cast: CastMember[];
};

export type ContinueWatchingItem = {
  dramaId: string;
  episodeId: string;
  progress: number; // 0 - 1
  updatedAt: string;
};

export type WatchHistoryItem = {
  dramaId: string;
  episodeId: string;
  watchedAt: string;
  completed: boolean;
};

export type CoinTransaction = {
  id: string;
  type: 'purchase' | 'spend' | 'reward' | 'refund';
  amount: number;
  label: string;
  timestamp: string;
};

export type CoinPackage = {
  id: string;
  /** Store product id (App Store / Google Play), e.g. "filmx.coins.500". */
  sku?: string;
  coins: number;
  bonus: number;
  price: string;
  pricePerCoin?: string;
  highlight?: string;
  popular?: boolean;
  bestValue?: boolean;
};

export type VipPlan = {
  id: string;
  cadence: 'weekly' | 'monthly' | 'annual';
  title: string;
  price: string;
  priceSuffix: string;
  perks: string[];
  featured?: boolean;
  savings?: string;
};

export type RewardTaskAction =
  | 'none'
  | 'daily_check_in'
  | 'watch_ad'
  | 'open_home'
  | 'open_discover'
  | 'open_profile'
  | 'open_settings'
  | 'open_coin_store'
  | 'open_vip'
  | 'custom_url';

export type RewardTask = {
  id: string;
  title: string;
  description: string;
  reward: number;
  // Ionicon name if set, otherwise fall back to a media URL. Rendering code
  // picks the right component based on which one is present.
  icon: string;
  iconKind?: 'ionicon' | 'image';
  progress?: number;
  total?: number;
  completed?: boolean;
  cta?: string;
  action?: RewardTaskAction;
  customDeepLink?: string;
  // Server-side fields needed by the per-task progress RPC.
  kind?: string;
  cooldown?: 'none' | 'daily' | 'weekly';
};

export type DailyCheckInDay = {
  day: number;
  reward: number;
  claimed: boolean;
  isToday: boolean;
};

export type Achievement = {
  id: string;
  title: string;
  description: string;
  icon: string;
  progress: number;
  total: number;
  reward: number;
  unlocked?: boolean;
};

export type RewardHistoryEntry = {
  id: string;
  label: string;
  amount: number;
  timestamp: string;
  source: 'daily' | 'ads' | 'task' | 'referral' | 'achievement' | 'promo' | 'purchase';
};

export type User = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  memberSince: string;
  coins: number;
  vipStatus: 'none' | 'active';
  vipExpiry?: string;
  streakDays: number;
  totalDramasWatched: number;
  totalEpisodesWatched: number;
};

export type Notification = {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  type: 'new_episode' | 'promo' | 'reward' | 'system' | 'social';
  posterUrl?: string;
  // Deep-link routing when the user taps the row. Mirrors notifications
  // table's action_type + action_target. Keep in sync with the switch in
  // app/notifications.tsx → handleTap and app/_layout.tsx → onNotificationTapped.
  actionType?: string;
  actionTarget?: string;
};

export type SearchSuggestion = {
  id: string;
  label: string;
  type: 'trending' | 'popular' | 'recent';
};
