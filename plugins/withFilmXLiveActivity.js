/**
 * withFilmXLiveActivity
 * =====================
 * Expo config plugin that re-materialises the FilmX Live Activity Widget
 * Extension every time `expo prebuild` runs.
 *
 * Why this exists: a Widget Extension is a second app target. Expo's default
 * prebuild has no knowledge of custom Xcode targets, so a `prebuild --clean`
 * (or even plain `prebuild` when it re-generates `project.pbxproj`) wipes
 * the entire `ios/FilmXLiveActivity/` directory, the extension entry in the
 * Xcode project, and the companion entitlements files.
 *
 * What this plugin does, idempotently:
 *   1. Sets `NSSupportsLiveActivities` + FrequentUpdates on the main app's
 *      Info.plist.
 *   2. Grants the main app the `group.<bundleId>` App Group so it can share
 *      the `SharedPosterCache` + `SharedCommandQueue` with the extension.
 *   3. Copies the extension source (Swift + entitlements + Info.plist) from
 *      `plugins/filmx-live-activity-template/` into `ios/FilmXLiveActivity/`
 *      if the directory is missing — i.e. right after a prebuild wipe.
 *   4. Adds the `FilmXLiveActivityExtension` target to `project.pbxproj`
 *      (with its sources phase, Embed Foundation Extensions phase on the
 *      main app, Debug + Release configs, deployment target 16.4, Swift
 *      5.9, correct bundle id, entitlements path, Info.plist path) — but
 *      ONLY when the target is missing, so repeat runs are no-ops.
 *
 * Source of truth: the committed `ios/FilmXLiveActivity/` AND the template
 * under `plugins/filmx-live-activity-template/` are kept in sync. Edit the
 * ios/ copy for day-to-day work; re-snapshot the template when the schema
 * stabilises (see `scripts/sync-live-activity-template.sh` if you add one).
 *
 * Tested against @expo/config-plugins ~9.x (SDK 58).
 */

const fs = require('fs');
const path = require('path');

const {
  withInfoPlist,
  withEntitlementsPlist,
  withDangerousMod,
  withXcodeProject,
} = require('@expo/config-plugins');

const EXTENSION_NAME = 'FilmXLiveActivityExtension';
// Subdir inside `ios/` that owns the extension's sources + Info.plist +
// entitlements. The `FilmXLiveActivity` name (without "Extension" suffix)
// matches what the committed project uses and what the Swift module imports.
const EXTENSION_DIR = 'FilmXLiveActivity';
const EXTENSION_BUNDLE_SUFFIX = '.FilmXLiveActivity';
const DEPLOYMENT_TARGET = '16.4';
const SWIFT_VERSION = '5.9';

/** List of source files, relative to the extension dir. Order affects the
 *  xcodeproj group layout only — not compile correctness. */
const EXTENSION_SOURCES = [
  'FilmXLiveActivityBundle.swift',
  'FilmXPlaybackLiveActivity.swift',
  'AppIntents/PlaybackIntents.swift',
  'Shared/PlaybackAttributes.swift',
  'Shared/SharedCommandQueue.swift',
];

function copyRecursive(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) return;
  fs.mkdirSync(toDir, { recursive: true });
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const src = path.join(fromDir, entry.name);
    const dst = path.join(toDir, entry.name);
    if (entry.isDirectory()) copyRecursive(src, dst);
    else if (entry.isFile()) fs.copyFileSync(src, dst);
    // Symlinks are intentionally ignored — the template stores real files
    // so the plugin produces a clean, no-symlink output.
  }
}

function targetExists(pbxProject, name) {
  const section = pbxProject.pbxNativeTargetSection();
  for (const key of Object.keys(section)) {
    const t = section[key];
    if (typeof t !== 'object') continue;
    const n = (t.name || '').replace(/^"(.*)"$/, '$1');
    if (n === name) return true;
  }
  return false;
}

// --- Step 1: Info.plist ------------------------------------------------------

function withLiveActivityInfoPlist(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults.NSSupportsLiveActivities = true;
    cfg.modResults.NSSupportsLiveActivitiesFrequentUpdates = true;
    return cfg;
  });
}

// --- Step 2: Main-app entitlements (App Group) -------------------------------

function withLiveActivityAppGroup(config) {
  return withEntitlementsPlist(config, (cfg) => {
    const bundleId = cfg.ios && cfg.ios.bundleIdentifier;
    if (!bundleId) {
      throw new Error(
        'withFilmXLiveActivity: ios.bundleIdentifier must be set in app.json before this plugin runs.',
      );
    }
    const appGroup = `group.${bundleId}`;
    const current = cfg.modResults['com.apple.security.application-groups'] || [];
    if (!current.includes(appGroup)) current.push(appGroup);
    cfg.modResults['com.apple.security.application-groups'] = current;
    return cfg;
  });
}

// --- Step 3: Restore wiped source files --------------------------------------

function withLiveActivityFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosDir = cfg.modRequest.platformProjectRoot;
      const templateRoot = path.join(__dirname, 'filmx-live-activity-template');

      // Restore the extension source dir if prebuild wiped it. When the dir
      // is still present (common case — plugin runs but prebuild wasn't
      // --clean), we leave existing files untouched so local edits aren't
      // trampled.
      const extDst = path.join(iosDir, EXTENSION_DIR);
      if (!fs.existsSync(extDst)) {
        copyRecursive(path.join(templateRoot, EXTENSION_DIR), extDst);
      }

      // Entitlements file for the extension target lives alongside the main
      // app's project folder in `ios/`.
      const entFrom = path.join(templateRoot, `${EXTENSION_NAME}.entitlements`);
      const entTo = path.join(iosDir, `${EXTENSION_NAME}.entitlements`);
      if (fs.existsSync(entFrom) && !fs.existsSync(entTo)) {
        fs.copyFileSync(entFrom, entTo);
      }

      return cfg;
    },
  ]);
}

// --- Step 4: Add the extension target to the Xcode project -------------------

function withLiveActivityXcodeTarget(config) {
  return withXcodeProject(config, (cfg) => {
    const pbx = cfg.modResults;

    if (targetExists(pbx, EXTENSION_NAME)) {
      // Already registered — nothing to do. Supports the "I committed the
      // generated pbxproj" workflow as well as the pure-prebuild one.
      return cfg;
    }

    const bundleId = cfg.ios && cfg.ios.bundleIdentifier;
    if (!bundleId) {
      throw new Error(
        'withFilmXLiveActivity: ios.bundleIdentifier must be set in app.json before this plugin runs.',
      );
    }
    const extensionBundleId = `${bundleId}${EXTENSION_BUNDLE_SUFFIX}`;

    // 4a. Create the PBXNativeTarget (+ its XCConfigurationList with Debug /
    // Release) and wire it into the main app's Embed Foundation Extensions
    // copy phase. `addTarget` handles all of that for 'app_extension' type.
    const target = pbx.addTarget(
      EXTENSION_NAME,
      'app_extension',
      EXTENSION_DIR,
      extensionBundleId,
    );

    // 4b. Create a PBXGroup in the project navigator for the extension dir
    // so the source files appear under a `FilmXLiveActivity` folder, not at
    // the project root.
    const group = pbx.addPbxGroup(
      EXTENSION_SOURCES.concat(['Info.plist', 'FilmXLiveActivity.entitlements']),
      EXTENSION_DIR,
      EXTENSION_DIR,
    );
    // Attach the new group to the project's main group so it shows up in
    // the navigator. Guard against unexpected pbx shapes.
    const mainGroups = pbx.hash.project.objects.PBXGroup;
    for (const key of Object.keys(mainGroups)) {
      const g = mainGroups[key];
      if (typeof g !== 'object') continue;
      const isRoot = Array.isArray(g.children) && g.children.some(
        (c) => c.comment === 'OriginMax' || c.comment === 'Libraries',
      );
      if (isRoot) {
        g.children.push({ value: group.uuid, comment: EXTENSION_DIR });
        break;
      }
    }

    // 4c. Sources build phase — compiles the Swift files into the extension.
    pbx.addBuildPhase(
      EXTENSION_SOURCES,
      'PBXSourcesBuildPhase',
      'Sources',
      target.uuid,
    );
    // Empty Frameworks / Resources phases keep Xcode happy. SwiftUI and
    // WidgetKit are auto-linked via the SDK — no explicit entries needed.
    pbx.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    pbx.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);

    // 4d. Patch the auto-generated build settings on the extension's Debug
    // and Release configs. `addTarget` writes a wrong INFOPLIST_FILE path
    // (nests the dir name), so we overwrite it. Also set entitlements,
    // deployment target, Swift version, device family, and codesign hints
    // that the cloud build (EAS) needs.
    const configs = pbx.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configs)) {
      const bc = configs[key];
      if (typeof bc !== 'object' || !bc.buildSettings) continue;
      if (bc.buildSettings.PRODUCT_NAME !== `"${EXTENSION_NAME}"`) continue;
      Object.assign(bc.buildSettings, {
        INFOPLIST_FILE: `"${EXTENSION_DIR}/Info.plist"`,
        CODE_SIGN_ENTITLEMENTS: `"${EXTENSION_NAME}.entitlements"`,
        IPHONEOS_DEPLOYMENT_TARGET: DEPLOYMENT_TARGET,
        SWIFT_VERSION: SWIFT_VERSION,
        TARGETED_DEVICE_FAMILY: '"1,2"',
        CURRENT_PROJECT_VERSION: '1',
        MARKETING_VERSION: '1.0',
        GENERATE_INFOPLIST_FILE: 'NO',
        // Let Xcode manage signing for both device + simulator builds the
        // way the rest of the project does.
        CODE_SIGN_STYLE: 'Automatic',
        SKIP_INSTALL: 'YES',
      });
    }

    return cfg;
  });
}

// --- Entry point -------------------------------------------------------------

module.exports = function withFilmXLiveActivity(config) {
  // tvOS has no Live Activities API — skip the whole extension on TV builds.
  // EXPO_TV=1 is set by EAS profiles that target Apple TV / Android TV.
  if (process.env.EXPO_TV === '1') return config;

  config = withLiveActivityInfoPlist(config);
  config = withLiveActivityAppGroup(config);
  config = withLiveActivityFiles(config);
  config = withLiveActivityXcodeTarget(config);
  return config;
};
