#!/bin/bash
# Saves versions of Potoo and goes back to them.
#   tools/version.sh                      list them
#   tools/version.sh save 0.4 "Neonstadt" [halten]
#                                         build, commit, tag, upload, keep the finished program; "halten": do not send it out yet
#   tools/version.sh back 0.3             use that program again; the source code stays as it is
set -euo pipefail
cd "$(dirname "$0")/.."
chromium() { grep -A1 '^name = "cef"$' "${1:-Cargo.lock}" | sed -n 's/^version = "\(.*\)"/\1/p'; }
swap() {   # Replaces instead of overwriting: Potoo may be running.
    cp "$1/potoo-browser" dist/potoo-browser.new && mv dist/potoo-browser.new dist/potoo-browser
    # Versions up to 0.7 have the old interface's extension too.
    if [ -d "$1/ui" ]; then mkdir -p dist/ui && cp "$1"/ui/* dist/ui/; fi
}
keep() {   # $1: folder in versions/
    rm -rf "versions/$1.new"; mkdir -p "versions/$1.new"
    cp -r dist/potoo-browser "versions/$1.new/"
    echo "$2" > "versions/$1.new/chromium"
    rm -rf "versions/$1"; mv "versions/$1.new" "versions/$1"
}

case ${1:-list} in
list)
    git tag -l 'v*' --sort=-v:refname --format='%(refname:short)  %(creatordate:format:%d.%m.%Y %H:%M)  %(contents:subject)';;
save)
    version=${2:?Welche Nummer? Zum Beispiel: tools/version.sh save 0.4 "Was neu ist"}; what=${3:?Bitte kurz sagen, was neu ist}
    [[ $version =~ ^[0-9]+\.[0-9]+(\.[1-9][0-9]*)?$ ]] || { echo "Die Nummer muss so aussehen: 0.4 oder 0.4.1"; exit 1; }
    full=$version; [[ $version =~ \..*\. ]] || full=$version.0
    if git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then echo "v$version gibt es schon."; exit 1; fi
    sed -i "s/^version = \".*\"/version = \"$full\"/" Cargo.toml
    tools/build.sh
    keep "v$version" "$(chromium)"
    git add -A
    git commit -q -m "Potoo $version: $what"
    git tag -a "v$version" -m "$what"
    git push -q origin HEAD "v$version"
    # GitHub builds the Flatpak, tests it and adds it. potoo-updates sends it out, but never one that is held back.
    held=(); [ "${4:-}" = halten ] && held=(--prerelease)
    gh release create "v$version" --verify-tag "${held[@]}" --title "Potoo $version" --notes "$what"
    gh workflow run build.yml -f release=true
    echo "Gespeichert: v$version. GitHub baut und prüft das Paket jetzt.";;
back)
    version=${2:?Welche Nummer? Zum Beispiel: tools/version.sh back 0.3}; [ "$version" = vorher ] || version=v${version#v}
    from=versions/$version
    if [ ! -d "$from" ]; then
        echo "$version liegt nicht auf diesem Computer. Da sind: $(ls versions | tr '\n' ' ')"; exit 1
    fi
    if [ "$(cat "$from/chromium")" != "$(chromium)" ]; then
        echo "$version braucht ein anderes Chromium ($(cat "$from/chromium") statt $(chromium)). Dafür muss der Quellcode neu gebaut werden."; exit 1
    fi
    # The way back from going back
    [ "$version" = vorher ] || keep vorher "$(chromium)"
    swap "$from"
    echo "Potoo ist jetzt $version. Bitte neu starten. Rückgängig: tools/version.sh back vorher";;
*) sed -n '2,6s/^# \?//p' "$0"; exit 1;;
esac
