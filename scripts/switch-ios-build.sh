#!/usr/bin/env bash
#
# switch-ios-build.sh — toggle ios/Podfile.properties.json between the
# Apple TV build config and the mobile iPhone build config, then re-run
# pod install so Xcode picks up the change.
#
# Why this exists
# ---------------
# tvOS doesn't have prebuilt React-Core XCFrameworks that match our fork
# (react-native-tvos@0.88.1-0). When Xcode tries to use the iOS prebuilt
# for a tvOS target it fails with "Property with 'retain' attribute must
# be of object type" errors in RCTBridgeModule.h / RCTReconnectingWebSocket.h
# — the prebuilt headers reference types that don't resolve under tvOS.
#
# The fix is build-from-source for React Native + Expo precompiled modules
# off. That's fine for TV (first build ~15 min, incremental builds fast)
# but SLOW for mobile iPhone where you want the prebuilt binary cache.
#
# So we flip these two keys based on target:
#   TV:     "ios.buildReactNativeFromSource": "true",  "EXPO_USE_PRECOMPILED_MODULES": "false"
#   Mobile: "ios.buildReactNativeFromSource": omitted, "EXPO_USE_PRECOMPILED_MODULES": "true"
#
# Usage:
#   ./scripts/switch-ios-build.sh tv       # switch + pod install for Apple TV
#   ./scripts/switch-ios-build.sh mobile   # switch + pod install for iPhone / iPad
#   ./scripts/switch-ios-build.sh tv --skip-pods     # just flip config
#
# After running this, re-run pnpm install with matching EXPO_TV env vars
# if you haven't already (TV needs the react-native-tvos fork via pnpmfile).

set -euo pipefail

MODE=${1:-}
SKIP_PODS=false
for arg in "$@"; do
  if [[ "$arg" == "--skip-pods" ]]; then SKIP_PODS=true; fi
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROPS="$ROOT_DIR/ios/Podfile.properties.json"

if [[ ! -f "$PROPS" ]]; then
  echo "Error: $PROPS not found. Run \`expo prebuild\` first." >&2
  exit 1
fi

case "$MODE" in
  tv)
    echo "→ Switching ios/ to Apple TV build config (React from source)"
    node -e "
      const fs = require('fs');
      const p = '$PROPS';
      const json = JSON.parse(fs.readFileSync(p, 'utf8'));
      json['ios.buildReactNativeFromSource'] = 'true';
      json['EXPO_USE_PRECOMPILED_MODULES'] = 'false';
      fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n');
    "
    ;;
  mobile)
    echo "→ Switching ios/ to mobile iPhone build config (prebuilt binaries)"
    node -e "
      const fs = require('fs');
      const p = '$PROPS';
      const json = JSON.parse(fs.readFileSync(p, 'utf8'));
      delete json['ios.buildReactNativeFromSource'];
      json['EXPO_USE_PRECOMPILED_MODULES'] = 'true';
      fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n');
    "
    ;;
  *)
    echo "Usage: $0 {tv|mobile} [--skip-pods]" >&2
    exit 1
    ;;
esac

echo "✓ Podfile.properties.json updated"

if [[ "$SKIP_PODS" == "true" ]]; then
  echo "(--skip-pods passed; run pod install manually when ready)"
  exit 0
fi

echo "→ Running pod install"
cd "$ROOT_DIR/ios"
# Also nuke Pods + Podfile.lock on a TV switch so react-native-tvos's
# `prepare_react_native_project!` hard-set at react_native_pods.rb:117
# (`ENV['RCT_USE_PREBUILT_RNCORE'] = ENV['RCT_USE_PREBUILT_RNCORE'] == '0' ? '0' : '1'`)
# actually picks up our source-build intent. Without clearing Pods, Xcode can
# keep linking the old React-Core-prebuilt from the previous install.
if [[ "$MODE" == "tv" ]]; then
  echo "  (cleaning Pods/ + Podfile.lock so the source-build flag takes effect)"
  rm -rf Pods Podfile.lock
  # Export env vars too — the Expo Podfile uses `||=` to read them, but the
  # Podfile.properties.json is sometimes beaten to it by other scripts. Belt
  # and braces: explicit env always wins.
  export RCT_USE_RN_DEP=0
  export RCT_USE_PREBUILT_RNCORE=0
  export EXPO_USE_PRECOMPILED_MODULES=0
fi
REACT_NATIVE_NODE_MODULES_DIR="$(pwd)/../node_modules" pod install --repo-update

echo ""
echo "✓ Done. Next:"
if [[ "$MODE" == "tv" ]]; then
  cat <<EOF
  EXPO_TV=1 EXPO_PUBLIC_TV=1 EXPO_TV_PLATFORM=ios pnpm expo run:ios \\
    --scheme OriginMax \\
    --device "Apple TV 4K (4th generation) (at 1080p)"
EOF
else
  cat <<EOF
  pnpm expo run:ios   # or open ios/OriginMax.xcworkspace in Xcode
EOF
fi
