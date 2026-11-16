import { Asset } from 'expo-asset';

// Local placeholder video. Required at the top level so Metro bundles it.
const PLACEHOLDER_VIDEO_MODULE = require('../assets/place.mp4');

/**
 * Resolves the bundled MP4 to a URI string synchronously.
 *
 * Why not pass the `require()` module id directly to `useVideoPlayer`?
 * On iOS + the new architecture, `expo-video` silently fails to attach a
 * `contentLayer` to its `AVPlayerLayer` when given a bare asset id — audio
 * plays but the frame stays black. `Asset.fromModule(x).uri` returns the
 * URI immediately (Metro embeds it at bundle time), which AVPlayer accepts.
 */
export const PLACEHOLDER_VIDEO_URI: string = Asset.fromModule(PLACEHOLDER_VIDEO_MODULE).uri;

// Warm the local cache so native playback uses the local copy when available.
Asset.loadAsync(PLACEHOLDER_VIDEO_MODULE).catch(() => {});

// Kept for anywhere that still needs the raw module id.
export const PLACEHOLDER_VIDEO = PLACEHOLDER_VIDEO_MODULE;

export const placeholderPoster = (seed: string, w = 540, h = 960) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}-poster/${w}/${h}`;
