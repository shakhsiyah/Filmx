/**
 * withTabletRotation
 * ==================
 * Keeps tablet rotation working after `expo prebuild` regenerates the native
 * projects. Phones stay portrait-only, exactly as before.
 *
 *   iOS     – iPhone: portrait (from app.json "orientation"). iPad: all four
 *             orientations via UISupportedInterfaceOrientations~ipad.
 *   Android – The manifest keeps android:screenOrientation="portrait" for
 *             phones; MainActivity switches to FULL_USER at launch when the
 *             device's shortest side is 600dp or more (a tablet).
 *
 * Idempotent: running prebuild again doesn't duplicate anything.
 */
const { withInfoPlist, withMainActivity } = require('@expo/config-plugins');

const MARK_BEGIN = '// @generated begin filmx-tablet-rotation';
const MARK_END = '// @generated end filmx-tablet-rotation';

const KOTLIN_BLOCK = `    ${MARK_BEGIN}
    // Phones stay locked to portrait (AndroidManifest). Tablets — shortest
    // side 600dp or more — may rotate so the tablet layouts can use landscape.
    if (resources.configuration.smallestScreenWidthDp >= 600) {
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
    }
    ${MARK_END}
`;

function withIpadOrientations(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults['UISupportedInterfaceOrientations~ipad'] = [
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationPortraitUpsideDown',
      'UIInterfaceOrientationLandscapeLeft',
      'UIInterfaceOrientationLandscapeRight',
    ];
    return cfg;
  });
}

function withAndroidTabletRotation(config) {
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      console.warn('[withTabletRotation] MainActivity is not Kotlin; skipping tablet rotation patch.');
      return cfg;
    }
    let src = cfg.modResults.contents;
    if (src.includes(MARK_BEGIN)) return cfg;

    if (!src.includes('import android.content.pm.ActivityInfo')) {
      src = src.replace(/^(package [^\n]+\n)/m, `$1\nimport android.content.pm.ActivityInfo\n`);
    }
    // Insert right before super.onCreate(...) inside onCreate.
    const anchor = /(\n\s*super\.onCreate\()/;
    if (!anchor.test(src)) {
      console.warn('[withTabletRotation] Could not find super.onCreate in MainActivity; skipping.');
      return cfg;
    }
    src = src.replace(anchor, `\n${KOTLIN_BLOCK.trimEnd()}$1`);
    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withTabletRotation(config) {
  // TV builds are always landscape — withTVConfig handles orientation
  // (sets landscape on Android, declares tvOS which is implicit-landscape).
  if (process.env.EXPO_TV === '1') return config;

  config = withIpadOrientations(config);
  config = withAndroidTabletRotation(config);
  return config;
};
