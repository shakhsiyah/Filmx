/**
 * withFilmXWidgetsAndroid
 * =======================
 * Android counterpart to withFilmXWidgets (iOS). Keeps the home-screen
 * widget stack alive across `expo prebuild` by:
 *
 *   1. Restoring Kotlin sources, resource XMLs, drawables, and layouts
 *      into android/app/src/main/{java,res} from a template under
 *      plugins/filmx-widgets-android-template/.
 *   2. Registering the three widget receivers in AndroidManifest.xml.
 *   3. Registering WidgetStorePackage in MainApplication.kt so the RN
 *      NativeModule is reachable from JS.
 *   4. Adding the three string resources the widget-info XMLs reference.
 *
 * Idempotent — every edit is guarded against duplicate insertion so repeat
 * prebuilds are no-ops.
 */

const fs = require('fs');
const path = require('path');

const {
  withDangerousMod,
  withAndroidManifest,
  withMainApplication,
  withStringsXml,
} = require('@expo/config-plugins');

const JAVA_PKG_DIR = 'java/com/originmax1/app/widgets';
const RES_SUBDIRS = ['xml', 'layout', 'drawable', 'drawable-nodpi'];

const RECEIVER_ENTRIES = [
  { name: '.widgets.ContinueWatchingWidget',      label: 'Continue Watching',        meta: '@xml/widget_continue_watching_info' },
  { name: '.widgets.MyListWidget',                label: 'My List',                  meta: '@xml/widget_my_list_info' },
  { name: '.widgets.QuickAccessWidget',           label: 'Quick Access',             meta: '@xml/widget_quick_access_info' },
  { name: '.widgets.ContinueWatchingLargeWidget', label: 'Continue Watching · 4-up', meta: '@xml/widget_continue_watching_large_info' },
  { name: '.widgets.MyListLargeWidget',           label: 'My List · 4-up',           meta: '@xml/widget_my_list_large_info' },
];

const STRINGS = [
  ['widget_continue_watching_desc',       'Pick up right where you left off.'],
  ['widget_my_list_desc',                 'All your saved favourites in one place.'],
  ['widget_quick_access_desc',            'Launch your favourite features in one tap.'],
  ['widget_continue_watching_large_desc', 'Your four most recent dramas at a glance.'],
  ['widget_my_list_large_desc',           'Your four most-recently saved dramas.'],
];

// --- Step 1: Restore wiped source + resource files ---------------------------

function copyDir(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else if (entry.isFile() && !fs.existsSync(dst)) fs.copyFileSync(src, dst);
  }
}

function withWidgetFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const androidDir = cfg.modRequest.platformProjectRoot;
      const mainDir = path.join(androidDir, 'app', 'src', 'main');
      const templateRoot = path.join(__dirname, 'filmx-widgets-android-template');

      copyDir(path.join(templateRoot, 'java'), path.join(mainDir, JAVA_PKG_DIR));
      for (const sub of RES_SUBDIRS) {
        copyDir(path.join(templateRoot, 'res', sub), path.join(mainDir, 'res', sub));
      }
      return cfg;
    },
  ]);
}

// --- Step 2: Register <receiver> blocks in AndroidManifest.xml --------------

function withWidgetReceivers(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) return cfg;
    app.receiver = app.receiver || [];
    const existing = new Set(app.receiver.map((r) => r.$['android:name']));

    for (const r of RECEIVER_ENTRIES) {
      if (existing.has(r.name)) continue;
      app.receiver.push({
        $: {
          'android:name': r.name,
          'android:exported': 'true',
          'android:label': r.label,
        },
        'intent-filter': [{
          action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
        }],
        'meta-data': [{
          $: {
            'android:name': 'android.appwidget.provider',
            'android:resource': r.meta,
          },
        }],
      });
    }
    return cfg;
  });
}

// --- Step 3: Register WidgetStorePackage in MainApplication.kt --------------

const IMPORT_LINE = 'import com.originmax1.app.widgets.WidgetStorePackage';
const PACKAGE_ADD = 'add(WidgetStorePackage())';

function withWidgetStorePackage(config) {
  return withMainApplication(config, (cfg) => {
    let src = cfg.modResults.contents;

    if (!src.includes(IMPORT_LINE)) {
      // Append after the last existing import so Kotlin's imports stay grouped.
      src = src.replace(
        /(import [^\n]+\n)(?!import )/,
        `$1\n${IMPORT_LINE}\n`,
      );
    }

    if (!src.includes(PACKAGE_ADD)) {
      // PackageList(this).packages.apply { ... <insert here> }
      src = src.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)([\s\S]*?)(\n\s*\})/,
        (match, head, body, tail) => {
          // Guard against duplicate insertion if someone has partial text.
          if (body.includes(PACKAGE_ADD)) return match;
          return `${head}${body.trimEnd()}\n          ${PACKAGE_ADD}${tail}`;
        },
      );
    }

    cfg.modResults.contents = src;
    return cfg;
  });
}

// --- Step 4: Add string resources the widget-info XMLs reference -----------

function withWidgetStrings(config) {
  return withStringsXml(config, (cfg) => {
    const resources = cfg.modResults.resources;
    resources.string = resources.string || [];
    const existing = new Set(resources.string.map((s) => s.$.name));

    for (const [name, value] of STRINGS) {
      if (existing.has(name)) continue;
      resources.string.push({ $: { name }, _: value });
    }
    return cfg;
  });
}

// --- Entry point ----------------------------------------------------------

module.exports = function withFilmXWidgetsAndroid(config) {
  // Android TV launchers don't surface app widgets — skip on TV builds.
  if (process.env.EXPO_TV === '1') return config;

  config = withWidgetFiles(config);
  config = withWidgetStrings(config);
  config = withWidgetReceivers(config);
  config = withWidgetStorePackage(config);
  return config;
};
