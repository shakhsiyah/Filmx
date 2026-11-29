#!/usr/bin/env bash
# android-logs.sh — tail Android device logs, filtered to our app.
#
# Usage:
#   scripts/android-logs.sh             # follow live, all relevant lines
#   scripts/android-logs.sh crash       # follow, showing only crash/exception lines
#   scripts/android-logs.sh dump > a.txt   # one-shot dump of the current buffer
#
# Captures:
#   - JS red-screen + console.error from React Native
#   - Native crashes (AndroidRuntime FATAL EXCEPTION)
#   - ExoPlayer errors (HLS playback)
#   - Expo module load errors (missing native modules)
#   - Our own [downloads] / [offline] / [GLOBAL ...] tags
#
# Requires:
#   - adb on PATH (brew install android-platform-tools)
#   - A device connected via USB with USB debugging enabled, or an emulator running

set -eu

PKG='com.originmax1.app'

if ! command -v adb >/dev/null 2>&1; then
  echo '✗ adb not found on PATH. Install: brew install android-platform-tools' >&2
  exit 1
fi

if ! adb devices | grep -q 'device$'; then
  echo '✗ No Android device/emulator connected. Plug in a device (USB debugging on) or start an emulator.' >&2
  echo '  Check: adb devices' >&2
  exit 1
fi

# Common regex matching every line we want to see. Grouped so a single
# invocation of logcat does all the filtering — minimal CPU, no missed lines.
FILTER='(AndroidRuntime|ReactNativeJS|ExpoModulesCore|ExoPlayer|ReactNative|SoLoader|System\.err)|\[downloads\]|\[offline\]|\[GLOBAL|FATAL EXCEPTION|'"$PKG"

MODE=${1:-tail}

case "$MODE" in
  crash)
    # Only the lines that smell like an actual failure.
    exec adb logcat -v time | grep -E --line-buffered 'FATAL EXCEPTION|AndroidRuntime.*(FATAL|Exception)|ReactNativeJS.*Error|ExoPlayer.*Error|\[GLOBAL (FATAL|ERROR)\]'
    ;;
  dump)
    # One-shot of the current ring buffer. Useful for sharing full context.
    adb logcat -d -v time | grep -E "$FILTER"
    ;;
  *)
    # Clear the ring buffer so we only see what happens from now on.
    adb logcat -c
    echo '→ logcat buffer cleared. Reproduce the crash now. Ctrl+C to stop.'
    exec adb logcat -v time | grep -E --line-buffered "$FILTER"
    ;;
esac
