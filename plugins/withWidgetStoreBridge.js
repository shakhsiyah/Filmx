/**
 * withWidgetStoreBridge
 * =====================
 * Expo config plugin that keeps the native WidgetStore bridge alive across
 * `expo prebuild`. The bridge is a 2-file Swift + ObjC pair in the main app
 * target (ios/OriginMax/WidgetStore.{swift,m}) that writes drama metadata
 * into the shared App Group so FilmXWidgets can render real posters.
 *
 * Same shape as [[withFilmXLiveActivity]] / [[withFilmXWidgets]] — the two
 * widget plugins already handle the extension side; this one handles the
 * main-app side where the RN NativeModule lives.
 *
 * Idempotent:
 *   1. Restores ios/OriginMax/WidgetStore.swift + .m from the template if
 *      prebuild wiped them.
 *   2. Adds PBXFileReference + PBXBuildFile + group membership + Sources
 *      build phase entries to the main OriginMax target — only when missing.
 */

const fs = require('fs');
const path = require('path');

const { withDangerousMod, withXcodeProject } = require('@expo/config-plugins');

const FILES = ['WidgetStore.swift', 'WidgetStore.m'];
const MAIN_TARGET_NAME = 'OriginMax';
const MAIN_APP_DIR = 'OriginMax'; // ios/OriginMax
const BRIDGING_HEADER = 'OriginMax-Bridging-Header.h';
// Our Swift module types promise blocks as RCTPromise{Resolve,Reject}Block;
// Swift can only see those symbols if RCTBridgeModule.h is pulled into the
// bridging header. If prebuild regenerates the header this gets lost.
const REACT_BRIDGE_IMPORT = '#import <React/RCTBridgeModule.h>';

// --- Restore source files on prebuild wipe ------------------------------

function withBridgeFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosDir = cfg.modRequest.platformProjectRoot;
      const templateRoot = path.join(__dirname, 'filmx-widget-store-template');
      const appDir = path.join(iosDir, MAIN_APP_DIR);
      if (!fs.existsSync(appDir)) return cfg;

      for (const file of FILES) {
        const from = path.join(templateRoot, file);
        const to = path.join(appDir, file);
        if (fs.existsSync(from) && !fs.existsSync(to)) {
          fs.copyFileSync(from, to);
        }
      }

      // Ensure the bridging header includes the React import so Swift can
      // see RCTPromise{Resolve,Reject}Block. Idempotent — only appends if
      // the import line isn't already there.
      const headerPath = path.join(appDir, BRIDGING_HEADER);
      if (fs.existsSync(headerPath)) {
        const current = fs.readFileSync(headerPath, 'utf8');
        if (!current.includes(REACT_BRIDGE_IMPORT)) {
          fs.writeFileSync(
            headerPath,
            current.trimEnd() + '\n\n' + REACT_BRIDGE_IMPORT + '\n',
          );
        }
      }

      return cfg;
    },
  ]);
}

// --- Register files in the Xcode project --------------------------------

function fileRefExists(pbx, filename) {
  const refs = pbx.hash.project.objects.PBXFileReference || {};
  for (const key of Object.keys(refs)) {
    const r = refs[key];
    if (typeof r !== 'object') continue;
    const name = (r.name || r.path || '').replace(/^"(.*)"$/, '$1');
    if (name === filename) return true;
  }
  return false;
}

function findTargetUUID(pbx, name) {
  const section = pbx.pbxNativeTargetSection();
  for (const key of Object.keys(section)) {
    const t = section[key];
    if (typeof t !== 'object') continue;
    const n = (t.name || '').replace(/^"(.*)"$/, '$1');
    if (n === name) return key;
  }
  return null;
}

function withBridgeXcodeEntries(config) {
  return withXcodeProject(config, (cfg) => {
    const pbx = cfg.modResults;

    // Skip if someone already added them (committed pbxproj workflow).
    const needsAdd = FILES.some((f) => !fileRefExists(pbx, f));
    if (!needsAdd) return cfg;

    const targetUUID = findTargetUUID(pbx, MAIN_TARGET_NAME);
    if (!targetUUID) {
      console.warn(
        `[withWidgetStoreBridge] main target "${MAIN_TARGET_NAME}" not found; skipping.`,
      );
      return cfg;
    }

    // pbx.addSourceFile adds (or returns) a PBXFileReference and threads it
    // into the given target's Sources build phase. Group is inferred from
    // the OriginMax PBXGroup via path matching.
    for (const file of FILES) {
      if (fileRefExists(pbx, file)) continue;
      pbx.addSourceFile(
        `${MAIN_APP_DIR}/${file}`,
        { target: targetUUID },
        // Group UUID — xcode lib accepts path too; use the main app group.
        undefined,
      );
    }

    return cfg;
  });
}

module.exports = function withWidgetStoreBridge(config) {
  // Widget bridge serves iOS widgets which don't exist on tvOS.
  if (process.env.EXPO_TV === '1') return config;

  config = withBridgeFiles(config);
  config = withBridgeXcodeEntries(config);
  return config;
};
