import { useEffect, useState } from 'react';
// expo-file-system v58 moved its sync-style API behind the `/legacy` subpath.
// Using the legacy import keeps getInfoAsync / writeAsStringAsync working
// without the full File + Directory class migration.
import * as FileSystem from 'expo-file-system/legacy';
import type { SubtitleTrack } from '@/data/types';

/**
 * iOS AVPlayer (and Android ExoPlayer for sideloaded tracks) only accept
 * WebVTT for text tracks. Creators upload .srt files freely in the CMS, so
 * the mobile app has to convert them before handing them to react-native-video.
 *
 * This hook:
 *   1. Looks at each track's URL. Already-VTT tracks pass through unchanged.
 *   2. For SRT tracks: downloads the file, converts timestamps `,` → `.`,
 *      prepends `WEBVTT`, writes the result to the cache directory under a
 *      deterministic filename, and returns the `file://` URI.
 *   3. Caches aggressively — the URL is immutable (filename has a timestamp
 *      token) so once a VTT exists on disk we skip fetch + convert entirely.
 *
 * Returns the tracks list with `url` rewritten to the local VTT path. The
 * list identity is stable across renders when inputs haven't changed, so the
 * video component's text tracks don't reset.
 */
export function useVttSubtitles(subtitles: SubtitleTrack[] | undefined): SubtitleTrack[] {
  const [tracks, setTracks] = useState<SubtitleTrack[]>([]);

  // Compact dependency key — only re-run if the actual URL set changes.
  const key = (subtitles ?? []).map((s) => s.url).join('|');

  useEffect(() => {
    if (!subtitles || subtitles.length === 0) {
      setTracks([]);
      return;
    }

    let cancelled = false;
    (async () => {
      const resolved: SubtitleTrack[] = [];
      for (const s of subtitles) {
        const isSrt = /\.srt(\?|$)/i.test(s.url);
        if (!isSrt) {
          resolved.push(s);
          continue;
        }
        try {
          const localUri = await convertSrtToLocalVtt(s.url);
          resolved.push({ ...s, url: localUri });
        } catch (e) {
          if (__DEV__) console.warn('[useVttSubtitles] convert failed for', s.url, e);
          // Keep the original — if iOS ignores it the chip just won't show subs.
          resolved.push(s);
        }
      }
      if (!cancelled) setTracks(resolved);
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return tracks;
}

async function convertSrtToLocalVtt(srtUrl: string): Promise<string> {
  // Deterministic filename from the URL path's last segment so re-opening the
  // same drama hits the cached file instead of re-downloading. (expo-file-system
  // silently overwrites so there's no "already exists" error to handle.)
  const srtName = srtUrl.split('/').pop() ?? 'subtitle.srt';
  const base = srtName.replace(/\.srt(\?.*)?$/i, '');
  const vttUri = `${FileSystem.cacheDirectory}vtt-${base}.vtt`;

  const info = await FileSystem.getInfoAsync(vttUri);
  if (info.exists && info.size && info.size > 0) return vttUri;

  const res = await fetch(srtUrl);
  if (!res.ok) throw new Error(`srt fetch ${res.status}`);
  const raw = await res.text();
  const vtt = srtToVtt(raw);
  await FileSystem.writeAsStringAsync(vttUri, vtt, { encoding: FileSystem.EncodingType.UTF8 });
  return vttUri;
}

function srtToVtt(text: string): string {
  const header = text.trimStart().startsWith('WEBVTT') ? '' : 'WEBVTT\n\n';
  return header + text.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
}
