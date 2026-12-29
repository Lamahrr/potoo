#!/bin/bash
# Builds CEF with H.264 support, the decoder as a library of its own (libffmpeg.so), into ~/cefbau.
# Runs in the distrobox "cefbau" (Ubuntu). Can be stopped and started again: every step resumes.
#   tools/cef-bauen.sh [CEF-Version] [standby]
#   The version is like 158.0.7 (default: the one the cef crate in Cargo.lock wants). "standby" sends
#   the computer to sleep at the end, even after an error.
# Log: ~/cefbau/log.txt. Result: ~/cefbau/potoo-cef-VERSION/ (CEF folder for build.sh, POTOO_CEF=...)
set -uo pipefail
cd "$(dirname "$0")/.."
here=${CEFBAU:-$HOME/cefbau}; log=$here/log.txt
version=$(grep -A1 '^name = "cef"$' Cargo.lock | sed -n 's/^version = ".*+\(.*\)"/\1/p')
[[ ${1:-} =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && { version=$1; shift; }
# Branch and commit of this version, from the list of official builds, such as
# 158.0.7+g8900448+chromium-158.0.8127.108: branch 8127, commit 8900448…
full=$(curl -sf https://cef-builds.spotifycdn.com/index.json | python3 -c '
import json, sys
found = [v["cef_version"] for v in json.load(sys.stdin)["linux64"]["versions"] if v["cef_version"].startswith(sys.argv[1] + "+")]
print(found[0] if found else "")' "$version")
[ -n "$full" ] || { echo "CEF $version ist unbekannt (oder keine Verbindung)." >&2; exit 1; }
short=${full#*+g}; short=${short%%+*}; branch=$(echo "${full##*chromium-}" | cut -d. -f3)
commit=$(curl -sf "https://api.github.com/repos/chromiumembedded/cef/commits/$short" | python3 -c 'import json, sys; print(json.load(sys.stdin)["sha"])')
[ -n "$commit" ] || { echo "Stand $short von CEF nicht gefunden." >&2; exit 1; }
result_dir=potoo-cef-$version
patches=$PWD/tools/cef-patches
codecs=$PWD/codecs
mkdir -p "$here"; cd "$here" || exit 1
say() { echo "=== $(date '+%d.%m. %H:%M') $*" | tee -a "$log"; }
box() { distrobox enter cefbau -- "$@" >> "$log" 2>&1; }
# Applies a patch once: if it is already in, nothing happens.
apply() {
    box bash -c "cd '$1' && { patch -p1 -R -s -f --dry-run < '$2' > /dev/null || patch -p1 -N < '$2'; }"
}
automate() {
    box env GN_DEFINES="is_official_build=true use_sysroot=true symbol_level=0 proprietary_codecs=true ffmpeg_branding=Chrome is_component_ffmpeg=true chrome_pgo_phase=0" \
        CEF_ARCHIVE_FORMAT=tar.bz2 nice -n 10 python3 "$here/automate-git-$branch.py" --download-dir="$here/src" --branch=$branch --checkout=$commit \
        --no-chromium-history --no-debug-build --x64-build --build-target=cefsimple --minimal-distrib --no-distrib-docs \
        --no-distrib-archive --distrib-subdir=potoo "$@"
}

run() {
    say "Start"
    say "CEF $version: Zweig $branch, Stand $commit"
    [ -f automate-git-$branch.py ] || curl -sSfo automate-git-$branch.py "https://raw.githubusercontent.com/chromiumembedded/cef/$branch/tools/automate/automate-git.py" || return 1
    say "1/4 Quellcode laden (etwa 40 GB)"
    # Another version than the one that is there: deletes the old source code and loads it anew. Changes
    # that are not in tools/cef-patches would be lost, so they are kept in ~/cefbau/geaendert.
    local fresh=()
    if [ -e src/chromium/src ] && [ "$(cat src/version.txt 2>/dev/null)" != "$version" ]; then
        mkdir -p geaendert; (cd src/chromium/src/cef && git diff) > "geaendert/cef-$(date +%F).patch"
        rm -f src/version.txt; fresh=(--force-update)
    fi
    automate --no-build --no-distrib "${fresh[@]}" || return 1
    echo "$version" > src/version.txt
    say "2/4 Bauwerkzeuge installieren"
    box sudo env DEBIAN_FRONTEND=noninteractive "$here/src/chromium/src/build/install-build-deps.sh" --no-prompt --no-chromeos-fonts --no-arm --no-nacl || return 1
    say "Potoos Änderungen an CEF und Chromium (tools/cef-patches)"
    apply "$here/src/chromium/src/cef" "$patches/cef-views-tabbed.patch" || return 1
    # The originals of the files it changes, for tools/cef-patches/erzeugen.sh
    if ! box bash -c "cd '$here/src/chromium/src' && patch -p1 -R -s -f --dry-run < '$patches/chromium-views-tabbed.patch'"; then
        rm -rf "$here/patch-orig"; mkdir "$here/patch-orig"
        (cd "$here/src/chromium/src" && sed -n 's|^+++ b/||p' "$patches/chromium-views-tabbed.patch" | cut -f1 | xargs cp --parents -t "$here/patch-orig") || return 1
    fi
    apply "$here/src/chromium/src" "$patches/chromium-views-tabbed.patch" || return 1
    say "3/4 Bauen (viele Stunden)"
    rm -rf "$here"/src/chromium/src/cef/binary_distrib/potoo*
    automate --no-update --force-build || return 1
    say "4/4 Einsammeln, dazu libffmpeg.so ohne H.264 für das Flatpak"
    # It gets H.264 and AAC from the Flatpak runtime (codecs/)
    apply "$here/src/chromium/src/third_party/ffmpeg" "$patches/ffmpeg-runtime-decoder.patch" || return 1
    cp "$codecs"/{potoo_codecs.h,libavcodec_potoo.c} "$here/src/chromium/src/third_party/ffmpeg/libavcodec/" || return 1
    box bash -c "export PATH=$here/src/depot_tools:\$PATH; cd $here/src/chromium/src && mkdir -p out/ReleaseFree \
        && grep -v -E '^(proprietary_codecs|ffmpeg_branding)=' out/Release_GN_x64/args.gn > out/ReleaseFree/args.gn \
        && printf 'proprietary_codecs=false\nffmpeg_branding=\"Chromium\"\n' >> out/ReleaseFree/args.gn \
        && gn gen out/ReleaseFree && nice -n 10 ninja -C out/ReleaseFree libffmpeg.so" || return 1
    local out=$here/src/chromium/src/out/Release_GN_x64 distrib
    distrib=$(ls -d "$here"/src/chromium/src/cef/binary_distrib/*potoo*minimal* 2>/dev/null | head -1)
    [ -d "$distrib" ] || { say "Kein fertiges Paket gefunden"; return 1; }
    rm -rf potoo-cef.new && mkdir potoo-cef.new && cp -r "$distrib"/{Release,Resources,include,cmake,libcef_dll,CMakeLists.txt} potoo-cef.new/ 2>/dev/null
    cp -r potoo-cef.new/Release/. potoo-cef.new/ && cp -r potoo-cef.new/Resources/. potoo-cef.new/
    # Not to be passed on: it decodes H.264. Only for this computer.
    cp "$out/libffmpeg.so" potoo-cef.new/libffmpeg.so || return 1
    # Without H.264, may be passed on: the one inside the Flatpak (tools/flatpak.sh)
    cp "$here/src/chromium/src/out/ReleaseFree/libffmpeg.so" potoo-cef.new/libffmpeg-frei.so || return 1
    rm -rf "$result_dir" && mv potoo-cef.new "$result_dir"
    say "Fertig: $here/$result_dir"
}

# Keeps the computer awake while it builds.
systemd-inhibit --what=idle:sleep --who="Potoo" --why="Chromium wird gebaut" bash -c "$(declare -f say box apply automate run); here=$here log=$log branch=$branch commit=$commit version=$version result_dir=$result_dir patches=$patches codecs=$codecs; run"
result=$?
[ $result = 0 ] || say "Abgebrochen mit Fehler, Einzelheiten oben"
df -h "$here" | tail -1 >> "$log"
if [ "${1:-}" = standby ]; then
    say "Standby"
    sleep 60   # Time to see it and stop it
    systemctl suspend
fi
exit $result
