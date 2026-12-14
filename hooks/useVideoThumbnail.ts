import { useEffect, useState } from 'react';
import { NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const memCache = new Map<string, string>();
const STORAGE_PREFIX = '@vidthumb:';

// Module-level guard: runs once at import time. If the native module isn't
// linked (e.g. Expo Go or unbuilt binary), _create stays null and all
// thumbnail generation is silently skipped — no crash, card falls back to poster.
let _create: ((opts: { url: string; timeStamp: number; format: string }) => Promise<{ path: string }>) | null = null;
if (NativeModules.CreateThumbnail) {
  try {
    _create = require('react-native-create-thumbnail').createThumbnail;
  } catch {
    _create = null;
  }
}

function cacheKey(episodeId: string, progressSeconds: number): string {
  return `${episodeId}:${Math.round(progressSeconds / 15) * 15}`;
}

export function useVideoThumbnail(
  videoUrl: string | number | undefined,
  episodeId: string,
  progressSeconds: number,
): string | undefined {
  const [path, setPath] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!_create) return;
    if (!videoUrl || typeof videoUrl !== 'string') return;
    if (progressSeconds <= 0) return;

    const key = cacheKey(episodeId, progressSeconds);
    const hit = memCache.get(key);
    if (hit) { setPath(hit); return; }

    let cancelled = false;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_PREFIX + key);
        if (stored) {
          memCache.set(key, stored);
          if (!cancelled) setPath(stored);
          return;
        }
      } catch {}
      try {
        const result = await _create!({ url: videoUrl, timeStamp: progressSeconds * 1000, format: 'jpeg' });
        const filePath = result.path;
        memCache.set(key, filePath);
        AsyncStorage.setItem(STORAGE_PREFIX + key, filePath).catch(() => {});
        if (!cancelled) setPath(filePath);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [videoUrl, episodeId, progressSeconds]);

  return path;
}
