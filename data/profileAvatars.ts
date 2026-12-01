// Bundled preset avatar library. 12 presets split 6/6:
//   - 6 "human" cartoons (DiceBear big-smile) for adult profiles
//   - 6 "kids" cartoon faces (DiceBear fun-emoji) for a playful tone
//
// We only store the key in the DB (account_profiles.avatar_key). The client
// resolves the key to the actual PNG at render time — so swapping the asset
// files later doesn't require any backfill.
//
// `bg` is kept for a fallback coloured tile if the image fails to load; the
// `emoji` field is a last-resort if the Image component itself errors out.

import type { ImageSourcePropType } from 'react-native';

export type AvatarPreset = {
  key: string;
  image: ImageSourcePropType;
  emoji: string;    // fallback glyph
  bg: string;       // fallback bg hex (no #)
  variant: 'human' | 'kids';
};

// NOTE: require() calls must be literal strings at build time for Metro to
// bundle the assets — do not DRY this into a loop.
export const PROFILE_AVATARS: AvatarPreset[] = [
  // --- Humans (big-smile) -------------------------------------------------
  { key: 'default', image: require('../assets/avatars/default.png'), emoji: '🙂', bg: '7A7A7A', variant: 'human' },
  { key: 'star',    image: require('../assets/avatars/star.png'),    emoji: '⭐', bg: 'E6B800', variant: 'human' },
  { key: 'moon',    image: require('../assets/avatars/moon.png'),    emoji: '🌙', bg: '6B5CF6', variant: 'human' },
  { key: 'music',   image: require('../assets/avatars/music.png'),   emoji: '🎵', bg: 'C13A9E', variant: 'human' },
  { key: 'crown',   image: require('../assets/avatars/crown.png'),   emoji: '👑', bg: 'B38600', variant: 'human' },
  { key: 'rocket',  image: require('../assets/avatars/rocket.png'),  emoji: '🚀', bg: '9B51E0', variant: 'human' },

  // --- Kids (fun-emoji) ---------------------------------------------------
  { key: 'sun',     image: require('../assets/avatars/sun.png'),     emoji: '☀️', bg: 'F28B30', variant: 'kids' },
  { key: 'fire',    image: require('../assets/avatars/fire.png'),    emoji: '🔥', bg: 'E04A3B', variant: 'kids' },
  { key: 'wave',    image: require('../assets/avatars/wave.png'),    emoji: '🌊', bg: '2E90FA', variant: 'kids' },
  { key: 'leaf',    image: require('../assets/avatars/leaf.png'),    emoji: '🌿', bg: '2E9F6A', variant: 'kids' },
  { key: 'game',    image: require('../assets/avatars/game.png'),    emoji: '🎮', bg: '3B4CE0', variant: 'kids' },
  { key: 'kids',    image: require('../assets/avatars/kids.png'),    emoji: '🧸', bg: 'D97C9A', variant: 'kids' },
];

export const getAvatar = (key: string): AvatarPreset =>
  PROFILE_AVATARS.find((a) => a.key === key) ?? PROFILE_AVATARS[0];
