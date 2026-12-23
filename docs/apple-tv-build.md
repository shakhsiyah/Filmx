# Apple TV (tvOS) build — workflow

Apple TV shares the entire JavaScript codebase with Android TV; the only
differences are the native build toolchain (react-native-tvos fork) and a
handful of podspecs that need patching under pnpm. Everything in this doc
was validated to the point of a clean `pod install`; the final step —
building the IPA and running on a real Apple TV or tvOS simulator — must
happen on your Mac.

## Prerequisites

- macOS with Xcode 15+ installed (tvOS SDK comes with it)
- Apple Developer account (a free Apple ID works for simulator builds)
- Project checked out on your Mac
- `pnpm` installed globally

## Setup (one-time)

1. **Install dependencies with the TV fork swapped in**
   ```bash
   EXPO_TV=1 EXPO_TV_PLATFORM=ios pnpm install
   ```
   This triggers `.pnpmfile.cjs` to swap `react-native` →
   `react-native-tvos@0.88.1-0`. The post-install `patch-tv-podspecs.js`
   automatically patches RNSVG + expo-router for pnpm/tvOS compatibility.

2. **Clean tvOS prebuild**
   ```bash
   EXPO_TV=1 EXPO_PUBLIC_TV=1 EXPO_TV_PLATFORM=ios pnpm expo prebuild --platform ios --clean
   ```
   Runs `withTVConfigIOSOnly` (which invokes `@react-native-tvos/config-tv`)
   and generates the tvOS Xcode target.

3. **CocoaPods install** (if prebuild doesn't do it automatically)
   ```bash
   cd ios
   REACT_NATIVE_NODE_MODULES_DIR="$(pwd)/../node_modules" pod install --repo-update
   ```
   The `REACT_NATIVE_NODE_MODULES_DIR` export is belt-and-braces alongside
   the RNSVG patch.

## Running on tvOS simulator

```bash
EXPO_TV=1 EXPO_PUBLIC_TV=1 EXPO_TV_PLATFORM=ios pnpm expo run:ios \
  --scheme OriginMax --device "Apple TV"
```

If Expo CLI doesn't list an Apple TV simulator, open Xcode once →
Window → Devices and Simulators → + → pick "Apple TV 4K (3rd gen)" →
back in the terminal retry the command.

## Building for a real Apple TV

Use EAS (cloud) — cheapest path, no local toolchain headaches:

```bash
eas build --profile preview-tv-ios --platform ios
```

EAS will produce an IPA. Install via:
- Xcode → Devices and Simulators → Apple TV → + → point at the IPA, or
- TestFlight for broader testing

## Features that work on Apple TV

Same as Android TV — the shared JavaScript layer:
- Tablet-landscape UI (`TabletHome`, `TabletDramaDetails`, `TabletMyList`,
  `TabletPlayerShell`)
- Activation-code login (`/(tv)/login`)
- Video playback (react-native-video)
- Tip creator flow (gold `$` button → `TipCreatorSheet`)
- Supabase auth + Payload content via shared services

## Features intentionally disabled on tvOS

Config plugins and runtime guards strip these out:

| Feature | Why |
|---|---|
| Live Activity | No Live Activities API on tvOS |
| Home-screen widgets | No widget API on tvOS |
| Facebook login | No Facebook SDK for tvOS |
| Apple Authentication | Different flow on tvOS; use activation code instead |
| expo-haptics | No Taptic Engine on tvOS |
| AdMob | Google Mobile Ads SDK doesn't support tvOS at all |
| expo-image-picker | No camera / gallery on tvOS |
| expo-store-review | No equivalent on tvOS |

The ad services (`services/interstitialAds.ts`, `services/rewardedAds.ts`)
wrap the SDK in try/catch; on tvOS the require fails and the functions
become no-ops. The TV player's action rail (Download / Favourite / Share /
Episodes) is also hidden on TV to make room for the 9:16 vertical video.

## Known pitfalls

- **`react-native-fbsdk-next`** will refuse to build for tvOS. If pod
  install complains, the config-tv plugin should exclude it automatically;
  if not, add to a tvOS exclusion list in `app.json`.
- **`expo-notifications`** uses APNs delegation that differs on tvOS; push
  notifications work but with reduced UI. Expected to fail-soft.
- **If pod install hangs** on a fresh clone, the `.pnpmfile.cjs` swap
  probably hasn't run — rerun `EXPO_TV=1 EXPO_TV_PLATFORM=ios pnpm install`
  with the env vars set.

## Architecture reference

For the decision rationale (why the fork vs native tvOS app, cookie path
analogues, config plugin ordering), see `docs/tv-architecture.md`.
