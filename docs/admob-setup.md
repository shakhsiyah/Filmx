# Step 3 — AdMob SDK setup

The `react-native-google-mobile-ads` package and its Expo config plugin are now
in `package.json` / `app.json`. Installing the package is Metro-safe, but you
can't actually see ads load until you rebuild the dev client — Expo Go doesn't
ship with the native AdMob module.

## 1. Install the package

```bash
cd /Volumes/T7/Github/Filmx
pnpm install
# or: npx expo install react-native-google-mobile-ads
```

If `pnpm install` reports peer-dep warnings, `expo install` will pick the
Expo-SDK-compatible version pin.

## 2. Create an AdMob account + app

1. Go to <https://apps.admob.com/>, sign in with a Google account that hosts
   your Google Play / App Store Connect listings (recommended, not required).
2. Create two **Apps** (one iOS, one Android) under the same AdMob account.
   The bundle IDs must match `com.originmax1.app` from `app.json` → `ios.bundleIdentifier`
   and `android.package`.
3. For each app, create **one Rewarded ad unit**. Call it something like
   "Filmx rewarded 10 coins" so it's clear what it funds. Copy the ad unit IDs.

You now have four IDs:

```
Android App ID       ca-app-pub-xxxxxxxxxxxxxxxx~xxxxxxxxxx
Android Ad Unit ID   ca-app-pub-xxxxxxxxxxxxxxxx/xxxxxxxxxx
iOS App ID           ca-app-pub-xxxxxxxxxxxxxxxx~xxxxxxxxxx
iOS Ad Unit ID       ca-app-pub-xxxxxxxxxxxxxxxx/xxxxxxxxxx
```

(Note the tilde vs slash separator — App IDs use `~`, unit IDs use `/`.)

## 3. Wire the IDs into the project

### App IDs — `app.json`

```json
[
  "react-native-google-mobile-ads",
  {
    "androidAppId": "ca-app-pub-REAL_ANDROID_APP_ID",
    "iosAppId":     "ca-app-pub-REAL_IOS_APP_ID",
    "userTrackingPermission": "..."
  }
]
```

The current values are **Google's public test IDs** (`ca-app-pub-3940256099942544~...`).
Perfectly safe to ship with; they always fill but with test ads marked
"Test Ad" in the top-left. Replace with real IDs before the production
build.

### Ad Unit IDs — `.env`

```
EXPO_PUBLIC_ADMOB_IOS_REWARDED_UNIT_ID=ca-app-pub-REAL_IOS_UNIT_ID
EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_UNIT_ID=ca-app-pub-REAL_ANDROID_UNIT_ID
```

If these are left blank, the service auto-falls-back to `TestIds.REWARDED`,
so dev builds always work out of the box without secrets.

## 4. Rebuild the EAS dev client

Expo Go can't load the AdMob native module. You need a custom dev client once:

```bash
# Install EAS CLI if you haven't
npm i -g eas-cli

# Login once
eas login

# Configure (first time only)
eas build:configure

# Build the dev client for both platforms
eas build --profile development --platform ios
eas build --profile development --platform android
```

Download + install the resulting `.ipa` / `.apk` on your test device. You only
need to repeat this when native deps change (adding another SDK, upgrading
Expo major, etc.) — not on every JS change.

## 5. Test the flow

1. Open the Rewards tab on the dev client.
2. Tap **Watch**. A test ad plays for ~15s.
3. On completion:
   - AdMob fires `EARNED_REWARD` on the client → `showRewardedAd` resolves.
   - Our service calls `grant-ad-reward` Edge Function → optimistic credit.
   - Rewards remaining counter drops by one.
   - Coin balance increases by `coinsPerAd` (default 10).
4. Verify the ledger: `select * from ad_rewards order by created_at desc limit 5;`
   The new row should have `source='local_grant'` (SSV lands in Step 4).

## 6. Debug tips

- If no ad loads: check device logs for `GoogleMobileAds`. The most common
  cause is a mismatched bundle ID vs the AdMob app config.
- If the flow silently reverts to the 1.2s mock: the native module didn't
  load. Make sure you're on the EAS dev client, not Expo Go.
- If you get COPPA / TCF warnings in prod: that's a separate consent setup
  via `requestConsentInfo`. Not blocking for the US/UK launch but required
  for EU. We can add it in a follow-up.

## 7. What's already handled in code

- Native SDK is **lazy-loaded** via `require()` inside a try/catch — missing
  module doesn't crash the app, it just returns the mock path.
- Initialization is **lazy**, cached per-process via `initPromise`.
- Ad unit ID resolution uses `TestIds.REWARDED` when `__DEV__ === true` or
  no env var is set — safe default.
- `serverSideVerificationOptions.{userId, customData}` is passed so the Step 4
  SSV Edge Function can tie a callback back to the user + reward type.
- `AdEventType.CLOSED` without `EARNED_REWARD` rejects (user dismissed early)
  so we don't credit for a half-watched ad.

## 8. What's not yet handled (Step 4)

- Server-side verification signature check. The `grant-ad-reward` function
  still trusts the authenticated client. In Step 4 we add `admob-ssv` which
  verifies AdMob's ECDSA signature and `ad_rewards.source` becomes
  `'admob_ssv'` for real.
- AppLovin MAX mediation (Step 5-ish). Done entirely in the AdMob dashboard
  with no app changes required.
