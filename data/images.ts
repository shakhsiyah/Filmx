// Royalty-free placeholder image sources. Uses picsum.photos with seeded slugs so
// the same drama shows the same poster across runs. Swap for real CDN URLs later.

export const posterFor = (seed: string, w = 400, h = 600) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}-poster/${w}/${h}`;

export const portraitFor = (seed: string, w = 540, h = 960) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}-portrait/${w}/${h}`;

export const backdropFor = (seed: string, w = 1200, h = 675) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}-backdrop/${w}/${h}`;

export const avatarFor = (seed: string, size = 160) =>
  `https://i.pravatar.cc/${size}?u=${encodeURIComponent(seed)}`;

export const thumbFor = (seed: string, w = 320, h = 180) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}-thumb/${w}/${h}`;
