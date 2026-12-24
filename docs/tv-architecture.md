# TV support — architecture (Phase 2)

Decisions locked in during Phase 2 of the TV support rollout. No code changes
have been made yet; this doc is the contract Phase 3+ implements against.

## 1. Decisions

| Area | Chosen approach |
|---|---|
| **Apple TV** | In-tree via [`react-native-tvos`](https://github.com/react-native-tvos/react-native-tvos) fork at `0.88.1-0` (matches current `react-native@0.88.1`). No RN downgrade. |
| **Android TV** | Standard `react-native` build — no fork needed; just manifest + resource + focus changes. |
| **Code sharing** | One repo, one `package.json`, four EAS profiles. Shared business logic (~90% reuse). Dedicated TV UI under `screens/tv/` + `navigation/tv/`. |
| **TV login** | 6-digit activation code displayed on TV → user enters at `https://filmx.app/activate` (or in the mobile app). Supabase session is handed off to the TV via a short-lived Payload-issued code. |
| **Build flag** | `EXPO_TV=1` env var at build time switches on the TV fork (iOS) and TV manifest/resources (Android). When unset, builds behave identically to today. |

## 2. File layout (incremental, not a rewrite)

```text
app/                              # existing Expo Router mobile tree — UNCHANGED
app/_layout.tsx                   # ADD: branch on Platform.isTV to mount TV nav
app/(tv)/                         # NEW: Expo Router group mounted ONLY when Platform.isTV
  _layout.tsx                     #   TV root layout (focus-aware sidebar nav)
  home.tsx
  movies.tsx
  series.tsx
  search.tsx
  mylist.tsx
  profile.tsx
  settings.tsx
  drama/[id].tsx                  #   TV drama detail
  player.tsx                      #   TV player with D-pad scrubber
  activate.tsx                    #   Activation-code display

components/tv/                    # NEW: TV-only components
  TVFocusable.tsx                 #   Pressable wrapper that handles hasTVPreferredFocus
  TVCarousel.tsx                  #   Horizontal shelf with D-pad focus traversal
  TVHero.tsx                      #   Full-bleed featured banner
  TVPlayerOverlay.tsx             #   Focus-engine player chrome
  TVSidebar.tsx                   #   10-foot left nav
  TVKeyboardSpacer.tsx            #   Space for system on-screen keyboard

components/                       # existing — UNCHANGED, reused everywhere
hooks/                            # existing — UNCHANGED
services/                         # existing — UNCHANGED (Supabase, Payload, RevenueCat all shared)
store/                            # existing — UNCHANGED
theme/                            # existing — UNCHANGED (TV screens use same tokens)

plugins/                          # existing config plugins — GUARDED for TV (see §5)
plugins/withTVConfig.js           # NEW: injects Android TV manifest + tvOS entitlements when EXPO_TV=1
plugins/withFacebookSdkMobileOnly.js   # NEW: wraps react-native-fbsdk-next so TV builds skip it

docs/tv-architecture.md           # this file
docs/tv-activation-flow.md        # (Phase 7) details the pairing-code handshake
```

**Nothing under `app/` outside the new `(tv)` group changes structurally.**
The sole mobile-side edit is `app/_layout.tsx` adding a top-level branch.

## 3. Package-manager override — how the TV build swaps React Native

The project currently has both `pnpm-lock.yaml` and `package-lock.json` in the
tree. We must pick one before this work starts — **pnpm is recommended** because
it has first-class `overrides` support that applies to transitive deps too, and
it's the lockfile most recently touched. Once picked, delete the other lockfile
and the `package-lock.json` entry from any CI scripts.

**Mechanism**: `package.json` gains a conditional override block. EAS passes
`EXPO_TV=1` into the build env; `app.config.ts` reads it and swaps the resolved
package.

### Option A — `pnpm.overrides` (simpler, used if pnpm)

```jsonc
// package.json
{
  "pnpm": {
    "overrides": {
      // Applied only to TV builds via EAS_BUILD_PROFILE
      // We use `.pnpmfile.cjs` below to make the override conditional
    }
  }
}
```

```js
// .pnpmfile.cjs
module.exports = {
  hooks: {
    readPackage(pkg, context) {
      if (process.env.EXPO_TV === '1' && pkg.dependencies?.['react-native']) {
        pkg.dependencies['react-native'] = 'npm:react-native-tvos@0.88.1-0';
      }
      return pkg;
    },
  },
};
```

### Option B — pre-install script (works for any PM)

A `scripts/switch-rn.js` runs before `pnpm install` and rewrites the `react-native`
dep in `package.json` based on `EXPO_TV`. Simpler for CI but mutates source files
during build, which some teams dislike.

**Decision**: start with Option A. Fall back to B only if pnpm overrides misbehave
with Expo's autolinking.

## 4. EAS build profiles

Current `eas.json` has `development`, `preview`, `production` — all mobile-only.
We add **four new profiles** for TV, mirroring the existing three (dev/preview/prod
is the right dimension; dev/preview/prod × mobile/tv gives us 6 total, or we
can share dev and only add preview/prod for TV).

Minimal addition — append to the `build:` block:

```jsonc
{
  "build": {
    "development": { /* unchanged */ },
    "preview":     { /* unchanged */ },
    "production":  { /* unchanged */ },

    "development-tv": {
      "extends": "development",
      "env": { "EXPO_TV": "1" }
    },
    "preview-tv-ios": {
      "extends": "preview",
      "env":     { "EXPO_TV": "1", "EXPO_TV_PLATFORM": "ios" },
      "ios":     { "simulator": true }     // tvOS simulator build
    },
    "preview-tv-android": {
      "extends": "preview",
      "env":     { "EXPO_TV": "1", "EXPO_TV_PLATFORM": "android" }
    },
    "production-tv-ios": {
      "extends": "production",
      "env":     { "EXPO_TV": "1", "EXPO_TV_PLATFORM": "ios" }
    },
    "production-tv-android": {
      "extends": "production",
      "env":     { "EXPO_TV": "1", "EXPO_TV_PLATFORM": "android" }
    }
  }
}
```

**`EXPO_TV_PLATFORM`** is a secondary hint; `EXPO_TV=1` is the primary switch.
Config plugins read both so they can e.g. skip the iOS Live Activity target
only when the target platform is tvOS.

## 5. Custom plugin TV guards

Each of the four existing custom plugins becomes a no-op on TV builds. The
pattern:

```js
// plugins/withFilmXLiveActivity.js
module.exports = function (config) {
  if (process.env.EXPO_TV === '1') {
    return config;   // skip — Live Activities don't exist on tvOS
  }
  // ... existing iOS Live Activity injection
};
```

Per plugin:

| Plugin | Behaviour when `EXPO_TV=1` |
|---|---|
| `withFilmXLiveActivity` | No-op (tvOS has no Live Activities API) |
| `withFilmXWidgets` | No-op (tvOS has no home-screen widgets) |
| `withFilmXWidgetsAndroid` | No-op (Android TV launcher doesn't surface app widgets) |
| `withWidgetStoreBridge` | No-op |
| `withTabletRotation` | No-op — the new `withTVConfig` plugin handles TV orientation (always landscape) |
| **NEW** `withTVConfig` | Adds Android TV manifest entries + tvOS entitlements |
| **NEW** `withFacebookSdkMobileOnly` | Removes `react-native-fbsdk-next` from Podfile / Gradle when TV |

`withTVConfig` concretely injects (Android):

```xml
<!-- AndroidManifest.xml additions when EXPO_TV=1 -->
<uses-feature android:name="android.software.leanback" android:required="true" />
<uses-feature android:name="android.hardware.touchscreen" android:required="false" />

<application android:banner="@drawable/tv_banner">
  <activity …>
    <intent-filter>
      <action android:name="android.intent.action.MAIN" />
      <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
    </intent-filter>
  </activity>
</application>
```

And removes `android:screenOrientation="portrait"` from the main activity.

## 6. Entry-point branching

The single mobile-side code edit:

```tsx
// app/_layout.tsx (new top-level branch)
import { Platform } from 'react-native';

export default function RootLayout() {
  if (Platform.isTV) {
    // Lazy import so the mobile bundle never pulls in TV code
    const TVRoot = require('./(tv)/_layout').default;
    return <TVRoot />;
  }
  // ...existing mobile tree, UNCHANGED
}
```

`Platform.isTV` is true on both `react-native-tvos` builds (Apple TV) and
Android TV builds (RN detects it from the `android.hardware.type.television`
feature flag).

**Mobile iOS / Android / iPad continues to ignore the `app/(tv)/` folder
entirely** — the import only runs when `Platform.isTV === true`.

## 7. What's shared vs what branches

| Layer | Shared? | Notes |
|---|---|---|
| Supabase client (`lib/supabase.ts`) | ✅ shared | same Supabase project |
| Payload client (`lib/payload.ts`) | ✅ shared | same backend |
| RevenueCat service (`services/purchases.ts`) | ✅ shared | tvOS + Android TV both supported by RC SDK |
| Auth service (`services/auth.ts`) | ✅ shared, **with TV additions** | Add `pairWithTvCode()` and `redeemTvCode()` |
| Content service (`services/content.ts`) | ✅ shared | |
| Monetisation / coin wallet | ✅ shared | |
| Video player (`react-native-video`) | ✅ shared | config differs via props |
| Haptics (`expo-haptics`) | ❌ TV skips | silent no-op on TV |
| Image picker, Apple Sign-In, FB SDK, AdMob | ❌ TV skips | guarded at import site with `if (!Platform.isTV)` |
| Theme tokens, typography, colours | ✅ shared | TV screens style with larger scale factor |
| Mobile screens under `app/(tabs)/` | ❌ TV uses `app/(tv)/` instead | |
| Components under `components/` | ✅ mostly shared | TV renders may wrap in `TVFocusable` |
| Navigation structure | ❌ different | TV = sidebar; mobile = bottom tabs |

## 8. New Architecture note

Current mobile: iOS **off**, Android **on**. For TV builds:

- `react-native-tvos@0.88.1-0` historically ships New Arch enabled by default
  in matching upstream versions — expected to work; we'll confirm on first boot.
- Android TV uses the same gradle properties as Android mobile → New Arch **on**.

If New Arch fights a dependency, we can flip it off for the TV profile only
by adding `newArchEnabled=false` in the TV-specific gradle.properties hook.

## 9. Activation-code login (summary)

Full flow details live in `docs/tv-activation-flow.md` (Phase 7). Schema sketch:

```
┌─────────┐   1. POST /api/tv-pair/start           ┌───────────┐
│   TV    ├────────────────────────────────────▶  │  Payload  │
│         │   ← { code: "XJZ-F4Q", pollToken }    │           │
│         │                                        │           │
│ shows   │   2. (every 3s)                        │           │
│  code   │     GET /api/tv-pair/poll?token=...   │           │
│         │     ← 204 / 200 { session }           │           │
└─────────┘                                        └─────┬─────┘
                                                         │
┌──────────────────────┐   3. User logged in on          │
│  phone / laptop      │   mobile → POST /api/tv-pair/   │
│  visits              │   complete { code, userId }  ───┘
│  filmx.app/activate  │
└──────────────────────┘
```

Payload CMS owns a `tv-pair-codes` collection with TTL ≤ 15 min. On successful
pair, Payload stamps the Supabase userId onto the row; the TV's poll returns
the signed Supabase session which the TV stores via `expo-secure-store`.

## 10. Environment variables

`EXPO_TV=1` is the only new env var the build process cares about. A couple
of runtime flags will also help development:

- `EXPO_PUBLIC_TV_PAIR_URL=https://filmx.app/activate` — shown on screen next
  to the code.
- `EXPO_PUBLIC_TV_PAIR_POLL_SECONDS=3`

Values added to each TV EAS profile, not the mobile ones.

## 11. Rollout order

Phase 3 and Phase 4 can run in parallel once this doc is signed off:

1. **Phase 3 (Android TV)** is independent of the RN fork — safest to start
   first. Delivers manifest + focus + landscape + leanback launcher. Builds
   with regular `react-native`.
2. **Phase 4 (Apple TV)** introduces the fork, the pnpmfile hook, the EAS
   profile, and runs a smoke test that:
   - A `preview` mobile build still produces the same mobile binary.
   - A `preview-tv-ios` build produces a tvOS binary that boots.
3. **Phases 5–7** share work across both platforms (TV UI + playback + auth).

## 12. Rollback plan

Each phase is reversible because:

- The `(tv)/` group is **additive** — removing the folder restores mobile-only behaviour.
- Config-plugin guards are no-ops on TV; removing `EXPO_TV` returns builds to today's state.
- The pnpmfile hook is a single file — delete it and `react-native-tvos` is uninstalled.
- EAS profiles are additive; no changes to the existing `development/preview/production` profiles.

**Mobile iOS / Android / iPad binaries are never built with `EXPO_TV` set.**
That is the single invariant that protects your production mobile app from
TV-related changes.

## 13. Open questions (track before Phase 3 lands)

1. **Lockfile cleanup** — delete `package-lock.json` and commit to pnpm, or
   delete `pnpm-lock.yaml` and commit to npm (which has `overrides` but weaker
   transitive dep control)? → **pnpm recommended**.
2. **New Architecture on tvOS** — enable on day 1, or disable until proven?
   Default: enable, and only disable per-profile if blocking.
3. **Android TV minimum SDK** — Android TV requires API 21+; our current
   minSdk 24 is fine. Google TV targets API 24+. No change needed.
4. **Is iPad still shipping** from the same production profile, or does it get
   its own? Impacts how `withTabletRotation` and the TV plugin cohabit. (Audit
   says yes, same profile — confirmed OK.)
5. **tvOS bundle ID** — reuse `com.originmax1.app` or a new one like
   `com.originmax1.app.tv`? Store Connect decision; impacts RevenueCat
   product sharing.
