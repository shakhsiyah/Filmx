# Tablet / iPad layout

Phones (iPhone and Android phones) are unchanged. Tablets (iPad and Android
tablets) get their own layouts, built with the same theme tokens: black
surfaces, amber brand `#F5B63A`, gold VIP, coin orange, iOS system font, and
the shared radii and spacing.

## How a device is chosen

`lib/useDeviceLayout.ts` treats a device as a tablet when its **shortest side
is 600dp or more** (Android's `sw600dp`; every iPad qualifies, no phone does).
Every screen that has a tablet version does:

```tsx
export default function XRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletX /> : <XScreen />; // XScreen = original phone screen
}
```

## What tablets get

| Screen | Landscape | Portrait |
|---|---|---|
| Tabs | Left sidebar (logo, 5 tabs, coins, VIP card) | Floating top tab pill |
| Home | Hero + Continue panel, 7 posters per row | Full-width hero, 5 per row |
| Discover | Search, filters, genre tiles, 6-column grid | 4-column grid |
| My List | List on the left, selected drama on the right | Same split |
| Drama details | Artwork + actions left, episodes / cast / details right | Stacked |
| Player | 9:16 player centred, info left, episode grid + up next right | Player on top, episode strip below |
| Settings | Sections left, chosen section right | Same split |
| Rewards, Profile | Phone layout, centred at 760pt max | Same |

All tablet code lives in `components/tablet/`.

## Player

The phone player is reused as-is. On tablets it runs inside a 9:16 box:
`components/tablet/playerBridge.tsx` gives it the box size (on phones it gets
the same full-window size as before) and lets the side panels read the current
episode and jump to another. Locking, unlock prompts, ads and progress all
stay in the original player.

## Rotation

- iOS: iPhone stays portrait; iPad allows all four orientations
  (`UISupportedInterfaceOrientations~ipad`).
- Android: the manifest keeps phones in portrait; `MainActivity` switches to
  `SCREEN_ORIENTATION_FULL_USER` when the shortest side is 600dp or more.
- `plugins/withTabletRotation.js` re-applies both after `expo prebuild`.
