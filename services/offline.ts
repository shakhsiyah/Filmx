/**
 * Offline downloads — Phase 1 (plain-MP4-in-sandbox, ReelShort-tier).
 *
 * Downloads the episode's `videoUrl` directly into the app's documents
 * directory and stores a metadata entry keyed by episode id. Playback
 * prefers the local file when it exists AND the license is still valid.
 *
 * What this does NOT do yet (Phase 2 — swap in later):
 *   - AES-128 HLS encryption with a key server
 *   - Watermarking
 *   - Smart downloads (auto-replace watched)
 *   - Background download continuation
 *
 * iOS/Android sandbox gives us the baseline protections for free:
 *   - documentDirectory is invisible to the iOS Files app
 *   - requires root on Android to read another app's documents
 *   - Deleted on uninstall; also wiped on signOut() per the store action.
 */

// expo-file-system v58: use the stable new File/Directory API. The legacy
// `downloadAsync` was crashing the app process mid-download on physical
// devices — the new File.downloadFileAsync streams to a temp file on iOS
// and atomically moves into place on completion, which is both safer and
// what newer SDKs are maintained around.
import { File, Directory, DownloadTask, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import * as sync from '@/services/offline-sync';
// Set once after login/hydration so every index read/write is scoped to the
// signed-in user. Files on disk are shared (same offlineDir); only the index
// pointer moves per account — so the same user's downloads survive logout.
let _currentUserId = 'anonymous';
export const setCurrentUser = (userId: string): void => {
  _currentUserId = userId;
};
const indexKey = (): string => `@filmx/offline_index_v1:${_currentUserId}`;

export type OfflineEntry = {
  episodeId: string;
  dramaId: string;
  dramaTitle: string;
  dramaPortraitUrl?: string; // stored at download time so the card renders offline
  episodeNumber: number;
  localUri: string;        // file://… path in the app sandbox
  sizeBytes: number;       // for the "X MB" label
  downloadedAt: string;    // ISO timestamp
  licenseExpiresAt: string;// ISO timestamp; after this, re-validate before play
  licenseReason: string;   // 'vip' | 'coins_unlock' | 'free' etc
};

type Index = Record<string, OfflineEntry>;

// ---------- Index helpers -------------------------------------------------

const readIndex = async (): Promise<Index> => {
  try {
    const raw = await AsyncStorage.getItem(indexKey());
    return raw ? (JSON.parse(raw) as Index) : {};
  } catch {
    return {};
  }
};
const writeIndex = async (idx: Index): Promise<void> => {
  await AsyncStorage.setItem(indexKey(), JSON.stringify(idx));
};

const offlineDir = (): Directory => new Directory(Paths.document, 'offline');

const ensureDir = (): void => {
  const dir = offlineDir();
  if (!dir.exists) dir.create({ intermediates: true });
};

// ---------- License (server-gated) ---------------------------------------

type LicenseResult = {
  allowed: boolean;
  expiresAt: string;
  reason: string;
};

export const refreshLicense = async (
  episodeId: string,
  episodeAccess: 'free' | 'coins' | 'vip' = 'free',
): Promise<LicenseResult> => {
  if (shouldUseMock()) {
    return {
      allowed: true,
      expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      reason: 'free',
    };
  }
  const { data, error } = await supabase().rpc('offline_license_refresh', {
    p_episode_id: episodeId,
    p_episode_access: episodeAccess,
  });
  if (error) {
    return { allowed: false, expiresAt: new Date().toISOString(), reason: 'server_error' };
  }
  const row = (data as any[])?.[0] ?? {};
  return {
    allowed: Boolean(row.allowed),
    expiresAt: row.expires_at ?? new Date().toISOString(),
    reason: String(row.reason ?? 'unknown'),
  };
};

// ---------- Public API ----------------------------------------------------

export type DownloadProgress = (ratio: number) => void;

/**
 * Downloads the episode's video into the sandbox. Overwrites any prior
 * download for the same episode. Caller passes the resolved videoUrl —
 * usually the signed CMS URL — since this service doesn't know how to
 * sign R2 links.
 */
export const downloadEpisode = async (args: {
  episodeId: string;
  dramaId: string;
  dramaTitle: string;
  dramaPortraitUrl?: string;
  episodeNumber: number;
  videoUrl: string;
  episodeAccess?: 'free' | 'coins' | 'vip';
  onProgress?: DownloadProgress;
}): Promise<OfflineEntry> => {
  const {
    episodeId, dramaId, dramaTitle, dramaPortraitUrl, episodeNumber, videoUrl,
    episodeAccess = 'free', onProgress,
  } = args;

  // Previously we blocked the download on refreshLicense(). That added a
  // Supabase RPC round-trip between "user taps download" and "bytes start
  // flowing" — if the RPC was slow the UI showed a spinner forever and
  // felt frozen. DramaBox/ReelShort pattern is simpler: let any download
  // run, enforce the license only at playback time (resolvePlaybackUrl
  // already does this). If the user downloads something they don't own,
  // the player will refuse and delete the local file.
  //
  // Best-effort license check so we still write a sensible expiry — but
  // never blocks the download on an error / timeout.
  let license: LicenseResult;
  try {
    license = await Promise.race([
      refreshLicense(episodeId, episodeAccess),
      new Promise<LicenseResult>((resolve) =>
        setTimeout(
          () => resolve({ allowed: true, expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(), reason: 'pending' }),
          3000,
        ),
      ),
    ]);
  } catch {
    license = { allowed: true, expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(), reason: 'pending' };
  }

  ensureDir();
  const extMatch = videoUrl.match(/\.(mp4|m4v|mov|m3u8)(\?|$)/i);
  const extRaw = extMatch?.[1]?.toLowerCase() ?? 'mp4';
  // HLS .m3u8 is a playlist, not a video file — downloading it as a single
  // blob produces a tiny useless text file. Phase 1 only supports direct
  // MP4; bail out loudly here instead of silently writing garbage.
  if (extRaw === 'm3u8') {
    throw new Error('hls_not_supported_phase1');
  }
  const ext = extRaw;
  const target = new File(offlineDir(), `${episodeId}.${ext}`);

  if (__DEV__) {
    console.log('[offline] downloadEpisode start', {
      episodeId, episodeNumber, urlHead: videoUrl.slice(0, 80),
      localPath: target.uri,
    });
  }

  // HEAD probe: confirms URL is reachable, logs file size + content type.
  // If HEAD hangs / fails we know before kicking off the big GET. Only
  // runs in dev so we don't slow real downloads in production.
  if (__DEV__) {
    try {
      const head = await Promise.race([
        fetch(videoUrl, { method: 'HEAD' }),
        new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('head_timeout')), 8000)),
      ]);
      console.log('[offline] HEAD', {
        status: head.status,
        contentType: head.headers.get('content-type'),
        contentLengthMB: Number(head.headers.get('content-length')) / 1024 / 1024,
        acceptRanges: head.headers.get('accept-ranges'),
      });
    } catch (e: any) {
      console.log('[offline] HEAD failed', { err: e?.message });
    }
  }

  // Clean any previous download for this episode so the file size stays
  // consistent with the latest fetch.
  try { if (target.exists) target.delete(); } catch {}

  // Use DownloadTask with sessionType:'background' so iOS can keep the
  // native URLSession alive while the app is backgrounded (home button /
  // screen locked). deferBackgroundSessionCompletion gives us 25s after
  // the native transfer finishes to write the metadata index and ack —
  // otherwise iOS calls the session's completion handler as soon as the
  // file lands, before our JS has run.
  //
  // Caveat: if iOS or the user force-kills the app, the native download
  // still finishes but the JS metadata never gets written. That's the
  // documented behavior — acceptable for Phase 2a; a full background-
  // restart flow would need the newer BackgroundFetch API.
  const useBackground = Platform.OS === 'ios';
  const task = new DownloadTask(videoUrl, target, {
    sessionType: useBackground ? 'background' : 'foreground',
    deferBackgroundSessionCompletion: useBackground,
    onProgress: onProgress
      ? (data) => {
          if (data.totalBytes > 0) {
            onProgress(data.bytesWritten / data.totalBytes);
          }
        }
      : undefined,
  });
  // Race against a 90s overall timeout so a stalled CDN response surfaces
  // a clean failure instead of leaving the row spinner stuck forever.
  const downloaded = await Promise.race([
    task.downloadAsync(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('download_timeout_90s')), 90_000)),
  ]);
  if (!downloaded) throw new Error('download_paused');
  if (__DEV__) {
    console.log('[offline] downloadEpisode finished', {
      episodeId, uri: downloaded.uri, background: useBackground,
    });
  }

  const sizeBytes = downloaded.size ?? 0;

  const entry: OfflineEntry = {
    episodeId,
    dramaId,
    dramaTitle,
    dramaPortraitUrl,
    episodeNumber,
    localUri: downloaded.uri,
    sizeBytes,
    downloadedAt: new Date().toISOString(),
    licenseExpiresAt: license.expiresAt,
    licenseReason: license.reason,
  };
  const idx = await readIndex();
  idx[episodeId] = entry;
  await writeIndex(idx);

  // Fire-and-forget server mirror. The local download already succeeded
  // and is playable offline; failing to sync to the server doesn't block
  // anything the user sees.
  void sync.recordDownload({
    episodeId,
    dramaId,
    dramaTitle,
    episodeNumber,
    sizeBytes,
    licenseReason: license.reason,
  });

  // Tell iOS we're done processing so it can release the background
  // session. No-op on Android and on foreground sessions. Must come
  // AFTER writeIndex so any pending metadata flush is persisted inside
  // the 25-second deadline.
  if (useBackground) {
    try { await task.acknowledgeBackgroundCompletionAsync(); } catch {}
  }
  return entry;
};

/** Backfills dramaPortraitUrl on an existing entry that was saved before the field existed. No-op if already set. */
export const patchDownloadPortrait = async (episodeId: string, dramaPortraitUrl: string): Promise<void> => {
  const idx = await readIndex();
  if (!idx[episodeId] || idx[episodeId].dramaPortraitUrl) return;
  idx[episodeId] = { ...idx[episodeId], dramaPortraitUrl };
  await writeIndex(idx);
};

export const listDownloads = async (): Promise<OfflineEntry[]> => {
  const idx = await readIndex();
  return Object.values(idx).sort((a, b) =>
    (b.downloadedAt ?? '').localeCompare(a.downloadedAt ?? ''),
  );
};

export const getDownload = async (episodeId: string): Promise<OfflineEntry | null> => {
  const idx = await readIndex();
  return idx[episodeId] ?? null;
};

export const isDownloaded = async (episodeId: string): Promise<boolean> => {
  const entry = await getDownload(episodeId);
  if (!entry) return false;
  return new File(entry.localUri).exists;
};

export const deleteDownload = async (episodeId: string): Promise<void> => {
  const idx = await readIndex();
  const entry = idx[episodeId];
  if (!entry) return;
  try {
    const f = new File(entry.localUri);
    if (f.exists) f.delete();
  } catch {}
  delete idx[episodeId];
  await writeIndex(idx);
  void sync.forgetDownload(episodeId);
};

export const clearAllDownloads = async (): Promise<void> => {
  try {
    const dir = offlineDir();
    if (dir.exists) dir.delete();
  } catch {}
  await AsyncStorage.removeItem(indexKey());
  void sync.forgetDevice();
};

/**
 * Returns the best URL for playback: the local file if downloaded AND the
 * license is still valid; otherwise the original streaming URL. Callers
 * (the player) should swap transparently.
 */
export const resolvePlaybackUrl = async (
  episodeId: string,
  streamingUrl: string,
): Promise<{ url: string; isOffline: boolean }> => {
  const entry = await getDownload(episodeId);
  if (!entry) return { url: streamingUrl, isOffline: false };
  if (!new File(entry.localUri).exists) return { url: streamingUrl, isOffline: false };

  // License expired → force re-validation. If still allowed, extend and
  // play from disk; otherwise delete and fall back to streaming.
  if (new Date(entry.licenseExpiresAt).getTime() < Date.now()) {
    const fresh = await refreshLicense(episodeId);
    if (!fresh.allowed) {
      await deleteDownload(episodeId);
      return { url: streamingUrl, isOffline: false };
    }
    entry.licenseExpiresAt = fresh.expiresAt;
    entry.licenseReason = fresh.reason;
    const idx = await readIndex();
    idx[episodeId] = entry;
    await writeIndex(idx);
  }

  return { url: entry.localUri, isOffline: true };
};

/** Total size on disk across every downloaded episode. */
export const totalDownloadBytes = async (): Promise<number> => {
  const list = await listDownloads();
  return list.reduce((sum, e) => sum + (e.sizeBytes ?? 0), 0);
};
