/**
 * withTVConfig
 * ============
 * Config plugin that turns an otherwise-mobile Filmx build into an Android TV
 * (and Google TV) build. Runs ONLY when `EXPO_TV=1` is set at build time — a
 * regular mobile build sees this plugin as a no-op and finishes in <1 ms.
 *
 * What it does on Android:
 *   1. Adds uses-feature declarations required by the Android TV launcher:
 *        - android.software.leanback (required: true)
 *        - android.hardware.touchscreen (required: false)
 *        - android.hardware.faketouch (required: false)
 *   2. Adds the LEANBACK_LAUNCHER intent filter to the main activity so the
 *      Android TV home screen shows the app.
 *   3. Sets android:banner on <application> so the launcher has artwork.
 *   4. Rewrites the main activity's android:screenOrientation from "portrait"
 *      to "landscape" — Android TV is always landscape.
 *   5. Declares <uses-feature android:name="android.hardware.type.television"
 *      android:required="false" /> so the app installs on non-TV devices too
 *      (defence in depth; Play Store also filters by leanback).
 *
 * iOS/tvOS wiring is handled separately in Phase 4 — this plugin is
 * Android-only for now.
 *
 * Reversibility: delete the EXPO_TV env var and your next prebuild produces
 * a regular mobile APK with no TV traces.
 */

const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/** Convenience: ensure the manifest.uses-feature array has an entry. */
function ensureUsesFeature(manifest, name, required) {
  if (!manifest['uses-feature']) manifest['uses-feature'] = [];
  const exists = manifest['uses-feature'].some(
    (f) => f && f.$ && f.$['android:name'] === name,
  );
  if (!exists) {
    manifest['uses-feature'].push({
      $: {
        'android:name': name,
        'android:required': String(required),
      },
    });
  }
}

function findMainActivity(manifest) {
  const app = manifest.application && manifest.application[0];
  if (!app || !app.activity) return null;
  return (
    app.activity.find(
      (a) => a.$ && a.$['android:name'] === '.MainActivity',
    ) || app.activity[0]
  );
}

function withAndroidTVManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    // Required by the Android TV launcher.
    ensureUsesFeature(manifest, 'android.software.leanback', true);
    // Touchscreen must NOT be required, otherwise Play Store filters TVs out.
    ensureUsesFeature(manifest, 'android.hardware.touchscreen', false);
    ensureUsesFeature(manifest, 'android.hardware.faketouch', false);
    // Optional feature flag — app still works on phones.
    ensureUsesFeature(manifest, 'android.hardware.type.television', false);

    const application = manifest.application && manifest.application[0];
    if (application) {
      application.$ = application.$ || {};
      // Launcher banner artwork (see plugins/android-tv-banner-asset).
      application.$['android:banner'] = '@drawable/tv_banner';
    }

    const main = findMainActivity(manifest);
    if (main) {
      main.$ = main.$ || {};
      // TV is always landscape; override the portrait lock set by app.json.
      main.$['android:screenOrientation'] = 'landscape';

      main['intent-filter'] = main['intent-filter'] || [];
      const hasLeanback = main['intent-filter'].some(
        (f) =>
          f.category &&
          f.category.some(
            (c) =>
              c.$ &&
              c.$['android:name'] ===
                'android.intent.category.LEANBACK_LAUNCHER',
          ),
      );
      if (!hasLeanback) {
        main['intent-filter'].push({
          action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
          category: [
            { $: { 'android:name': 'android.intent.category.LEANBACK_LAUNCHER' } },
          ],
        });
      }
    }

    return cfg;
  });
}

/**
 * Copy assets/tv-banner.png into res/drawable-xhdpi/tv_banner.png on every
 * prebuild — Android TV launcher references it via @drawable/tv_banner.
 */
function withAndroidTVBanner(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const src = path.join(cfg.modRequest.projectRoot, 'assets', 'tv-banner.png');
      const destDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app', 'src', 'main', 'res', 'drawable-xhdpi',
      );
      const dest = path.join(destDir, 'tv_banner.png');
      if (!fs.existsSync(src)) {
        // Don't fail the build — plugin should degrade gracefully if the
        // asset was moved. Launcher will fall back to the default banner.
        console.warn('[withTVConfig] assets/tv-banner.png missing — skipping banner install');
        return cfg;
      }
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(src, dest);
      return cfg;
    },
  ]);
}

module.exports = function withTVConfig(config) {
  if (process.env.EXPO_TV !== '1') return config;
  config = withAndroidTVManifest(config);
  config = withAndroidTVBanner(config);
  return config;
};
