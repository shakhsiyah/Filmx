#!/usr/bin/env bash
#
# Mirror ios/FilmXLiveActivity/ (+ companion entitlements) into the config-
# plugin template at plugins/filmx-live-activity-template/. Run this after
# editing any Live Activity Swift file in Xcode or ios/, otherwise the next
# `expo prebuild --clean` will restore an older version of the file.
#
# Idempotent — safe to run anytime. Uses `cp -R` so hidden files come along
# and `rsync --delete` on the extension dir so removed files stay removed.
#
# Usage: ./scripts/sync-live-activity-template.sh
#

set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
src_dir="$repo_root/ios/FilmXLiveActivity"
src_entitlements="$repo_root/ios/FilmXLiveActivityExtension.entitlements"
dst_root="$repo_root/plugins/filmx-live-activity-template"
dst_dir="$dst_root/FilmXLiveActivity"
dst_entitlements="$dst_root/FilmXLiveActivityExtension.entitlements"

if [[ ! -d "$src_dir" ]]; then
  echo "error: $src_dir does not exist — nothing to sync" >&2
  exit 1
fi

mkdir -p "$dst_root"
rsync -a --delete "$src_dir/" "$dst_dir/"

if [[ -f "$src_entitlements" ]]; then
  cp "$src_entitlements" "$dst_entitlements"
fi

echo "✓ synced ios/FilmXLiveActivity → plugins/filmx-live-activity-template"
