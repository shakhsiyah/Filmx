/**
 * withFilmXWidgets
 * ================
 * Expo config plugin that re-materialises the FilmX home-screen Widget
 * Extension every time `expo prebuild` runs.
 *
 * Same shape as [[withFilmXLiveActivity]] — the two extensions coexist
 * because they're different frameworks (WidgetKit for home-screen tiles vs
 * ActivityKit for Live Activities / Dynamic Island). Each has its own
 * plugin + target so a prebuild recreates them idempotently.
 *
 * What this plugin does on every prebuild:
 *   1. Grants the main app the `group.<bundleId>` App Group (reused from
 *      Live Activity — one group shared by all extensions keeps the
 *      SharedPosterCache and friends usable from the widget later).
 *   2. Restores `ios/FilmXWidgets/` from the template under
 *      `plugins/filmx-widgets-template/` if prebuild wiped it.
 *   3. Restores `ios/FilmXWidgetsExtension.entitlements` at the project root.
 *   4. Adds the `FilmXWidgetsExtension` target to `project.pbxproj` with
 *      the correct source files, Embed Foundation Extensions phase on the
 *      main app, iOS 16 deployment target, Swift 5.9, bundle id, entitlements
 *      path and Info.plist path — only when the target is missing, so repeat
 *      runs are no-ops.
 *
 * Source of truth: `ios/FilmXWidgets/` is the day-to-day edit location.
 * When the Swift API stabilises, re-snapshot into
 * `plugins/filmx-widgets-template/FilmXWidgets/`.
 *
 * Tested against @expo/config-plugins ~9.x (SDK 58).
 */

const fs = require('fs');
const path = require('path');

const {
  withEntitlementsPlist,
  withDangerousMod,
  withXcodeProject,
} = require('@expo/config-plugins');

const EXTENSION_NAME = 'FilmXWidgetsExtension';
// Dir inside `ios/` that owns the extension's Swift sources + Info.plist.
// Name matches what the committed project uses, no "Extension" suffix.
const EXTENSION_DIR = 'FilmXWidgets';
const EXTENSION_BUNDLE_SUFFIX = '.FilmXWidgets';
// 16.0 covers WidgetKit incl. interactive buttons (iOS 17+ features degrade
// gracefully in the Swift @available block in QuickAccessWidget.swift).
const DEPLOYMENT_TARGET = '16.0';
const SWIFT_VERSION = '5.9';

/** Source files relative to the extension dir. Order affects xcodeproj
 *  group layout only — not compile correctness. */
const EXTENSION_SOURCES = [
  'FilmXWidgetsBundle.swift',
  'WidgetShared.swift',
  'PosterHeroTile.swift',
  'PosterStripTile.swift',
  'QuickAccessWidget.swift',
  'ContinueWatchingWidget.swift',
  'MyListWidget.swift',
  'ContinueWatchingLargeWidget.swift',
  'MyListLargeWidget.swift',
  'WidgetDemoData.swift',
];

/** Resource files bundled into the .appex at build time.
 *
 *  Assets.xcassets is listed first — Xcode compiles it into Assets.car,
 *  which UIImage(named:) loads reliably in widget-extension sandboxes.
 *  The loose DemoPosters JPGs are kept as a fallback for older builds.
 *
 *  Paths are relative to the Xcode project root (ios/). */
const EXTENSION_RESOURCES = [
  `${EXTENSION_DIR}/Assets.xcassets`,
  `${EXTENSION_DIR}/DemoPosters/demo_01.jpg`,
  `${EXTENSION_DIR}/DemoPosters/demo_04.jpg`,
  `${EXTENSION_DIR}/DemoPosters/demo_08.jpg`,
  `${EXTENSION_DIR}/DemoPosters/demo_12.jpg`,
];

function copyRecursive(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) return;
  fs.mkdirSync(toDir, { recursive: true });
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const src = path.join(fromDir, entry.name);
    const dst = path.join(toDir, entry.name);
    if (entry.isDirectory()) copyRecursive(src, dst);
    else if (entry.isFile()) fs.copyFileSync(src, dst);
  }
}

function targetExists(pbxProject, name) {
  return findTargetUuid(pbxProject, name) !== null;
}

/** Return the UUID of the native target whose name matches `name`, or
 *  null if no such target is registered. */
function findTargetUuid(pbxProject, name) {
  const section = pbxProject.pbxNativeTargetSection();
  for (const key of Object.keys(section)) {
    const t = section[key];
    if (typeof t !== 'object') continue;
    const n = (t.name || '').replace(/^"(.*)"$/, '$1');
    if (n === name) return key;
  }
  return null;
}

/** Check whether a given relative resource path is already wired into the
 *  target's PBXResourcesBuildPhase. Match by basename so slight path
 *  differences (e.g. "demo_01.jpg" vs "DemoPosters/demo_01.jpg") don't
 *  trigger duplicate entries. */
function targetHasResource(pbxProject, targetUuid, relPath) {
  const phase = pbxProject.pbxResourcesBuildPhaseObj(targetUuid);
  if (!phase || !Array.isArray(phase.files)) return false;
  const buildFileSection = pbxProject.pbxBuildFileSection();
  const fileRefSection = pbxProject.pbxFileReferenceSection();
  const wanted = path.basename(relPath);
  for (const entry of phase.files) {
    const bf = buildFileSection[entry.value];
    if (!bf || typeof bf !== 'object') continue;
    const ref = fileRefSection[bf.fileRef];
    if (!ref || typeof ref !== 'object') continue;
    const refPath = String(ref.path || '').replace(/^"(.*)"$/, '$1');
    if (path.basename(refPath) === wanted) return true;
  }
  return false;
}

/** Idempotently add each resource in `resources` to the target's Resources
 *  build phase. Used when the plugin re-runs against an existing widget
 *  target that was created by an earlier plugin version with an empty
 *  Resources phase — the JPGs then land in the .appex without the user
 *  needing to delete and recreate the target. */
function ensureResourcesBundled(pbxProject, targetName, resources) {
  const targetUuid = findTargetUuid(pbxProject, targetName);
  if (!targetUuid) return;
  for (const relPath of resources) {
    if (targetHasResource(pbxProject, targetUuid, relPath)) continue;
    pbxProject.addResourceFile(relPath, { target: targetUuid });
  }
}

// --- Step 1: Main-app entitlements (App Group) -------------------------------
//
// Live Activity's plugin already adds this group, but we re-apply here so
// the plugin stands on its own if someone ever ships widgets without live
// activities. Idempotent — pushing an existing string is a no-op.

function withWidgetsAppGroup(config) {
  return withEntitlementsPlist(config, (cfg) => {
    const bundleId = cfg.ios && cfg.ios.bundleIdentifier;
    if (!bundleId) {
      throw new Error(
        'withFilmXWidgets: ios.bundleIdentifier must be set in app.json before this plugin runs.',
      );
    }
    const appGroup = `group.${bundleId}`;
    const current = cfg.modResults['com.apple.security.application-groups'] || [];
    if (!current.includes(appGroup)) current.push(appGroup);
    cfg.modResults['com.apple.security.application-groups'] = current;
    return cfg;
  });
}

// --- Step 2: Restore wiped source files --------------------------------------

function withWidgetsFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosDir = cfg.modRequest.platformProjectRoot;
      const templateRoot = path.join(__dirname, 'filmx-widgets-template');

      // Restore the extension source dir if prebuild wiped it. When the dir
      // still exists we leave local edits alone.
      const extDst = path.join(iosDir, EXTENSION_DIR);
      if (!fs.existsSync(extDst)) {
        copyRecursive(path.join(templateRoot, EXTENSION_DIR), extDst);
      }

      // Entitlements file for the extension target lives at the ios/ root
      // (not inside the extension folder) — matches the Live Activity layout.
      const entFrom = path.join(templateRoot, `${EXTENSION_NAME}.entitlements`);
      const entTo = path.join(iosDir, `${EXTENSION_NAME}.entitlements`);
      if (fs.existsSync(entFrom) && !fs.existsSync(entTo)) {
        fs.copyFileSync(entFrom, entTo);
      }

      return cfg;
    },
  ]);
}

// --- Step 3: Add the extension target to the Xcode project -------------------

function withWidgetsXcodeTarget(config) {
  return withXcodeProject(config, (cfg) => {
    const pbx = cfg.modResults;

    if (targetExists(pbx, EXTENSION_NAME)) {
      // Target was created by an earlier plugin run. The earliest versions
      // produced an empty Resources build phase, which left the demo JPGs
      // out of the .appex and made every widget gallery preview render the
      // branded placeholder instead of a real poster. Patch over that here
      // so the next build picks up the resources without the user having
      // to delete and recreate the target.
      ensureResourcesBundled(pbx, EXTENSION_NAME, EXTENSION_RESOURCES);
      return cfg;
    }

    const bundleId = cfg.ios && cfg.ios.bundleIdentifier;
    if (!bundleId) {
      throw new Error(
        'withFilmXWidgets: ios.bundleIdentifier must be set in app.json before this plugin runs.',
      );
    }
    const extensionBundleId = `${bundleId}${EXTENSION_BUNDLE_SUFFIX}`;

    // 3a. Create the PBXNativeTarget (+ XCConfigurationList Debug/Release)
    // and wire it into the main app's Embed Foundation Extensions copy
    // phase. `addTarget` handles all of that for 'app_extension' type.
    const target = pbx.addTarget(
      EXTENSION_NAME,
      'app_extension',
      EXTENSION_DIR,
      extensionBundleId,
    );

    // 3b. Create a PBXGroup for the extension dir so the source files appear
    // under a `FilmXWidgets` folder in Xcode's navigator.
    //
    // IMPORTANT: do NOT pass 'Info.plist' or the entitlements filename in
    // the children array. The xcode lib hashes file references by `path`,
    // and the Live Activity extension already owns a PBXFileReference with
    // path="Info.plist" (sourceTree=<group>). Reusing it puts a single file
    // ref under two groups, which Xcode flags as malformed ("The file
    // reference for Info.plist is a member of multiple groups") and then
    // refuses to open the project. Leaving these two files out of the group
    // is harmless — build settings reference them by path, and they're still
    // visible in Xcode via their location on disk.
    const group = pbx.addPbxGroup(
      EXTENSION_SOURCES,
      EXTENSION_DIR,
      EXTENSION_DIR,
    );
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

    // 3c. Sources phase — compiles the Swift files. Resources phase bundles
    // the DemoPosters JPGs so the widget gallery can render demo content
    // without network access. Earlier versions created an empty Resources
    // phase and the JPGs were never copied into the .appex, which showed as
    // the branded placeholder gradient instead of a real poster bitmap.
    pbx.addBuildPhase(
      EXTENSION_SOURCES,
      'PBXSourcesBuildPhase',
      'Sources',
      target.uuid,
    );
    pbx.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    pbx.addBuildPhase(
      EXTENSION_RESOURCES,
      'PBXResourcesBuildPhase',
      'Resources',
      target.uuid,
    );

    // 3d. Patch the auto-generated build settings on the extension's Debug
    // and Release configs. `addTarget` writes a nested-dir INFOPLIST_FILE
    // path, so we overwrite it. Entitlements + deployment target + Swift
    // version + codesign style all match the Live Activity extension.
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
        CODE_SIGN_STYLE: 'Automatic',
        SKIP_INSTALL: 'YES',
      });
    }

    return cfg;
  });
}

// --- Entry point -------------------------------------------------------------

module.exports = function withFilmXWidgets(config) {
  // tvOS has no home-screen widgets — skip on TV builds.
  if (process.env.EXPO_TV === '1') return config;

  config = withWidgetsAppGroup(config);
  config = withWidgetsFiles(config);
  config = withWidgetsXcodeTarget(config);
  return config;
};
