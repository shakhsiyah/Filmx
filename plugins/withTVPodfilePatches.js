/**
 * withTVPodfilePatches
 * ====================
 * Patches the iOS Podfile when EXPO_TV=1 so pods that don't declare tvOS
 * in their podspec (but whose source compiles for tvOS just fine) are
 * forced to accept the tvOS platform.
 *
 * Currently:
 *   - SocketRocket — v0.7+ dropped tvOS from its podspec. The library's
 *     Objective-C code doesn't use any iOS-only APIs; we just add a
 *     post-install clause that patches the pod's supported platforms.
 *
 * No-op on mobile builds. Idempotent — safe to re-run.
 */

const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = '# [filmx-tv-podfile-patch] force tvOS on pods that don\'t declare it';
const PREAMBLE_MARKER = '# [filmx-tv-podfile-patch] pre-resolve shim for tvOS-incompatible podspecs';

// Inserted at the TOP of the Podfile — before `pod` lookup, before resolution.
// CocoaPods rejects pods whose podspec doesn't list tvOS, but SocketRocket's
// Objective-C source actually compiles on tvOS. We extend `available_platforms`
// so the Analyzer accepts it. The post_install patch below then makes the
// generated build settings consistent.
const PREAMBLE_PATCH = `${PREAMBLE_MARKER}
require 'cocoapods'
module FilmxTVPodfileShim
  TVOS_FORCED_PODS = [
    'SocketRocket',
    'RCT-Folly',
    'fmt',
    'glog',
    'boost',
    'DoubleConversion',
    'fast_float',
    // Intentionally NOT including react-native-create-thumbnail here even
    // though its AVFoundation code would run on tvOS. Force-linking it
    // under tvOS triggers a "dispatch_queue_t methodQueue must be of
    // object type" cascade across React-Core headers (likely a
    // module-map / OS_OBJECT_USE_OBJC interaction we can't patch from
    // the outside). On TV the useVideoThumbnail hook no-ops — cards fall
    // back to drama.backdropUrl/posterUrl, matching behaviour before the
    // thumbnail feature. Revisit if react-native-create-thumbnail ships a
    // tvOS-aware podspec or if we find a module-map workaround.
  ]
  TVOS_DEPLOYMENT_TARGET = '15.1'
end
class Pod::Specification
  alias_method :_filmx_tv_original_available_platforms, :available_platforms
  def available_platforms
    platforms = _filmx_tv_original_available_platforms
    if FilmxTVPodfileShim::TVOS_FORCED_PODS.include?(self.root.name) &&
       platforms.none? { |p| p.name == :tvos }
      platforms + [Pod::Platform.new(:tvos, FilmxTVPodfileShim::TVOS_DEPLOYMENT_TARGET)]
    else
      platforms
    end
  end
end

`;

// Inserted immediately after `post_install do |installer|` — rename the
// block vars to `t`/`c` so we don't shadow the outer `installer`/`config`.
const POST_INSTALL_PATCH = `
    # ${MARKER}
    installer.pods_project.targets.each do |t|
      if FilmxTVPodfileShim::TVOS_FORCED_PODS.include?(t.name)
        t.build_configurations.each do |c|
          c.build_settings['SUPPORTED_PLATFORMS'] = 'appletvos appletvsimulator iphoneos iphonesimulator'
          c.build_settings['TVOS_DEPLOYMENT_TARGET'] = FilmxTVPodfileShim::TVOS_DEPLOYMENT_TARGET
        end
      end
    end
`;

module.exports = function withTVPodfilePatches(config) {
  if (process.env.EXPO_TV !== '1') return config;
  if (process.env.EXPO_TV_PLATFORM && process.env.EXPO_TV_PLATFORM !== 'ios') return config;

  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
      if (!fs.existsSync(podfilePath)) {
        console.warn('[withTVPodfilePatches] Podfile not found at', podfilePath);
        return cfg;
      }
      let src = fs.readFileSync(podfilePath, 'utf8');
      const hasPreamble = src.includes(PREAMBLE_MARKER);
      const hasPostInstall = src.includes(MARKER);
      if (hasPreamble && hasPostInstall) {
        console.log('[withTVPodfilePatches] Podfile already patched');
        return cfg;
      }
      // Preamble goes at the very top so the monkey-patch is in place BEFORE
      // the Analyzer resolves the dependency graph.
      if (!hasPreamble) {
        src = `${PREAMBLE_PATCH}${src}`;
      }
      // Insert the post_install patch at the START of the existing
      // post_install block (right after `post_install do |installer|`).
      // Previous "insert before end" approach lazy-matched the first `end`
      // and landed outside the block.
      if (!hasPostInstall) {
        const re = /(post_install do \|installer\|\n)/;
        if (re.test(src)) {
          src = src.replace(re, `$1${POST_INSTALL_PATCH}`);
        } else {
          // No existing post_install — append a standalone one.
          src += `\n  post_install do |installer|${POST_INSTALL_PATCH}  end\n`;
        }
      }
      fs.writeFileSync(podfilePath, src, 'utf8');
      console.log('[withTVPodfilePatches] patched Podfile (preamble + post_install) for SocketRocket + tvOS');
      return cfg;
    },
  ]);
};
