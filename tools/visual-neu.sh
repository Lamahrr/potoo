#!/bin/bash
# Runs the new interface on an invisible screen and takes pictures into target/shots/.
cd "$(dirname "$0")/.." || exit 1
shots=$PWD/target/shots; data=$PWD/target/visualneu
mkdir -p "$shots"; rm -f "$shots"/neu-*; rm -rf "$data"; mkdir -p "$data/potoo-browser-neu/shields"
cp -r target/smoke/engine.dat target/smoke/lists "$data/potoo-browser-neu/shields/"
box() { distrobox enter browserdev -- env DISPLAY=:99 "$@"; }
box sh -c 'Xvfb :99 -screen 0 1280x820x24 >/dev/null 2>&1 & openbox >/dev/null 2>&1 & wait' & screen=$!
sleep 2
env -u WAYLAND_DISPLAY DISPLAY=:99 XDG_DATA_HOME="$data" POTOO_DEBUG=1 ./dist/potoo-browser --neu --mute-audio \
    --ozone-platform=x11 > target/visual-neu.log 2>&1 & browser=$!
shot() { box import -window root "$shots/neu-$1.png"; }
x() { box xdotool "$@"; }
sleep 5; shot 1-start
x type 'de.wikipedia.org'; sleep .6; x key Return; sleep 4; shot 2-seite
for u in www.heise.de github.com; do x key ctrl+t; sleep .7; x type $u; sleep .4; x key Return; sleep 4; done; shot 3-tabs
x mousemove 28 105; sleep 1.2; shot 4-leiste
x mousemove 700 500; sleep .8; x key ctrl+l; sleep 1; shot 5-suche
x type 'hei'; sleep .6; shot 6-vorschlag
x key Escape; sleep .5; x key ctrl+w; sleep 1; shot 7-geschlossen
if kill -0 $browser 2>/dev/null; then echo "läuft noch"; else echo "ABGESTÜRZT"; fi
x mousemove 1258 20 click 1; sleep 2
if kill -0 $browser 2>/dev/null; then echo "Schließen-Knopf wirkt nicht"; kill $browser; else echo "sauber beendet"; fi
wait $browser; echo "exit $?"; box pkill -x Xvfb; kill $screen 2>/dev/null
cat "$data/potoo-browser-neu/tabs.json"; echo
grep -E 'potoo:|panick|FATAL|shell.js' target/visual-neu.log | head
