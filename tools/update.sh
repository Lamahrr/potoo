#!/bin/bash
# Moves Potoo to the newest Chromium: builds next to the installed version, tests it and only
# then swaps it in. The old version stays in dist-old/. "--force" rebuilds the current version.
set -euo pipefail
cd "$(dirname "$0")/.."
current=$(grep -A1 '^name = "cef"$' Cargo.lock | sed -n 's/^version = "\(.*\)"/\1/p')
latest=$(curl -sf -A generic-client https://crates.io/api/v1/crates/cef | grep -oP '"max_stable_version":"\K[^"]+')
echo "Installiert: $current / Neueste: $latest"
[ "$current" != "$latest" ] || [ "${1:-}" = --force ] || { echo "Potoo ist aktuell."; exit 0; }
# The ready-made Chromium has no H.264, so Twitch would stop working.
if grep -qs cefbau .cef-path; then
    echo "Potoo nutzt ein selbst gebautes Chromium (mit H.264). Ein Update heißt: neu bauen mit tools/cef-bauen.sh." >&2
    echo "Dafür dort Zweig und Stand der neuen Version eintragen (siehe STATUS.md). Ohne das ginge Twitch nicht mehr." >&2
    exit 1
fi

running() { for exe in /proc/[0-9]*/exe; do [[ $(readlink "$exe" 2>/dev/null) == "$(realpath dist)/potoo-browser"* ]] && return 0; done; return 1; }
# Started from the settings, Potoo is about to end.
if [ "${1:-}" = --wait ]; then for _ in $(seq 120); do running || break; sleep .5; done; fi
if running; then echo "Bitte Potoo erst schließen." >&2; exit 1; fi

cp Cargo.lock target/Cargo.lock.old; cp browser/Cargo.toml target/browser.toml.old
restore() {
    cp target/Cargo.lock.old Cargo.lock; cp target/browser.toml.old browser/Cargo.toml
    echo "Update fehlgeschlagen, die bisherige Version bleibt unverändert." >&2
}
trap restore ERR
sed -i "s/^cef = { version = \"[^\"]*\"/cef = { version = \"${latest%%+*}\"/" browser/Cargo.toml
cef=$HOME/.local/share/violet-cef-$latest
rm -rf dist-next
POTOO_CEF=$cef POTOO_DIST=dist-next tools/build.sh
POTOO_DIST=dist-next tools/test-browser.sh | tee target/update-test.log | grep 'E2E'

echo "$cef" > .cef-path
rm -rf dist-old; mv dist dist-old; mv dist-next dist
echo "Fertig. Potoo neu starten, um Version $latest zu nutzen."
