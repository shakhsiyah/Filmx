import { Episode, EpisodeAccess } from '../types';
import { DRAMAS, VIDEO_SOURCE_FOR_EPISODE } from './dramas';
import { thumbFor } from '../images';
import { portraitFor } from '../images';

// Episode access rule for mock: first 5 free, 10-20% VIP-only, others coin-locked.
function accessForEpisode(index: number, total: number): EpisodeAccess {
  if (index < 5) return 'free';
  // 10% VIP exclusives, evenly distributed
  if (index % 10 === 7) return 'vip';
  return 'coin';
}

const episodeTitles = [
  'The First Encounter',
  'A Deal with the Devil',
  'Secrets in the Snow',
  'Burn After Midnight',
  'The Silent Vow',
  'Breakfast at His Mansion',
  'Rumors and Roses',
  'The Contract',
  'A Dangerous Game',
  'What She Saw',
  'Masks Off',
  'The Rooftop Confession',
  'Three Missed Calls',
  'The Return',
  'Blood Moon Rising',
  'His Weakness',
  'Fine Print',
  'Checkmate',
  'The Child She Hid',
  'Everything Changes',
  'The Agent at the Door',
  'Her Oldest Friend',
  'Wedding Night',
  'The Promise',
  'The Betrayal',
  'Pack Law',
  'The Mate Bond',
  'The Contract Ends',
  'New Beginnings',
  'Final Act',
];

export function generateEpisodesForDrama(dramaId: string, total: number): Episode[] {
  return Array.from({ length: total }, (_, i) => {
    const num = i + 1;
    const titleBase = episodeTitles[i % episodeTitles.length];
    return {
      id: `${dramaId}-ep-${num}`,
      dramaId,
      number: num,
      title: `Ep ${num} · ${titleBase}`,
      synopsis:
        'A pivotal moment arrives that forces our leads to confront what they really want — and what they are willing to lose.',
      durationSec: 70 + ((num * 7) % 50),
      thumbnailUrl: thumbFor(`${dramaId}-ep-${num}`),
      // 9:16 portrait still used as the player poster / loading placeholder
      posterUrl: portraitFor(`${dramaId}-ep-${num}`),
      videoUrl: VIDEO_SOURCE_FOR_EPISODE(dramaId, num),
      access: accessForEpisode(i, total),
      coinPrice: 15,
      releasedAt: new Date(Date.now() - (total - num) * 86_400_000).toISOString(),
    };
  });
}

export const EPISODES_BY_DRAMA: Record<string, Episode[]> = Object.fromEntries(
  DRAMAS.map((d) => [d.id, generateEpisodesForDrama(d.id, d.episodeCount)])
);
