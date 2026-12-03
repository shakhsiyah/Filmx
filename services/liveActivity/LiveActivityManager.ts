/**
 * Public FilmX Live Activity API. All callers (player screen, drama details,
 * settings) go through this file; native platform differences live in the
 * bridge module `./native`.
 *
 * This is a promo/pre-playback style Live Activity — a dark card with poster,
 * genre tags, fire-emoji CTA line, and a big "Watch" button that deep-links
 * into the player. No per-second updates, no interactive controls.
 */

import { Platform } from 'react-native';
import { getLiveActivitySetting } from './settings';
import type {
  LiveActivityContent,
  LiveActivityUpdate,
  LiveActivityCommand,
  LiveActivityCommandHandler,
} from './LiveActivityTypes';
import { bridge } from './native';

type State = {
  content: LiveActivityContent | null;
};

const state: State = {
  content: null,
};

// Start / end calls run one at a time, in order. Starting waits for the poster
// download, so two quick calls (the player effect can run twice) could both see
// "nothing started yet" and each create an activity, and an end arriving while
// a start is still in flight would find nothing to end and leave it running.
let queue: Promise<unknown> = Promise.resolve();
const serialized = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};

const supportsPlatform = (): boolean => Platform.OS === 'ios' || Platform.OS === 'android';

/** iOS 16.1+ with ActivityKit. */
export const isSupported = async (): Promise<boolean> => {
  if (!supportsPlatform()) return false;
  try {
    return await bridge.isSupported();
  } catch {
    return false;
  }
};

/** User preference + system permission combined. */
export const isEnabled = async (): Promise<boolean> => {
  if (!(await isSupported())) return false;
  if (!getLiveActivitySetting()) return false;
  try {
    return await bridge.hasPermission();
  } catch {
    return false;
  }
};

export const startActivity = (content: LiveActivityContent): Promise<void> =>
  serialized(() => startActivityNow(content));

const startActivityNow = async (content: LiveActivityContent): Promise<void> => {
  const supported = await isSupported();
  const setting = getLiveActivitySetting();
  const permission = supported ? await bridge.hasPermission() : false;
  if (!supported || !setting || !permission) return;
  // Start-over-start = update in place. Prevents duplicate activities.
  if (state.content) {
    await updateActivity({
      posterUrl: content.posterUrl,
      tags: content.tags,
      ctaText: content.ctaText,
      exclusiveBadge: content.exclusiveBadge,
    });
    return;
  }
  try {
    console.log('[live-activity] calling bridge.start with', content);
    await bridge.start(content);
    state.content = content;
    console.log('[live-activity] start succeeded');
  } catch (e) {
    console.warn('[live-activity] start failed', e);
  }
};

export const updateActivity = async (patch: LiveActivityUpdate): Promise<void> => {
  if (!state.content) return;
  const next: LiveActivityContent = { ...state.content, ...patch };
  state.content = next;
  try {
    await bridge.update(next);
  } catch (e) {
    if (__DEV__) console.warn('[live-activity] update failed', e);
  }
};

export const endActivity = (): Promise<void> => serialized(endActivityNow);

const endActivityNow = async (): Promise<void> => {
  if (!state.content) return;
  try {
    await bridge.end();
  } catch (e) {
    if (__DEV__) console.warn('[live-activity] end failed', e);
  }
  state.content = null;
};

/**
 * Subscribe to commands fired from the activity. The promo-style activity
 * uses widgetURL (deep links) for its Watch tap rather than App Intents, so
 * this currently only fires if we later add interactive buttons back.
 */
export const onCommand = (handler: LiveActivityCommandHandler): (() => void) => {
  return bridge.onCommand(async (cmd: LiveActivityCommand) => {
    try {
      await handler(cmd);
    } catch (e) {
      if (__DEV__) console.warn('[live-activity] command handler threw', e);
    }
  });
};

/** Current snapshot of what the native activity is displaying. */
export const getCurrentContent = (): LiveActivityContent | null => state.content;
