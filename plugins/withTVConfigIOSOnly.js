/**
 * withTVConfigIOSOnly
 * ===================
 * Thin wrapper around `@react-native-tvos/config-tv` that only applies the
 * upstream plugin when we're building for iOS / tvOS.
 *
 * Why: config-tv aggressively excludes a handful of community packages
 * (gesture-handler, reanimated, screens, safe-area-context) from the TV
 * build. That's correct on tvOS — those packages don't ship tvOS pods — but
 * WRONG on Android TV, where the identical Android AAR works just fine.
 * When we let config-tv touch an Android TV build it strips those modules
 * from gradle while autolinking still writes their imports into
 * PackageList.java → "cannot find symbol" compile errors.
 *
 * Our own plugins/withTVConfig.js already handles Android TV (leanback,
 * banner, landscape), so we only need config-tv for the iOS / tvOS side.
 */

const upstream = require('@react-native-tvos/config-tv');
// config-tv exports as an ES-module default. Support both shapes so this
// doesn't break if the package changes its export convention.
const upstreamPlugin =
  typeof upstream === 'function' ? upstream : upstream.default || upstream.withTV;

module.exports = function withTVConfigIOSOnly(config, props) {
  if (process.env.EXPO_TV !== '1') return config;
  // EXPO_TV_PLATFORM is set by the TV EAS profiles — `android` for Android
  // TV, `ios` for Apple TV. Only let the upstream plugin loose for iOS.
  const platform = process.env.EXPO_TV_PLATFORM;
  if (platform && platform !== 'ios') return config;
  // Fallback: if the platform hint isn't set but we're running prebuild
  // without `--platform android`, assume iOS. For an explicit android
  // prebuild run, require the hint — safer to skip than to break the build.
  if (!platform) {
    const rawArgv = (process.argv || []).join(' ');
    if (rawArgv.includes('--platform android')) return config;
  }
  if (typeof upstreamPlugin !== 'function') {
    throw new Error(
      '[withTVConfigIOSOnly] @react-native-tvos/config-tv export shape changed — got ' +
        typeof upstreamPlugin,
    );
  }
  return upstreamPlugin(config, props);
};
