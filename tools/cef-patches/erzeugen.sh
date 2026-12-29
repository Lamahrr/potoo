#!/bin/bash
# Writes the patches from the changed CEF source in ~/cefbau, and the copy for the Flathub build.
# Original copies of the changed Chromium files are in ~/cefbau/patch-orig/<path>.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
src=$HOME/cefbau/src/chromium/src
(cd "$src/cef" && git diff) > "$here/cef-views-tabbed.patch"
: > "$here/chromium-views-tabbed.patch"
(cd "$HOME/cefbau/patch-orig" && find . -type f | sed 's|^\./||' | sort) | while read -r file; do
    diff -u --label "a/$file" --label "b/$file" "$HOME/cefbau/patch-orig/$file" "$src/$file" >> "$here/chromium-views-tabbed.patch" || true
done
(cd "$src/third_party/ffmpeg" && git diff) > "$here/ffmpeg-runtime-decoder.patch"
mkdir -p "$here/../../flatpak/flathub/cef-patches"
cp "$here"/*-tabbed.patch "$here/../../flatpak/flathub/cef-patches/"
wc -l "$here"/*.patch
