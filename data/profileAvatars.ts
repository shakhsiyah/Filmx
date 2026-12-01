// Bundled preset avatar library. We store only the key in the DB (avatar_key
// column on profiles) so swapping the visual later — moving to real images,
// a Lottie set, or user uploads — doesn't require backfilling. The client
// looks up emoji + background colour by key.

export type AvatarPreset = {
  key: string;
  emoji: string;
  bg: string; // hex without # — use as `#${bg}`
};

export const PROFILE_AVATARS: AvatarPreset[] = [
  { key: 'default',  emoji: '🙂', bg: '7A7A7A' },
  { key: 'star',     emoji: '⭐', bg: 'E6B800' },
  { key: 'fire',     emoji: '🔥', bg: 'E04A3B' },
  { key: 'wave',     emoji: '🌊', bg: '2E90FA' },
  { key: 'moon',     emoji: '🌙', bg: '6B5CF6' },
  { key: 'sun',      emoji: '☀️', bg: 'F28B30' },
  { key: 'leaf',     emoji: '🌿', bg: '2E9F6A' },
  { key: 'music',    emoji: '🎵', bg: 'C13A9E' },
  { key: 'game',     emoji: '🎮', bg: '3B4CE0' },
  { key: 'crown',    emoji: '👑', bg: 'B38600' },
  { key: 'rocket',   emoji: '🚀', bg: '9B51E0' },
  { key: 'popcorn',  emoji: '🍿', bg: 'C77F3A' },
  { key: 'kids',     emoji: '🧸', bg: 'D97C9A' },
];

export const getAvatar = (key: string): AvatarPreset =>
  PROFILE_AVATARS.find((a) => a.key === key) ?? PROFILE_AVATARS[0];
