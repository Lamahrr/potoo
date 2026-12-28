#!/bin/bash
# Moves Potoo to the newest Chromium. Builds Chromium itself (with H.264, many hours), then Potoo,
# tests it and puts it ready in dist-next/. Potoo may stay open meanwhile: tools/start.sh takes the
# new version at the next start, or right away here if Potoo is closed. The old one stays in dist-old/.
#   tools/update.sh [--force] [standby]     "standby" sends the computer to sleep at the end
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
exec 9>target/update.lock
flock -n 9 || { echo "Ein Update läuft schon." >&2; exit 1; }
force=; standby=
for arg; do case $arg in --force) force=1 ;; standby) standby=1 ;; esac; done
[ -n "$standby" ] && trap 'echo "Standby in einer Minute (Strg+C bricht ab)"; sleep 60; systemctl suspend' EXIT

current=$(grep -A1 '^name = "cef"$' Cargo.lock | sed -n 's/^version = "\(.*\)"/\1/p')
latest=$(curl -sf -A generic-client https://crates.io/api/v1/crates/cef | grep -oP '"max_stable_version":"\K[^"]+')
echo "Installiert: $current / Neueste: $latest"
[ "$current" != "$latest" ] || [ -n "$force" ] || { echo "Potoo ist aktuell."; exit 0; }
version=${latest#*+}   # The CEF version, such as 158.0.7
cef=$HOME/cefbau/potoo-cef-$version

# 1. Chromium. Resumes where it stopped, if it was interrupted.
if [ ! -e "$cef/libffmpeg.so" ]; then
    echo "Baue Chromium (CEF $version). Das dauert Stunden, Verlauf: ~/cefbau/log.txt"
    tools/cef-bauen.sh "$version" || { echo "Chromium-Bau fehlgeschlagen, Potoo bleibt unverändert." >&2; exit 1; }
fi

# 2. Potoo against it, without touching the installed one.
cp Cargo.lock target/Cargo.lock.old; cp browser/Cargo.toml target/browser.toml.old
restore() {
    cp target/Cargo.lock.old Cargo.lock; cp target/browser.toml.old browser/Cargo.toml
    echo "Update fehlgeschlagen, die bisherige Version bleibt unverändert." >&2
}
trap restore ERR
sed -i "s/^cef = { version = \"[^\"]*\"/cef = { version = \"${latest%%+*}\"/" browser/Cargo.toml
rm -rf dist-next
POTOO_CEF=$cef POTOO_DIST=dist-next tools/build.sh

# 3. Tests, all of them.
echo "Teste …"
POTOO_DIST=dist-next POTOO_PORT=9343 tools/test-browser.sh > target/update-blocker.log 2>&1
grep -q 'E2E OK' target/update-blocker.log || { echo "Tests: siehe target/update-blocker.log" >&2; false; }
POTOO_DIST=dist-next tools/test-neu.sh > target/update-test-neu.log 2>&1
! grep -q FAILED target/update-test-neu.log || { grep -B1 -A2 FAILED target/update-test-neu.log >&2; false; }
trap - ERR

# 4. Ready.
echo "$cef" > .cef-path
touch dist-next/.fertig
tools/start.sh --nur-tauschen
if [ -e dist-next/.fertig ]; then
    echo "Fertig gebaut und getestet: Chromium $version kommt beim nächsten Start von Potoo."
else
    echo "Fertig: Potoo nutzt jetzt Chromium $version."
fi
# 5. The Flathub recipe to the same Chromium (only edits the file, does not build)
python3 -I tools/flathub-versionen.py "$version" || echo "Flathub-Anleitung nicht angepasst, später: tools/flathub-versionen.py $version" >&2
git diff --quiet -- Cargo.lock browser/Cargo.toml flatpak/flathub || echo "Nicht vergessen: Cargo.toml, Cargo.lock und die Flathub-Anleitung haben sich geändert (git commit)."
echo "Danach wie immer: tools/flatpak.sh, flatpak make-current --user io.github.lamahrr.Potoo master, neue Version mit tools/version.sh save."
