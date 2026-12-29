#!/bin/bash
# start.sh <potoo|flatpak|brave|chrome> <round>: seconds from launch until a local page has loaded. Display :151, port 9592.
J=$(dirname "$0"); OUT=$J/../../target/messen; mkdir -p $OUT; kind=$1; P=/tmp/potoo-start-$kind; port=9592; url=http://127.0.0.1:9584/index.html
curl -s -m 1 -o /dev/null http://127.0.0.1:$port/json/version && { echo "Port $port belegt"; exit 1; }
rm -rf $P; mkdir -p $P
if [ $kind = potoo ] || [ $kind = flatpak ]; then
    mkdir -p $P/potoo-browser-neu/shields; cp -r ~/Projekte/violet-browser/target/smoke/engine.dat ~/Projekte/violet-browser/target/smoke/lists $P/potoo-browser-neu/shields/; touch $P/potoo-browser-neu/welcomed
fi
start=$(date +%s.%N)
if [ $kind = potoo ]; then
    (cd ~/Projekte/violet-browser && setsid env -u WAYLAND_DISPLAY DISPLAY=:151 XDG_DATA_HOME=$P XDG_CONFIG_HOME=$P/cfg XDG_CACHE_HOME=$P/cache ./${DIST:-dist}/potoo-browser --neu --ozone-platform=x11 --remote-debugging-port=$port $url > /dev/null 2>&1 < /dev/null &)
elif [ $kind = flatpak ]; then
    # Potoo as others get it
    (setsid env -u WAYLAND_DISPLAY DISPLAY=:151 flatpak run --no-documents-portal --branch=${BRANCH:-master} --nosocket=wayland --socket=x11 --filesystem=$P --command=sh io.github.lamahrr.Potoo -c "XDG_DATA_HOME=$P exec /app/bin/potoo --ozone-platform=x11 --remote-debugging-port=$port $url" > /dev/null 2>&1 < /dev/null &)
else
    app=com.brave.Browser; [ $kind = chrome ] && app=com.google.Chrome
    (setsid env -u WAYLAND_DISPLAY DISPLAY=:151 flatpak run $app --user-data-dir=$P --remote-debugging-port=$port --no-first-run --ozone-platform=x11 $url > /dev/null 2>&1 < /dev/null &)
fi
for i in $(seq 1200); do
    ws=$(curl -s -m 1 http://127.0.0.1:$port/json/list 2>/dev/null | python3 -c "import json,sys
for t in json.load(sys.stdin):
    if t['url'] == '$url': print(t['webSocketDebuggerUrl']); break" 2>/dev/null)
    [ -n "$ws" ] && break; sleep 0.02
done
# When the page itself says it finished loading (its own clock, so asking late does not matter)
done_at=$(distrobox enter browserdev -- node -e "
const ws = new WebSocket('$ws'); ws.onopen = () => { const ask = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: \"(n => n && n.loadEventEnd > 0 ? (performance.timeOrigin + n.loadEventEnd) / 1000 : 0)(performance.getEntriesByType('navigation')[0])\", returnByValue: true } })); ws.onmessage = ({ data }) => { const v = JSON.parse(data).result?.result?.value; if (v) { console.log(v); process.exit(0); } setTimeout(ask, 50); }; ask(); };" 2>/dev/null)
LC_ALL=C printf '%s %s %.2f\n' $kind $2 $(echo "$done_at - $start" | bc)
python3 $J/measure.py $P kill; sleep 3; python3 $J/measure.py $P kill; sleep 1; rm -rf $P
