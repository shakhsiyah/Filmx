#!/usr/bin/env node
/**
 * patch-tv-podspecs
 * =================
 * Post-install patcher for third-party podspecs that break under pnpm's
 * symlinked node_modules when building for tvOS. Runs from package.json's
 * `postinstall` hook. Safe to re-run — each patch is idempotent.
 *
 * Why a script instead of patch-package: pnpm installs the same package in
 * multiple hoist locations (…/node_modules/.pnpm/pkg@X_variantA/… AND
 * .pnpm/pkg@X_variantB/… — one per dependent closure). patch-package by
 * default only patches the top-level `node_modules/<pkg>` symlink, which
 * leaves the real variant paths unpatched. We find every copy and fix each.
 *
 * Current patches:
 *   1. react-native-svg/RNSVG.podspec — `rnsvg_find_config` shells out to
 *      `node --print require.resolve('react-native/package.json')` from the
 *      `ios/` dir; under pnpm that resolution returns nil (symlinked rn is
 *      outside the ios/ scope), the backtick expression returns '', and
 *      `File.dirname('')` returns '.', which then can't find
 *      `./react-native/package.json`. The fallback relies on the
 *      `REACT_NATIVE_NODE_MODULES_DIR` env var — we just always export that
 *      from a prelude line injected at the top of the file.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function findPodspecs(filename) {
  try {
    const out = execSync(
      `find "${path.join(ROOT, 'node_modules')}" -maxdepth 6 -name "${filename}" -not -path "*/.ignored/*"`,
      { encoding: 'utf8' },
    );
    return out.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function patchRNSVG(podspecPath) {
  let src = fs.readFileSync(podspecPath, 'utf8');
  const MARKER = '# [filmx-tv-patch] prefer ENV over shelled-out node resolution';
  if (src.includes(MARKER)) return false;

  // Inject a prelude that forces the pnpm-friendly path BEFORE the helper
  // runs. The helper itself checks ENV["REACT_NATIVE_NODE_MODULES_DIR"]
  // as its fallback — we always set it so the shell call can't fail.
  const prelude = [
    MARKER,
    "ENV['REACT_NATIVE_NODE_MODULES_DIR'] ||= File.expand_path(File.join(File.dirname(__FILE__), '..', '..', '..', 'node_modules')).to_s",
    '',
  ].join("\n");

  // Insert right after the `require` lines at the top of the file.
  const re = /(require 'json'\s*\n(?:require[^\n]*\n)*)/;
  if (!re.test(src)) return false;
  src = src.replace(re, `$1${prelude}`);
  fs.writeFileSync(podspecPath, src, 'utf8');
  return true;
}

/**
 * expo-router, expo-haptics, etc. ship with `"platforms": ["apple", "android", "web"]`
 * in their expo-module.config.json. The "apple" umbrella maps to iOS only in
 * `@react-native-tvos/config-tv`, so the plugin skips linking them for tvOS.
 * For modules whose Swift native code actually compiles on tvOS (expo-router
 * uses only UIKit/Foundation that exists on tvOS), we add `"appleTv"` to the
 * platforms list so config-tv includes them in the tvOS target.
 *
 * Modules truly incompatible with tvOS (haptics without Taptic Engine, image
 * picker without camera, etc.) stay excluded.
 */
const TVOS_SAFE_MODULES = ['expo-router'];

function patchExpoModuleConfig(modulePkg) {
  const files = findModuleConfigs(modulePkg);
  let patched = 0;
  for (const cfgPath of files) {
    let json;
    try { json = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { continue; }
    const platforms = Array.isArray(json.platforms) ? json.platforms : [];
    if (platforms.includes('appleTv')) continue;
    if (!platforms.includes('apple')) continue; // nothing to extend
    json.platforms = [...platforms, 'appleTv'];
    fs.writeFileSync(cfgPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
    patched++;
    console.log(`[patch-tv-podspecs] added appleTv to ${path.relative(ROOT, cfgPath)}`);
  }
  return patched;
}

function findModuleConfigs(pkgName) {
  try {
    const out = execSync(
      `find "${path.join(ROOT, 'node_modules')}" -maxdepth 6 -path "*/${pkgName}/expo-module.config.json" -not -path "*/.ignored/*"`,
      { encoding: 'utf8' },
    );
    return out.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function main() {
  const svgFiles = findPodspecs('RNSVG.podspec');
  let svgPatched = 0;
  for (const f of svgFiles) {
    if (patchRNSVG(f)) {
      svgPatched++;
      console.log(`[patch-tv-podspecs] patched ${path.relative(ROOT, f)}`);
    }
  }
  if (svgPatched === 0 && svgFiles.length > 0) {
    console.log('[patch-tv-podspecs] RNSVG.podspec already patched');
  } else if (svgFiles.length === 0) {
    console.log('[patch-tv-podspecs] no RNSVG.podspec found (first install?)');
  }

  for (const pkg of TVOS_SAFE_MODULES) {
    patchExpoModuleConfig(pkg);
  }
}

main();
