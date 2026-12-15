import { useEffect, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';

export type VttCue = {
  /** Cue start time in seconds. */
  start: number;
  /** Cue end time in seconds. */
  end: number;
  /** Rendered text — may contain \n for multi-line cues. */
  text: string;
};

/**
 * Parse a WebVTT file into an array of cues. Accepts either an http(s) URL
 * or a `file://` local URI (the common case after useVttSubtitles has
 * converted + cached an SRT). Returns [] while loading or on error.
 *
 * Only supports the subset of VTT we actually ship — cue number, timing
 * line, and body. Positioning / voice tags / styling blocks are dropped,
 * which matches what AVPlayer would show anyway.
 */
export function useParsedVtt(url: string | null | undefined): VttCue[] {
  const [cues, setCues] = useState<VttCue[]>([]);

  useEffect(() => {
    if (!url) { setCues([]); return; }
    let cancelled = false;
    (async () => {
      try {
        let text: string;
        if (url.startsWith('file://')) {
          text = await FileSystem.readAsStringAsync(url);
        } else {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`vtt fetch ${res.status}`);
          text = await res.text();
        }
        if (cancelled) return;
        setCues(parseVtt(text));
      } catch (e) {
        if (__DEV__) console.warn('[useParsedVtt] parse failed for', url, e);
        if (!cancelled) setCues([]);
      }
    })();
    return () => { cancelled = true; };
  }, [url]);

  return cues;
}

/**
 * Find the cue (if any) active at a given playback position. Linear scan —
 * subtitle files rarely have more than a few hundred cues, so an interval
 * tree isn't worth the complexity. Returns null when there's a gap between
 * cues (common at start of episode or during silent beats).
 */
export function findActiveCue(cues: VttCue[], positionSec: number): VttCue | null {
  for (const c of cues) {
    if (positionSec >= c.start && positionSec < c.end) return c;
  }
  return null;
}

function parseVtt(raw: string): VttCue[] {
  // Normalise line endings and strip leading BOM/WEBVTT header.
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/^﻿/, '')
    .replace(/^WEBVTT[^\n]*\n/, '')
    .trim();
  if (!cleaned) return [];

  const blocks = cleaned.split(/\n\s*\n/);
  const cues: VttCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    // Timing line is the one with "-->"; cue id (if any) is above it.
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;
    const [startStr, endStrRaw] = lines[timingIdx].split('-->').map((s) => s.trim());
    const endStr = endStrRaw.split(/\s+/)[0]; // drop positioning cue settings
    const start = parseTimestamp(startStr);
    const end = parseTimestamp(endStr);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const text = lines.slice(timingIdx + 1).join('\n');
    if (!text) continue;
    cues.push({ start, end, text });
  }
  return cues;
}

function parseTimestamp(s: string): number {
  // Formats: HH:MM:SS.mmm or MM:SS.mmm
  const parts = s.split(':');
  if (parts.length < 2 || parts.length > 3) return NaN;
  const secAndMs = parts[parts.length - 1].replace(',', '.');
  const sec = parseFloat(secAndMs);
  const min = parseInt(parts[parts.length - 2], 10);
  const hour = parts.length === 3 ? parseInt(parts[0], 10) : 0;
  return hour * 3600 + min * 60 + sec;
}
