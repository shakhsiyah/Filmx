# Filmx

Premium short-drama streaming app. Netflix-inspired UI, DramaBox / ReelShort-inspired vertical player, episode unlocking, coins, VIP. UI-only build — no backend yet.

## Stack

- **Expo SDK 52** (new architecture enabled)
- **Expo Router v4** (typed routes)
- **TypeScript** (strict)
- **expo-video** (vertical player)
- **React Native Reanimated 3** (animations)
- **React Native Gesture Handler**
- **Zustand** (lightweight client state)
- **expo-image**, **expo-blur**, **expo-linear-gradient**, **expo-haptics**, **react-native-svg**

## Getting started

```sh
npm install
npx expo start
```

The app boots into a splash screen that routes to onboarding → login on first run, or directly to the Home tab if already authed (default for review).

## Repository assessment (initial)

The repo was essentially empty — only `README.md` (title) and `.git/` with an initial commit. There was no prior Expo scaffolding, package.json, screens, components, themes, or dependencies to preserve, so this is a fresh scaffold from scratch. No existing functionality was removed.

## Architecture

```
app/              # Expo Router file-based routing
  _layout.tsx     # Root Stack with nested groups
  index.tsx       # Redirects to /splash
  splash.tsx      # Animated splash → auth / tabs
  (auth)/         # Onboarding + login + register + password reset
  (tabs)/         # 5-tab main app (home / discover / rewards / mylist / profile)
  drama/[id].tsx  # Drama details
  player.tsx      # Full-screen vertical player (modal, no tab bar)
  coin-store.tsx  # Coin wallet + packages
  vip.tsx         # VIP subscription tiers
  purchase-history.tsx
  search.tsx
  notifications.tsx
  settings.tsx

components/
  ui/             # Primitives: Text, Button, Screen, Skeleton, Badge, Chip, SectionHeader, ProgressBar, TextField, Divider
  drama/          # Domain: DramaCard, Carousel, CarouselSection, HeroBanner, Top10Card,
                  # ContinueWatchingCard, EpisodeRow, SearchBar, CoinPill, TopBar
  player/         # PlayerEpisode (one vertical episode within the pager)

data/
  types.ts        # Drama, Episode, User, CoinPackage, VipPlan, etc.
  images.ts       # Placeholder image URL builders (picsum / pravatar)
  mock/
    dramas.ts     # 22 realistic drama entries with genres, cast, metadata
    episodes.ts   # Episode generator (free / coin / VIP access rules)
    user.ts       # Current user, watchlist, favourites, coin txns, rewards, VIP plans, notifications
  index.ts        # Unified query layer (swap for Supabase / Payload later)

store/
  useAppStore.ts  # Zustand store: auth, favourites, watchlist, coin spend, unlocks, VIP

theme/
  colors.ts       # Deep-black palette, brand crimson, gold VIP accent, gradients
  typography.ts   # Display → caption / overline type scale
  spacing.ts      # Spacing, radii, shadows
  index.ts        # Combined theme object + screen / layout tokens
```

### Design system

- **Palette:** Deep black `#000` + charcoal surfaces (`#141418`, `#1C1C21`), crimson brand `#E50914`, gold VIP `#F5C542`, coin orange `#FFB800`.
- **Typography:** Platform system font with an 8-step scale from `display` to `small` / `overline`.
- **Radii / spacing:** Centralised in `theme/spacing.ts`, consumed via tokens (`spacing.lg`, `radius.md`).
- **Elevation:** Three shadow presets: `card`, `hero`, `subtle`.
- **Motion:** Standard / accelerate / decelerate easings, three durations.
- **Loading / skeleton:** `Skeleton` primitive uses Reanimated opacity shimmer.

### Navigation

| Group | Routes |
|-------|--------|
| Root | `/splash`, `/`, `/coin-store`, `/vip`, `/purchase-history`, `/search`, `/notifications`, `/settings`, `/drama/[id]`, `/player` |
| `(auth)` | `/onboarding`, `/login`, `/register`, `/password-reset` |
| `(tabs)` | `/home`, `/discover`, `/rewards`, `/mylist`, `/profile` |

- Player opens as a full-screen modal (no tab bar).
- Coin store, VIP, search, drama details, notifications, purchase history, and settings are stack siblings so they can be launched from any tab.

### Mock data

- 22 dramas across every required genre (Romance, Billionaire, CEO, Revenge, Werewolf, Fantasy, Thriller, Family, Historical, Comedy, Action, Mystery).
- Episodes generated per drama (first 5 free, scattered VIP exclusives, rest coin-locked at 15 coins).
- Sample playable videos sourced from Google's public GTV videos bucket — swap for Cloudflare R2 streaming later.
- All image URLs are seeded (`picsum.photos` / `pravatar`), so the same drama always shows the same artwork.

## Screens implemented

| Area | Screens |
|------|---------|
| Onboarding | Splash (animated logo + brand), 3-slide onboarding carousel, Login, Register (with Terms checkbox + social buttons), Password reset (with success state) |
| Tabs | Home (hero, top-10, trending, continue watching, exclusives, because-you-watched, genres), Discover (search entry, trending/popular/recent, genre grid, filter + sort chips, result grid, curated rails), Rewards (streak + daily check-in grid, task list, referral card, achievements, history), My List (6 sub-tabs: favorites / watchlist / continue / history / purchased / unlocked), Profile (hero stats, coin + VIP cards, settings rows, logout, delete account) |
| Drama | Drama details (cinematic hero, action rail, episodes with Free / VIP / Coin / Unlocked badges, Cast / Details tabs, Similar dramas) |
| Player | Full-screen 9:16 pager, swipe up/down for next/previous episode, tap-to-pause, progress bar, side action rail (Like / Save / Comments / Share / Episodes), locked overlay prompting coin or VIP unlock, Settings sheet (quality + subtitles), Episodes grid sheet, loading + error + retry states, auto-next on episode end |
| Monetization | Coin Store (balance hero, 6 packages with "Popular" / "Best Value" ribbons, VIP teaser, recent transactions), VIP (gold hero, 6 perks grid, 3-tier plans with featured highlight, restore purchases), Purchase History (stats summary + filter chips) |
| Secondary | Search (trending / popular / recent / genres + result grid), Notifications (filter chips, unread dot, read state), Settings (account / playback / notifications / language / privacy / support / account-actions with switches and confirmations) |

## Components created

### UI primitives
`Text`, `Button` (primary / gold gradient / secondary / outline / ghost), `Screen`, `Skeleton`, `Badge` (vip / coin / free / new / top / danger tones), `Chip`, `SectionHeader`, `ProgressBar`, `Divider`, `TextField` (with password toggle, error state).

### Drama components
`DramaCard` (poster / posterLarge / wide / continue variants), `Carousel`, `CarouselSection`, `HeroBanner`, `Top10Card` (large outline-number ranked card), `ContinueWatchingCard`, `EpisodeRow` (with Free/VIP/Coin/Unlocked badging), `SearchBar`, `CoinPill`, `TopBar`.

### Player
`PlayerEpisode` — one episode within the vertical pager. Owns an `expo-video` player, autoplay on activation, auto-pause when scrolled off, loading/error/retry overlay, locked state with unlock prompt, side action rail, bottom info block with progress.

## Dependencies added

Runtime:
- `expo`, `expo-router`, `expo-linking`, `expo-constants`, `expo-status-bar`, `expo-system-ui`, `expo-font`, `expo-splash-screen`, `expo-video`, `expo-haptics`, `expo-blur`, `expo-image`, `expo-linear-gradient`, `expo-secure-store`
- `react`, `react-native`
- `react-native-reanimated`, `react-native-gesture-handler`, `react-native-safe-area-context`, `react-native-screens`, `react-native-svg`
- `@react-native-async-storage/async-storage`
- `@expo/vector-icons`
- `zustand`

Dev:
- `@babel/core`, `@types/react`, `typescript`

## What is intentionally mocked (and ready to swap)

Per Phase 1 scope, none of these are implemented in this build:

- **No Supabase / Payload CMS integration** — all data flows through `data/index.ts` as pure functions over typed mocks. Replace each function body with a fetch to the real backend when wiring it up; the UI will not need to change.
- **No Cloudflare R2 streaming** — videos point at Google's public GTV sample bucket.
- **No RevenueCat / real IAP** — "Buy" buttons show a confirm alert and add coins to the local Zustand store so the UI flows end-to-end.
- **No persisted auth** — the store boots with `authed: true` for review convenience, but the splash / onboarding / login screens exist and route correctly if you flip the flag.

## Verification checklist

- [x] All required screens implemented (see table above)
- [x] 5-tab bottom navigation with iOS blur / Android solid tab bar
- [x] Player opens full-screen without the tab bar (via `presentation: 'fullScreenModal'`)
- [x] Episode access states (Free / Locked / VIP / Unlocked) all visually distinguished
- [x] Vertical pager works with swipe up/down for episode navigation
- [x] Loading, error, and empty states included
- [x] Loading skeleton primitive available
- [x] Coin unlock flow wired end-to-end (confirm → spend → mark unlocked)
- [x] VIP activation wired end-to-end (confirm → activate → VIP episodes unlock)
- [x] Favourite / watchlist toggles persist in Zustand across the session
- [x] Search, filter, and genre-driven navigation all working against mock data
- [x] No reliance on a backend — safe to run against mocks for UI review

## Backend integration (Phase 2)

Backend code lives in two places:

- **Supabase** — user data, auth, RLS. SQL migrations in [`supabase/`](./supabase/README.md).
- **Filmx-cms** — Payload CMS 3 for the content catalog, in the sibling repo [`shakhsiyah/Filmx-cms`](https://github.com/shakhsiyah/Filmx-cms).

### Mobile → backend wiring

The app has a service layer at `services/*` that wraps Supabase + Payload calls:

| Module | Purpose |
|--------|---------|
| `services/auth.ts` | Sign in / sign up / session / auth state |
| `services/content.ts` | Dramas, episodes, search (Payload REST) |
| `services/user.ts` | Profile, preferences, device registration |
| `services/viewing.ts` | Watch history, watchlist, likes, reviews |
| `services/monetisation.ts` | Wallet, coin transactions, episode unlocks, coin packages |
| `services/rewards.ts` | Task catalog, daily check-in, claim |
| `services/notifications.ts` | Notification inbox + mark-read |

Each service checks `shouldUseMock()` first and returns in-memory fixtures when
either (a) the mock flag is on, or (b) env vars are missing. **The app runs
today with zero backend configured.**

### Env vars

Copy `.env.example` to `.env` and fill in:

```sh
EXPO_PUBLIC_USE_MOCK_DATA=true        # flip to false once Supabase + Payload are reachable
EXPO_PUBLIC_SUPABASE_URL=...          # https://<ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=...     # anon key — safe in the client
EXPO_PUBLIC_PAYLOAD_URL=...           # https://cms.filmx.example (no trailing slash)
```

**Never put the Supabase service-role key or Payload admin JWT secret here.**
Those live only on the server.

### Install new dependencies

Phase 2 added `@supabase/supabase-js` and `react-native-url-polyfill`. Run:

```sh
bun install    # or npm install / pnpm install
# iOS pods must be re-installed after dependency changes:
cd ios && pod install && cd ..
```

### Switching from mock to real

1. Deploy `Filmx-cms` (see its README).
2. Apply Supabase migrations (see `supabase/README.md`).
3. Set the four env vars above.
4. Set `EXPO_PUBLIC_USE_MOCK_DATA=false` and reload.
5. The app will hydrate watchlist / favorites / unlocks / wallet from Supabase
   on boot (via `useAppStore.hydrateFromServices`). Drama catalog + episodes
   stream from Payload on demand.

### Still not done

- Hydrate hook isn't automatically called yet — needs to be invoked from the
  root layout once auth is wired up end-to-end.
- Login / register screens still use mock sign-in. Hook them to
  `services/auth.ts` when ready.
- IAP receipts (App Store / Play Store) need an Edge Function to validate and
  credit the coin ledger — not built yet.
- VIP expiry cron job — not built yet.
- Video streaming black-screen fix (from the earlier debug session) is still
  pending the `cd ios && rm -rf Pods Podfile.lock build && pod install` reset.
