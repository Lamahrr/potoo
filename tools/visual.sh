#!/bin/bash
# Runs dist/potoo-browser on an invisible screen and takes pictures into target/shots/.
cd "$(dirname "$0")/.." || exit 1
shots=$PWD/target/shots; data=$PWD/target/visualprofile
mkdir -p "$shots"; rm -rf "$data"; mkdir -p "$data/potoo-browser/shields"
cp -r target/smoke/engine.dat target/smoke/lists "$data/potoo-browser/shields/"
box() { distrobox enter browserdev -- env DISPLAY=:99 "$@"; }
box sh -c 'Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 & openbox >/dev/null 2>&1 & wait' & screen=$!
sleep 2
env -u WAYLAND_DISPLAY DISPLAY=:99 XDG_DATA_HOME="$data" POTOO_DEBUG=1 ./dist/potoo-browser \
    --ozone-platform=x11 --window-size=1280,800 --window-position=0,0 ${DARK:+--force-dark-mode} \
    --remote-debugging-port=9335 > target/visual.log 2>&1 & browser=$!
shot() { box import -window root "$shots/$1.png"; }
key() { box xdotool key --clearmodifiers "$1"; }
sleep 6; shot newtab
for u in https://de.wikipedia.org/ https://www.heise.de/ https://github.com/; do key ctrl+l; box xdotool type $u; key Return; sleep 4; done
key ctrl+l; box xdotool type 'https://www.heise.de/'; key Return; sleep 5
box xdotool mousemove 900 600 click 3; sleep 1.5; shot menu; key Escape
[ -n "${CLICK:-}" ] && { box xdotool mousemove ${CLICK} click 1; sleep 2; shot popup; }
if [ -n "${CLICK:-}" ]; then
    box xdotool mousemove ${TOGGLE:-1 1} click 1; sleep 3; shot toggled
    echo "aus für: $(cat "$data/potoo-browser/shields-off.txt" 2>/dev/null)"
    key ctrl+t; sleep 2; shot newtab2
fi
kill $browser; wait $browser; box pkill -x Xvfb; kill $screen 2>/dev/null
grep -vE 'Gtk|Vulkan|vulkan|loader|^$' target/visual.log | head
