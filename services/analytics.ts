import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import { getSession } from './auth';

export type PlaybackEventName =
  | 'playback_started'
  | 'playback_completed'
  | 'playback_paused'
  | 'playback_resumed'
  | 'playback_buffered'
  | 'playback_resumed_buffer'
  | 'playback_errored'
  | 'quality_changed'
  | 'episode_changed'
  | 'seek';

export type PlaybackEvent = {
  sessionId: string;
  dramaId: string;
  episodeId: string;
  episodeNumber?: number;
  event: PlaybackEventName;
  positionSeconds?: number;
  durationSeconds?: number;
  quality?: string;
  errorCode?: string;
  payload?: Record<string, unknown>;
};

// In-memory batch — we flush every 5s or when the batch is full, whichever
// comes first. This avoids one Supabase round-trip per event while still
// delivering timely analytics.
const BATCH_INTERVAL_MS = 5000;
const MAX_BATCH_SIZE = 25;

let queue: PlaybackEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const scheduleFlush = () => {
  if (flushTimer) return;
  flushTimer = setTimeout(flush, BATCH_INTERVAL_MS);
};

const flush = async () => {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (queue.length === 0) return;
  const batch = queue.splice(0, queue.length);
  if (shouldUseMock() || !getSupabase()) {
    if (__DEV__) console.log('[analytics]', batch.map((e) => e.event));
    return;
  }
  try {
    const session = await getSession();
    if (!session) return;
    const rows = batch.map((e) => ({
      user_id: session.userId,
      session_id: e.sessionId,
      drama_id: e.dramaId,
      episode_id: e.episodeId,
      episode_number: e.episodeNumber ?? null,
      event: e.event,
      position_seconds: e.positionSeconds ?? null,
      duration_seconds: e.durationSeconds ?? null,
      quality: e.quality ?? null,
      error_code: e.errorCode ?? null,
      payload: e.payload ?? {},
    }));
    const { error } = await supabase().from('playback_events').insert(rows);
    if (error && __DEV__) console.warn('analytics flush failed', error);
  } catch (e) {
    if (__DEV__) console.warn('analytics flush threw', e);
  }
};

/** Enqueue a playback event. Non-blocking. */
export const track = (event: PlaybackEvent): void => {
  queue.push(event);
  if (queue.length >= MAX_BATCH_SIZE) {
    flush();
  } else {
    scheduleFlush();
  }
};

/** Force-flush pending events, e.g. on player unmount. */
export const flushAnalytics = (): Promise<void> => flush();

/** Random v4-ish session id without pulling in `crypto.randomUUID` polyfill. */
export const createPlaybackSessionId = (): string => {
  const rand = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `${rand()}-${rand()}-${rand()}-${rand()}`;
};
