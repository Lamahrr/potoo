#!/bin/bash
# Builds Potoo as a Flatpak from dist/ and installs it for this user.
#   tools/flatpak.sh            the program, with a libffmpeg.so without H.264
#   tools/flatpak.sh codecs     also the H.264 extension, from our own CEF build: only for this computer
# Result: target/flatpak/potoo.flatpak (without H.264, safe to pass on), installed as io.github.lamahrr.Potoo.
set -euo pipefail
cd "$(dirname "$0")/.."
id=io.github.lamahrr.Potoo
cef=$(cat .cef-path)
free=$cef/libffmpeg-frei.so   # Built by tools/cef-bauen.sh
[ -e "$free" ] || { echo "Kein freies libffmpeg.so in $free" >&2; exit 1; }
builder() { flatpak run --no-documents-portal --filesystem="$PWD" --filesystem=home org.flatpak.Builder "$@"; }

rm -rf target/flatpak/stage && mkdir -p target/flatpak/stage
cp -a dist target/flatpak/stage/potoo
# Never the one with H.264 in here
cp "$free" target/flatpak/stage/potoo/libffmpeg.so
rm -f target/flatpak/stage/potoo/.stripped target/flatpak/stage/potoo/.cef target/flatpak/stage/potoo/.fertig
cp flatpak/potoo.sh flatpak/potoo.desktop flatpak/potoo.metainfo.xml target/flatpak/stage/
cp tools/potoo.svg target/flatpak/stage/potoo.svg

builder --user --install --force-clean --repo=target/flatpak/repo --state-dir=target/flatpak/state target/flatpak/build flatpak/$id.yml
flatpak build-bundle target/flatpak/repo target/flatpak/potoo.flatpak $id
echo "Paket: target/flatpak/potoo.flatpak (ohne H.264)"

if [ "${1:-}" = codecs ]; then
    mkdir -p target/flatpak/codecs && cp "$cef/libffmpeg.so" target/flatpak/codecs/libffmpeg.so
    builder --user --install --force-clean --repo=target/flatpak/repo-codecs --state-dir=target/flatpak/state target/flatpak/build-codecs flatpak/$id.Codecs.yml
    echo "H.264-Erweiterung installiert (nur für diesen Computer)"
fi
echo "Starten: flatpak run $id"
