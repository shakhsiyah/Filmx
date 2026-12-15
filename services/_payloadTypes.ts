/**
 * Shape of records returned by the Payload REST API, limited to the fields
 * the mobile app actually reads. Keep in sync with Filmx-cms/src/collections.
 *
 * Not auto-generated from Payload's `payload-types.ts` deliberately — we
 * don't want to depend on the CMS repo being locally available.
 */

type MediaResize = { url: string; width: number; height: number };

export type PayloadMedia = {
  id: string;
  url: string;
  mimeType?: string;
  filename?: string;
  alt?: string;
  sizes?: {
    thumbnail?: MediaResize;
    poster?: MediaResize;
    card?: MediaResize;
    hero?: MediaResize;
  };
};

export type PayloadVideo = {
  id: string;
  url: string;
  mimeType?: string;
  filename?: string;
  title?: string;
};

export type PayloadLanguage = {
  id: string;
  name: string;
  code: string;
  direction: 'ltr' | 'rtl';
};

export type PayloadGenre = {
  id: string;
  name: string;
  slug: string;
  description?: string;
  coverImage?: PayloadMedia | string;
  sortOrder?: number;
  // Self-reference: subgenres point at their parent main genre. Mains have
  // this unset. Depth ≥ 1 populates it as a full object, otherwise an id/null.
  parent?: PayloadGenre | string | null;
};

export type PayloadCastMember = {
  id: string;
  name: string;
  // R2-direct URL — populated by the CastMembers.headshotUploader admin UI.
  headshotUrl?: string;
  // Legacy media relation, kept as fallback for rows predating the R2 flow.
  headshot?: PayloadMedia | string;
  thumbnail?: PayloadMedia | string;
  bio?: string;
  country?: string;
};

export type PayloadDrama = {
  id: string;
  title: string;
  slug: string;
  // Legacy — kept as a fallback until every drama is migrated to the new
  // two-field model (shortDescription + longDescription, both plain text).
  synopsis?: string;
  shortDescription?: string;
  longDescription?: string;
  releaseDate: string;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  completed?: boolean;
  featured?: boolean;
  // Artwork — R2-direct URLs (preferred) set by R2ImageUploader. Legacy
  // Payload Media relations kept as fallback for dramas uploaded before
  // the R2 flow landed. Mobile mapping prefers the URL fields.
  posterUrl?: string;
  coverUrl?: string;
  logoUrl?: string;
  poster?: PayloadMedia | string;
  cover?: PayloadMedia | string;
  logo?: PayloadMedia | string;
  // Trailer: also R2-direct. Legacy `trailer` Media relation kept too.
  trailer?: PayloadMedia | string;
  trailerUrl?: string;
  // Multi-trailer array (newer schema). First entry mirrors trailerUrl via
  // the Dramas beforeChange hook for back-compat.
  trailers?: Array<{
    label?: string;
    url?: string;
    thumbnailUrl?: string;
  }>;
  genres: (PayloadGenre | string)[];
  languageOriginal: PayloadLanguage | string;
  availableLanguages?: (PayloadLanguage | string)[];
  countryOfOrigin?: string;
  cast?: Array<{
    member: PayloadCastMember | string | number;
    role: string;
    billing: 'lead' | 'supporting' | 'guest';
  }>;
  defaultCoinPrice?: number;
  freeEpisodeCount?: number;
  vipOnly?: boolean;
  popularity?: number;
  totalViews?: number;
  createdAt: string;
  updatedAt: string;
};

export type PayloadEpisode = {
  id: string;
  drama: PayloadDrama | string;
  number: number;
  title: string;
  synopsis?: string;
  // New R2 text URL field (replaces the old `thumbnail` Media relation).
  // `thumbnail` is kept as optional so legacy pre-migration rows still parse.
  thumbnailUrl?: string;
  thumbnail?: PayloadMedia | string;
  videoUrl?: string;
  durationSeconds: number;
  access: 'free' | 'coins' | 'vip';
  coinPrice?: number;
  subtitles?: Array<{
    language: PayloadLanguage | string;
    file: PayloadMedia | string;
    isDefault?: boolean;
  }>;
  // URL-based subtitle tracks (populated by publish-submission). Preferred
  // over the Media-based `subtitles` above since no Languages/Media lookup
  // is needed to resolve them.
  subtitleTracks?: Array<{
    languageCode: string;
    label?: string;
    url: string;
  }>;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  publishAt?: string;
  scrubSpriteUrl?: string;
  scrubSpriteColumns?: number;
  scrubSpriteRows?: number;
  scrubSpriteIntervalSec?: number;
  createdAt: string;
  updatedAt: string;
};

export type PayloadBanner = {
  id: string;
  title: string;
  subtitle?: string;
  image: PayloadMedia | string;
  placement: 'home_hero' | 'home_mid' | 'discover' | 'vip_upsell' | 'coin_store';
  action: {
    type: 'drama' | 'episode' | 'url' | 'vip' | 'coins' | 'none';
    drama?: PayloadDrama | string;
    episode?: PayloadEpisode | string;
    url?: string;
  };
  startsAt?: string;
  endsAt?: string;
  sortOrder?: number;
};

export type PayloadHomepageSection = {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'hero' | 'carousel' | 'top10' | 'continue_watching' | 'recommendations' | 'grid';
  dramas?: (PayloadDrama | string)[];
  banners?: (PayloadBanner | string)[];
  sortOrder: number;
};

export type PayloadCoinPackage = {
  id: string;
  name: string;
  sku: string;
  coins: number;
  bonusCoins?: number;
  priceCents: number;
  currency: string;
  highlight?: boolean;
  active?: boolean;
  sortOrder?: number;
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

export type PayloadRewardTask = {
  id: string;
  title: string;
  description?: string;
  ioniconName?: string;
  icon?: PayloadMedia | string;
  kind: string;
  target: number;
  rewardCoins: number;
  cooldown: 'none' | 'daily' | 'weekly';
  action?: RewardTaskAction;
  customDeepLink?: string;
  active?: boolean;
  sortOrder?: number;
};

// Helpers to resolve populated-or-ID fields.
export const asId = (v: string | { id: string } | undefined): string | undefined =>
  typeof v === 'string' ? v : v?.id;

export const asMediaUrl = (
  v: PayloadMedia | PayloadVideo | string | undefined,
  size?: keyof NonNullable<PayloadMedia['sizes']>,
): string | undefined => {
  if (!v) return undefined;
  if (typeof v === 'string') return undefined; // only the id — caller should populate first
  if (size && 'sizes' in v && v.sizes?.[size]?.url) return v.sizes[size]!.url;
  return v.url;
};
