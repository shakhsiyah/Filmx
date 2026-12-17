// JS surface for the native WidgetStore iOS module. Writes drama metadata
// into the shared App Group so the home-screen widgets (Continue Watching,
// My List) can render real posters. See ios/OriginMax/WidgetStore.swift
// and ios/FilmXWidgets/WidgetShared.swift for the native side.
//
// All methods are safe to call from Android — they become no-ops.

import { NativeModules } from 'react-native';

type WidgetModule = {
  setLastWatched(payload: Record<string, unknown>): Promise<void>;
  setMyListTop(payload: Record<string, unknown>): Promise<void>;
  removeFromMyList(dramaId: string): Promise<void>;
  clearMyList(): Promise<void>;
  clearAll(): Promise<void>;
};

// Same module name on iOS (`WidgetStore` Swift class) and Android
// (`WidgetStoreModule.getName() = "WidgetStore"`). Returns null on platforms
// where the module wasn't linked (e.g. web) so callers can no-op.
const WidgetStore = (NativeModules.WidgetStore as WidgetModule | undefined) ?? null;

export type WidgetDrama = {
  dramaId: string;
  title: string;
  posterUrl?: string;
  episodeNumber?: number;
  /** Optional deep link; widget falls back to `filmx://drama/<dramaId>`. */
  deepLink?: string;
};

function available(): boolean {
  return WidgetStore !== null;
}

/** Strip null/undefined so JSONSerialization on the Swift side stays strict. */
function compact(drama: WidgetDrama): Record<string, unknown> {
  const out: Record<string, unknown> = { dramaId: drama.dramaId, title: drama.title };
  if (drama.posterUrl) out.posterUrl = drama.posterUrl;
  if (typeof drama.episodeNumber === 'number') out.episodeNumber = drama.episodeNumber;
  if (drama.deepLink) out.deepLink = drama.deepLink;
  return out;
}

export async function setLastWatched(drama: WidgetDrama): Promise<void> {
  if (!available()) return;
  try {
    await WidgetStore!.setLastWatched(compact(drama));
  } catch (err) {
    // Non-fatal — widget just stays on its previous entry.
    console.warn('[widgetStore] setLastWatched failed:', err);
  }
}

export async function setMyListTop(drama: WidgetDrama): Promise<void> {
  if (!available()) return;
  try {
    await WidgetStore!.setMyListTop(compact(drama));
  } catch (err) {
    console.warn('[widgetStore] setMyListTop failed:', err);
  }
}

/** Drop a single drama from the My List LRU (called when the user
 *  un-favourites). Leaves the rest of the list intact so the widget keeps
 *  showing the next saved drama. */
export async function removeFromMyList(dramaId: string): Promise<void> {
  if (!available()) return;
  try {
    await WidgetStore!.removeFromMyList(dramaId);
  } catch (err) {
    console.warn('[widgetStore] removeFromMyList failed:', err);
  }
}

export async function clearMyList(): Promise<void> {
  if (!available()) return;
  try {
    await WidgetStore!.clearMyList();
  } catch (err) {
    console.warn('[widgetStore] clearMyList failed:', err);
  }
}

/** Sign-out hook — removes every key so the next user doesn't inherit state. */
export async function clearWidgetStore(): Promise<void> {
  if (!available()) return;
  try {
    await WidgetStore!.clearAll();
  } catch (err) {
    console.warn('[widgetStore] clearAll failed:', err);
  }
}
