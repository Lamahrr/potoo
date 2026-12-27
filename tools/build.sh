#!/bin/bash
# Builds Potoo and puts a runnable copy into dist/.
# POTOO_CEF and POTOO_DIST override the CEF folder and the output folder.
set -euo pipefail
cd "$(dirname "$0")/.."
cef=${POTOO_CEF:-$(cat .cef-path 2>/dev/null || echo "$HOME/.local/share/violet-cef")}
dist=${POTOO_DIST:-dist}
run=()
command -v cargo >/dev/null || run=(distrobox enter browserdev --)

"${run[@]}" env CEF_PATH="$cef" cargo build --release -p potoo-browser
# On updates the build downloads CEF into a subfolder named after its version.
[ -e "$cef/libcef.so" ] || cef=$(dirname "$(find "$cef" -name libcef.so -print -quit)")

mkdir -p "$dist/locales"
if [ ! -e "$dist/.stripped" ] || [ "$cef/libcef.so" -nt "$dist/.stripped" ]; then
    # 1.4 GB of mostly debug symbols
    "${run[@]}" strip --strip-debug -o "$dist/libcef.so.new" "$cef/libcef.so"
    mv "$dist/libcef.so.new" "$dist/libcef.so"
    touch "$dist/.stripped"
fi
cp -u "$cef"/{libvk_swiftshader.so,libvulkan.so.1,icudtl.dat,v8_context_snapshot.bin,vk_swiftshader_icd.json} "$dist/"
# Only in a CEF built by tools/cef-bauen.sh. It decodes H.264: for this computer, not to be passed on.
[ -e "$cef/libffmpeg.so" ] && cp -u "$cef/libffmpeg.so" "$dist/"
for pak in "$cef"/*.pak "$cef"/locales/{de,en-US}*.pak; do
    copy=$dist/${pak#"$cef/"}
    # Replace instead of overwrite, as below
    if [ "$pak" -nt "$copy" ]; then cp "$pak" "$copy.new"; mv "$copy.new" "$copy"; fi
done
tools/eigenes-logo.py "$dist"
rm -rf "$dist/ui"   # Left over from the old interface
# Replace instead of overwrite: the program may be running.
cp target/release/potoo-browser "$dist/potoo-browser.new"
mv "$dist/potoo-browser.new" "$dist/potoo-browser"
echo "$cef" > "$dist/.cef"
echo "Fertig: $(realpath "$dist")/potoo-browser"
