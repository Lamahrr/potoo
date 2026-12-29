#!/bin/bash
# Keeps Potoo safe without anyone having to think of it: looks for a Chromium with security fixes, builds
# it (hours, in the background), tests it, saves it as a new version and installs the Flatpak. Says so on
# the desktop. Changes nothing if a step fails. Meant for a timer (potoo-update.timer), once a day.
#   tools/auto-update.sh [--probe]     --probe: only say what it would do
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
log=target/auto-update.log; mkdir -p target
probe=; [ "${1:-}" = --probe ] && probe=1
exec 8>target/auto-update.lock; flock -n 8 || exit 0
say() { echo "$(date '+%d.%m. %H:%M') $*" | tee -a "$log"; }
tell() { say "$1: $2"; [ -n "$probe" ] || notify-send -a Potoo -i io.github.lamahrr.Potoo "$1" "$2"; }
# The same trouble once is enough, not every day
tell_once() { [ "$(cat target/auto-update.told 2>/dev/null)" = "$2" ] || { tell "$1" "$2"; [ -n "$probe" ] || echo "$2" > target/auto-update.told; }; }

target=$(python3 -I tools/sicherheit.py --ziel) || exit 0   # No connection: tomorrow again
if [ -z "$target" ]; then
    # Nothing to build. Do Potoo's changes fit what comes next? Then there is time to adapt them.
    next=$(python3 -I tools/sicherheit.py --naechstes) || exit 0
    if [ -n "$next" ]; then
        python3 -I tools/cef-patches/pruefen.py "$next" > target/pruefen.txt; fits=$?
        [ $fits = 1 ] && tell_once "Potoo braucht bald Handarbeit" "Potoos Änderungen passen nicht zu Chromium ${next%%.*}."
        [ $fits = 0 ] && say "Nichts zu bauen, das nächste Chromium (CEF $next) passt."
    else
        say "Nichts zu bauen."
    fi
    exit 0
fi

cef=${target% *}
if ! git diff --quiet HEAD; then
    tell_once "Potoo-Update wartet" "Im Projekt liegen ungespeicherte Änderungen. Danach baut Potoo CEF $cef von selbst."
    exit 0
fi
# The same thing that failed, with nothing changed since: only every third day, not hours of building daily
attempt="$cef $(git rev-parse HEAD)"
if [ "$(cat target/auto-update.failed 2>/dev/null)" = "$attempt" ] && [ -n "$(find target/auto-update.failed -mtime -3)" ]; then
    say "CEF $cef ist neulich gescheitert, neuer Versuch nach drei Tagen."; exit 0
fi
number=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1); number=${number%.*}.$((${number##*.} + 1))
if [ -n "$probe" ]; then say "Würde CEF $cef bauen und als Potoo $number speichern."; exit 0; fi

tell "Potoo-Update" "Neues Chromium mit Sicherheitskorrekturen. Es wird jetzt im Hintergrund gebaut, das dauert ein paar Stunden."
# Back to how it was. $2: what is already changed
fail() {
    git checkout -q -- Cargo.toml Cargo.lock browser/Cargo.toml flatpak/potoo.metainfo.xml
    if [ "${2:-}" = getauscht ]; then
        rm -rf dist-kaputt; mv dist dist-kaputt; mv dist-old dist; echo "$old_cef" > .cef-path
        tools/flatpak.sh >> "$log" 2>&1; flatpak make-current --user io.github.lamahrr.Potoo master
    fi
    tell "Potoo-Update hat nicht geklappt" "$1 Dein Potoo bleibt, wie er war."
    echo "$attempt" > target/auto-update.failed
    exit 1
}
old_cef=$(cat .cef-path)
chromium=$(python3 -I tools/sicherheit.py --chromium "$cef") || fail "Keine Verbindung."
sed -i "s/^version = \".*\"/version = \"$number\"/" Cargo.toml
python3 -I - "$number" "$chromium" <<'END'
import datetime, sys
path, (number, chromium) = 'flatpak/potoo.metainfo.xml', sys.argv[1:]
text = open(path).read()
entry = f'''    <release version="{number}" date="{datetime.date.today()}">
      <description>
        <p>Security fixes: Chromium {chromium}</p>
      </description>
    </release>
'''
open(path, 'w').write(text.replace('  <releases>\n', '  <releases>\n' + entry, 1))
END
tools/update.sh >> "$log" 2>&1 || fail "Bau oder Test von CEF $cef ist fehlgeschlagen."
[ ! -e dist-next/.fertig ] || fail "Potoo läuft gerade aus dem Projektordner."
tools/flatpak.sh >> "$log" 2>&1 || fail "Das Flatpak ließ sich nicht bauen." getauscht
flatpak make-current --user io.github.lamahrr.Potoo master
tools/flatpak-test.sh >> "$log" 2>&1 || fail "Das neue Flatpak besteht den Test nicht." getauscht
if ! tools/version.sh save "$number" "Security fixes: Chromium $chromium" >> "$log" 2>&1; then
    tell "Potoo ist aktualisiert" "Chromium $chromium läuft bei dir nach einem Neustart. Nur das Hochladen auf GitHub ging nicht."
    exit 1
fi
rm -f target/auto-update.told
tell "Potoo ist aktualisiert" "Chromium $chromium, Potoo $number. Einmal neu starten, dann ist es da."
