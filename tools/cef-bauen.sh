#!/bin/bash
# Builds CEF with H.264 support, the decoder as a library of its own (libffmpeg.so), into ~/cefbau.
# Runs in the distrobox "cefbau" (Ubuntu). Can be stopped and started again: every step resumes.
#   tools/cef-bauen.sh [standby]    "standby" sends the computer to sleep at the end, even after an error
# Log: ~/cefbau/log.txt. Result: ~/cefbau/potoo-cef/ (CEF folder for build.sh, POTOO_CEF=...)
set -uo pipefail
here=$HOME/cefbau; log=$here/log.txt
branch=8127 commit=89004482e7003e635a6178275ac8c294c1512103
mkdir -p "$here"; cd "$here" || exit 1
say() { echo "=== $(date '+%d.%m. %H:%M') $*" | tee -a "$log"; }
box() { distrobox enter cefbau -- "$@" >> "$log" 2>&1; }
automate() {
    box env GN_DEFINES="is_official_build=true use_sysroot=true symbol_level=0 proprietary_codecs=true ffmpeg_branding=Chrome is_component_ffmpeg=true chrome_pgo_phase=0" \
        CEF_ARCHIVE_FORMAT=tar.bz2 nice -n 10 python3 "$here/automate-git.py" --download-dir="$here/src" --branch=$branch --checkout=$commit \
        --no-chromium-history --no-debug-build --x64-build --build-target=cefsimple --minimal-distrib --no-distrib-docs \
        --no-distrib-archive --distrib-subdir=potoo "$@"
}

run() {
    say "Start"
    [ -f automate-git.py ] || curl -sSfo automate-git.py "https://raw.githubusercontent.com/chromiumembedded/cef/$branch/tools/automate/automate-git.py" || return 1
    say "1/4 Quellcode laden (etwa 40 GB)"
    automate --no-build --no-distrib || return 1
    say "2/4 Bauwerkzeuge installieren"
    box sudo env DEBIAN_FRONTEND=noninteractive "$here/src/chromium/src/build/install-build-deps.sh" --no-prompt --no-chromeos-fonts --no-arm --no-nacl || return 1
    say "3/4 Bauen (viele Stunden)"
    automate --no-update --force-build || return 1
    say "4/4 Einsammeln"
    local out=$here/src/chromium/src/out/Release_GN_x64 distrib
    distrib=$(ls -d "$here"/src/chromium/src/cef/binary_distrib/*potoo*minimal* 2>/dev/null | head -1)
    [ -d "$distrib" ] || { say "Kein fertiges Paket gefunden"; return 1; }
    rm -rf potoo-cef.new && mkdir potoo-cef.new && cp -r "$distrib"/{Release,Resources,include,cmake,libcef_dll,CMakeLists.txt} potoo-cef.new/ 2>/dev/null
    cp -r potoo-cef.new/Release/. potoo-cef.new/ && cp -r potoo-cef.new/Resources/. potoo-cef.new/
    # Not to be passed on: it decodes H.264. Only for this computer.
    cp "$out/libffmpeg.so" potoo-cef.new/libffmpeg.so || return 1
    rm -rf potoo-cef && mv potoo-cef.new potoo-cef
    say "Fertig: $here/potoo-cef"
}

# Keeps the computer awake while it builds.
systemd-inhibit --what=idle:sleep --who="Potoo" --why="Chromium wird gebaut" bash -c "$(declare -f say box automate run); here=$here log=$log branch=$branch commit=$commit; run"
result=$?
[ $result = 0 ] || say "Abgebrochen mit Fehler, Einzelheiten oben"
df -h "$here" | tail -1 >> "$log"
if [ "${1:-}" = standby ]; then
    say "Standby"
    sleep 60   # Time to see it and stop it
    systemctl suspend
fi
exit $result
