/**
 * React Native community CLI autolinking config.
 *
 * Normally not needed — autolinking just works. We only use this to EXCLUDE
 * modules from autolinking when building for Apple TV / tvOS. These vendors
 * don't publish tvOS SDKs at all, so pod install fails even with our
 * platform-forcing shim in withTVPodfilePatches.
 *
 * Expo modules (haptics, image-picker, notifications, etc.) are handled by
 * `use_expo_modules!` + @react-native-tvos/config-tv, not this file. Only
 * the community-CLI autolinked modules below need explicit exclusion here.
 */

const fs = require('fs');
const path = require('path');

// Detect tvOS build from the Podfile itself so this works even when the user
// runs `pod install` without re-exporting EXPO_TV / EXPO_TV_PLATFORM. The
// `platform :tvos` line is set by @react-native-tvos/config-tv during prebuild
// and persists as long as the ios/ directory is on the TV variant.
function podfileTargetsTvOs() {
  try {
    return fs
      .readFileSync(path.join(__dirname, 'ios', 'Podfile'), 'utf8')
      .includes('platform :tvos');
  } catch {
    return false;
  }
}

const isTvIos =
  (process.env.EXPO_TV === '1' &&
    (!process.env.EXPO_TV_PLATFORM || process.env.EXPO_TV_PLATFORM === 'ios')) ||
  podfileTargetsTvOs();

const tvosExcluded = {
  // Facebook SDK: no tvOS build. FBSDKGamingServicesKit / FBSDKLoginKit /
  // FBSDKCoreKit all declare iOS-only. Login on TV uses activation code
  // instead (see app/(tv)/login.tsx).
  'react-native-fbsdk-next': { platforms: { ios: null } },
  // Google Sign-In: no tvOS SDK. Same activation-code fallback applies.
  '@react-native-google-signin/google-signin': { platforms: { ios: null } },
  // AdMob: Google Mobile Ads SDK doesn't ship for tvOS. interstitialAds.ts /
  // rewardedAds.ts already no-op on TV via try/catch around the require.
  'react-native-google-mobile-ads': { platforms: { ios: null } },
  // react-native-create-thumbnail: podspec is iOS-only. Force-including it
  // for tvOS triggers a dispatch_queue_t module-map cascade in React-Core
  // headers that we can't patch from outside the pod. useVideoThumbnail
  // falls back to poster/backdrop art when the native module is absent, so
  // Continue cards on TV lose per-playhead frame captures but still render.
  'react-native-create-thumbnail': { platforms: { ios: null } },
};

module.exports = {
  dependencies: isTvIos ? tvosExcluded : {},
};
