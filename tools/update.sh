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

# What to build: the CEF version, such as 160.0.9, and the cef crate for it, which may know an older
# CEF of the same branch, such as 160.1.0+160.0.8
target=$(python3 -I tools/sicherheit.py --ziel)
if [ -z "$target" ]; then
    [ -n "$force" ] || { echo "Potoo ist so aktuell, wie es geht."; exit 0; }
    target="$(sed 's/.*potoo-cef-//' .cef-path) $(grep -A1 '^name = "cef"$' Cargo.lock | sed -n 's/^version = "\(.*\)"/\1/p')"
fi
read -r version latest <<< "$target"
echo "Installiert: CEF $(sed 's/.*potoo-cef-//' .cef-path) / Neu: CEF $version"
python3 -I tools/cef-patches/pruefen.py "$version" || { echo "Erst tools/cef-patches anpassen." >&2; exit 1; }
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
sed -i "s/^cef = { version = \"[^\"]*\"/cef = { version = \"=${latest%%+*}\"/" browser/Cargo.toml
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
echo "Danach wie immer: tools/flatpak.sh, flatpak make-current --user io.github.lamahrr.Potoo master, neue Version mit tools/version.sh save."
