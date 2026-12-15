import { payload } from '@/lib/payload';
import { shouldUseMockContent } from '@/lib/env';
import { Drama, Episode, Genre, Language } from '@/data/types';
import {
  PayloadDrama,
  PayloadEpisode,
  PayloadGenre,
  PayloadLanguage,
  asMediaUrl,
} from './_payloadTypes';

// --- Payload → mobile mappers ---------------------------------------------

const toGenre = (g: PayloadGenre | string): Genre | null => {
  // A string means Payload returned only the relation ID (depth=0). We can't
  // resolve the name without another query — drop it rather than show the id.
  if (typeof g === 'string') return null;
  const name = g.name?.trim();
  return name ? name : null;
};


const toLanguage = (l: PayloadLanguage | string): Language => {
  if (typeof l === 'string') return 'English';
  const allowed: Language[] = ['English', 'Spanish', 'Portuguese', 'French', 'German', 'Indonesian'];
  return (allowed as string[]).includes(l.name) ? (l.name as Language) : 'English';
};


const payloadDramaToDrama = (d: PayloadDrama): Drama => ({
  id: String(d.id),
  title: d.title,
  // New two-field model (Dec 2026). Prefer longDescription; fall back to the
  // legacy synopsis column so rows published before the migration still
  // render. shortDescription is a separate field used by poster subtitles.
  synopsis: (d.longDescription as string | undefined) ?? d.synopsis ?? '',
  shortDescription: (d.shortDescription as string | undefined) ?? undefined,
  genres: [...new Set((d.genres ?? []).map(toGenre).filter((g): g is string => g !== null))],
  language: toLanguage(d.languageOriginal),
  countryOfOrigin: d.countryOfOrigin?.trim() || undefined,
  releasedAt: d.releaseDate,
  episodeCount: 0, // populated later by a secondary query if needed
  totalDurationMin: 0,
  rating: 0,
  popularity: d.popularity ?? 0,
  totalViews: d.totalViews ?? undefined,
  trending: d.featured ?? false,
  isExclusive: d.vipOnly ?? false,
  isCompleted: d.completed ?? false,
  isNew: false,
  // Prefer R2-direct URLs (set via R2ImageUploader in the Payload admin);
  // fall back to the legacy Payload Media relations for dramas uploaded
  // before the R2 uploader landed. R2 URLs are already full-resolution
  // originals — no Payload imageSize transform needed.
  //
  // posterUrl (9:16) → catalogue cards (DramaCard portrait tiles).
  // portraitUrl (3:4 Detail Poster) → drama detail page hero background.
  // Each falls back to the other so older dramas with only one image still show.
  posterUrl: d.fullScreenPosterUrl?.trim() || d.posterUrl?.trim() || asMediaUrl(d.poster, 'poster') || '',
  portraitUrl: d.posterUrl?.trim() || d.fullScreenPosterUrl?.trim() || asMediaUrl(d.poster, 'card') || asMediaUrl(d.poster, 'poster') || '',
  backdropUrl: d.coverUrl?.trim() || d.posterUrl?.trim() || asMediaUrl(d.cover, 'card') || asMediaUrl(d.cover) || '',
  // Prefer the direct-to-R2 trailerUrl (set by R2TrailerUploader admin UI).
  // Fall back to the legacy `trailer` media relation for older rows.
  trailerUrl: (d.trailerUrl?.trim() || asMediaUrl(d.trailer)) || undefined,
  // New multi-trailer array from CMS. If present, iterate all entries;
  // otherwise synthesise a single-entry list from the legacy trailerUrl so
  // the mobile Trailer tab works for both shapes.
  trailers: (() => {
    const raw = (d as any).trailers;
    if (__DEV__) {
      // Always log so we can tell: missing field (undefined) vs 1-entry array
      // vs 2-entry array. Common causes of "only 1 trailer shows":
      //   • drama not republished after adding (API returns old data)
      //   • CMS not restarted after schema change (field absent entirely)
      //   • second row saved with empty URL (filtered out below)
      console.log('[content] trailers raw for drama', d.id, {
        type: Array.isArray(raw) ? `array(${raw.length})` : typeof raw,
        value: raw,
        legacyTrailerUrl: d.trailerUrl ?? null,
      });
    }
    const arr = Array.isArray(raw)
      ? raw
          .map((t: any) => ({
            url: (t?.url ?? '').trim(),
            label: t?.label ?? undefined,
            thumbnailUrl: t?.thumbnailUrl?.trim() || undefined,
          }))
          .filter((t: any) => t.url.length > 0)
      : [];
    if (arr.length > 0) return arr;
    const legacy = (d.trailerUrl?.trim() || asMediaUrl(d.trailer)) || '';
    return legacy ? [{ url: legacy }] : undefined;
  })(),
  cast: (d.cast ?? [])
    .map((c) => {
      // Payload returns the raw ID (string OR number) when it couldn't populate
      // the relation — e.g. the referenced collection blocks anonymous reads.
      // Anything non-object means we have no data to show.
      if (c.member === null || typeof c.member !== 'object') return null;
      // Field-name fallbacks: the CMS collection the user populates (e.g.
      // `applicants`) may name its fields differently than `cast-members`
      // (name/headshot/bio). Accept the common alternates so the UI isn't
      // blank just because of a naming skew.
      const m = c.member as any;
      const name = m.name ?? m.fullName ?? m.title ?? '';
      const bio = m.bio ?? m.biography ?? m.about ?? undefined;
      const country = m.country ?? m.nationality ?? undefined;
      // Prefer the R2-direct text URL (current CMS); fall back to legacy
      // media relations (headshot/photo/image/avatar) for older rows.
      const headshotSrc = m.headshot ?? m.photo ?? m.image ?? m.avatar;
      const thumbnailSrc = m.thumbnail ?? m.thumbnailImage ?? m.photoThumbnail;
      const headshotDirect = typeof m.headshotUrl === 'string' && m.headshotUrl.trim() ? m.headshotUrl.trim() : undefined;
      const headshotFull = headshotDirect ?? asMediaUrl(headshotSrc);
      const headshotThumb = asMediaUrl(headshotSrc, 'thumbnail');
      const thumbDedicated = asMediaUrl(thumbnailSrc) ?? asMediaUrl(thumbnailSrc, 'thumbnail');
      const thumbnailUrl = thumbDedicated ?? headshotThumb ?? headshotFull;
      return {
        id: String(m.id ?? ''),
        name,
        role: c.role,
        avatarUrl: thumbnailUrl ?? '',
        thumbnailUrl,
        headshotUrl: headshotFull ?? thumbnailUrl,
        bio,
        country,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x),
});

const payloadEpisodeToEpisode = (e: PayloadEpisode, dramaId: string): Episode => {
  // Only surface the sprite when ALL four fields are present. The mobile
  // Scrubber falls back to the static poster otherwise, so partial config is
  // worse than none.
  const spriteUrl = typeof e.scrubSpriteUrl === 'string' && e.scrubSpriteUrl.length > 0
    ? e.scrubSpriteUrl
    : null;
  const scrubSprite =
    spriteUrl &&
    typeof e.scrubSpriteColumns === 'number' && e.scrubSpriteColumns > 0 &&
    typeof e.scrubSpriteRows === 'number' && e.scrubSpriteRows > 0 &&
    typeof e.scrubSpriteIntervalSec === 'number' && e.scrubSpriteIntervalSec > 0
      ? {
          url: spriteUrl,
          columns: e.scrubSpriteColumns,
          rows: e.scrubSpriteRows,
          intervalSec: e.scrubSpriteIntervalSec,
        }
      : undefined;

  // Subtitles come from two places in the CMS:
  //   1. `subtitleTracks` — URL-based, populated by the publish-submission
  //      route when a creator uploads SRT/VTT files in the submit form.
  //   2. `subtitles` — Media-based, used by manually-authored admin episodes
  //      (Languages relation + Media upload).
  // Both feed the same mobile SubtitleTrack[] shape; de-duped by code.
  const fromTracks = Array.isArray((e as any).subtitleTracks)
    ? ((e as any).subtitleTracks as any[])
        .map((row) => {
          const code = String(row?.languageCode ?? '').trim();
          const url = String(row?.url ?? '').trim();
          if (!code || !url) return null;
          return { code, label: String(row?.label || code), url };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
    : [];
  const fromMedia = Array.isArray((e as any).subtitles)
    ? ((e as any).subtitles as any[])
        .map((row) => {
          const lang = row?.language;
          const code = typeof lang === 'object' && lang ? String(lang.code ?? '') : '';
          const label = typeof lang === 'object' && lang ? String(lang.name ?? code) : '';
          const url = asMediaUrl(row?.file);
          if (!code || !url) return null;
          return { code, label: label || code, url };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
    : [];
  const seen = new Set<string>();
  const merged = [...fromTracks, ...fromMedia].filter((s) => {
    if (seen.has(s.code)) return false;
    seen.add(s.code);
    return true;
  });
  const subtitles: Episode['subtitles'] = merged.length ? merged : undefined;

  if (__DEV__) {
    // eslint-disable-next-line no-console
    console.log('[episode-map]', {
      id: e.id,
      number: e.number,
      subtitleTracksRaw: (e as any).subtitleTracks,
      subtitlesRaw: (e as any).subtitles,
      fromTracks,
      fromMedia,
      merged,
    });
  }

  return {
    id: String(e.id),
    dramaId,
    number: e.number,
    title: e.title,
    synopsis: e.synopsis ?? '',
    durationSec: e.durationSeconds,
    // Episodes now store thumbnails as a direct R2 text URL (e.thumbnailUrl),
    // not a Media relation. Fall back to the old e.thumbnail Media relation for
    // any pre-migration rows that still have it populated.
    thumbnailUrl: (e.thumbnailUrl as string | undefined) ?? asMediaUrl(e.thumbnail, 'card') ?? '',
    videoUrl: e.videoUrl ?? '',
    posterUrl:
      (e.thumbnailUrl as string | undefined) ??
      asMediaUrl(e.thumbnail, 'poster') ??
      asMediaUrl(e.thumbnail) ??
      '',
    access: e.access === 'free' ? 'free' : e.access === 'vip' ? 'vip' : 'coin',
    coinPrice: e.coinPrice,
    releasedAt: e.publishAt ?? e.createdAt,
    scrubSprite,
    subtitles: subtitles && subtitles.length > 0 ? subtitles : undefined,
  };
};

// --- Catalog queries ------------------------------------------------------

const PUBLISHED = { status: { equals: 'published' } };

export const listDramas = async (opts: {
  featured?: boolean;
  limit?: number;
  // Kids profile filter. Expected to hide mature content, but the Payload
  // Drama schema has no isMature flag yet — this param is wired into the
  // caller side so the plumbing exists. Enable the filter below (uncomment
  // the `where.isMature` line) once Payload adds the field.
  kidsOnly?: boolean;
} = {}): Promise<Drama[]> => {
  const where: Record<string, any> = { ...PUBLISHED };
  if (opts.featured) where.featured = { equals: true };
  // if (opts.kidsOnly) where.isMature = { equals: false };
  const res = await payload.find<PayloadDrama>('dramas', { where, depth: 2, limit: opts.limit ?? 50 });
  const dramas = res.docs.map(payloadDramaToDrama);
  await hydrateEpisodeCounts(dramas);
  return dramas;
};

export const getDrama = async (id: string): Promise<Drama | null> => {
  try {
    const d = await payload.findById<PayloadDrama>('dramas', id, 2);
    const drama = payloadDramaToDrama(d);
    await hydrateEpisodeCounts([drama]);
    return drama;
  } catch {
    return null;
  }
};

// Fetches published episode counts for a batch of dramas in a single request
// and backfills drama.episodeCount in place. At depth=0 the `drama` field on
// each episode comes back as the raw id — a number on Postgres, a string on
// Mongo. We coerce both sides to strings so the lookup works either way.
const hydrateEpisodeCounts = async (dramas: Drama[]): Promise<void> => {
  if (dramas.length === 0) return;
  try {
    const res = await payload.find<PayloadEpisode>('episodes', {
      where: {
        ...PUBLISHED,
        drama: { in: dramas.map((d) => String(d.id)) },
      },
      depth: 0,
      limit: 500,
    });
    const counts = new Map<string, number>();
    for (const e of res.docs) {
      const rawId =
        e.drama == null
          ? null
          : typeof e.drama === 'object'
            ? (e.drama as { id: string | number }).id
            : (e.drama as string | number);
      if (rawId == null) continue;
      const id = String(rawId);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const d of dramas) d.episodeCount = counts.get(String(d.id)) ?? 0;
  } catch {
    // Leave counts at 0 if the count query fails — caller handles that case.
  }
};

export const listEpisodes = async (dramaId: string): Promise<Episode[]> => {
  const res = await payload.find<PayloadEpisode>('episodes', {
    where: { ...PUBLISHED, drama: { equals: dramaId } },
    sort: 'number',
    depth: 1,
    limit: 100,
  });
  return res.docs.map((e) => payloadEpisodeToEpisode(e, dramaId));
};

export const searchDramas = async (query: string): Promise<Drama[]> => {
  const q = query.trim();
  if (!q) return [];
  // Fetch a wide page and filter client-side. Lets us match title, synopsis,
  // genres, and cast with a single case-insensitive substring check — Payload's
  // `like` on array fields (genres, cast) is unreliable across configs.
  const all = await listDramas({ limit: 200 });
  const needle = q.toLowerCase();
  return all.filter((d) =>
    d.title.toLowerCase().includes(needle) ||
    (d.synopsis ?? '').toLowerCase().includes(needle) ||
    d.genres.some((g) => g.toLowerCase().includes(needle)) ||
    (d.cast ?? []).some((c) => c.name.toLowerCase().includes(needle)),
  );
};

export const listTrending = async (): Promise<Drama[]> => listDramas({ featured: true, limit: 20 });

// Genre names from the Payload `genres` collection, used to render the
// BROWSE GENRES chips on the search screen. Sorted by sortOrder then name.
// Fire-and-forget: if Payload is unreachable, the caller can fall back to
// the static data/GENRES list. Only MAIN genres are returned — the Genres
// collection stores mains + subgenres in one table, distinguished by the
// `parent` relationship (mains have parent: null). Subgenres would otherwise
// pollute the Browse Genres chip row on the search screen.
export const listGenres = async (): Promise<string[]> => {
  if (shouldUseMockContent()) return [];
  try {
    const res = await payload.find<{ id: string; name: string; sortOrder?: number }>('genres', {
      sort: 'sortOrder,name',
      limit: 100,
      where: { parent: { exists: false } },
    });
    return res.docs.map((g) => g.name).filter(Boolean);
  } catch {
    return [];
  }
};
