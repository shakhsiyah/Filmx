/**
 * withAdMobTVAppId
 * ================
 * Wrapper around the real `react-native-google-mobile-ads` config plugin
 * that swaps the `androidAppId` for a TV-specific AdMob app when
 * `EXPO_TV=1` is set at prebuild time. Mobile builds get the unchanged
 * mobile app ID.
 *
 * Why wrap instead of patch: the AdMob plugin uses
 * `tools:replace="android:value"` on its meta-data element, which overrides
 * any later `withAndroidManifest` edit. Instead of fighting that, we call
 * their plugin ourselves with the right input, so there's only one write
 * and it carries the right value.
 *
 * Replaces the direct `react-native-google-mobile-ads` entry in app.json —
 * see the plugins array there.
 *
 * TV app IDs are maintained in the AdMob console → Apps → Origin Max TV.
 */

const TV_ANDROID_APP_ID = 'ca-app-pub-7132965563548034~1004940266';
// Apple TV placeholder — register a tvOS AdMob app and paste here.
const TV_IOS_APP_ID = '';

const upstream = require('react-native-google-mobile-ads/app.plugin');
const resolveUpstream = () => (typeof upstream === 'function' ? upstream : upstream.default);

module.exports = function withAdMobTVAppId(config, props = {}) {
  const effective = { ...props };
  if (process.env.EXPO_TV === '1') {
    effective.androidAppId = TV_ANDROID_APP_ID;
    if (TV_IOS_APP_ID) effective.iosAppId = TV_IOS_APP_ID;
    // eslint-disable-next-line no-console
    console.log('[withAdMobTVAppId] TV mode → androidAppId =', effective.androidAppId);
  }
  return resolveUpstream()(config, effective);
};
