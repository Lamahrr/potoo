#!/bin/bash
# Starts dist/potoo-browser with a throwaway profile and runs tools/e2e.mjs against it.
# "tools/test-browser.sh off" does the same with shields off, for comparison.
# POTOO_FLAGS=--neu tests the new interface, with POTOO_PAGES=tabs in its own tabs.
# Runs on an invisible screen; POTOO_VISIBLE=1 uses the real one, with the graphics card.
# POTOO_PAGES=windows opens further windows. With different POTOO_PORTs, runs can go side by side.
cd "$(dirname "$0")/.." || exit 1
name=potoo-browser; [ "${POTOO_FLAGS:-}" = --neu ] && name=potoo-browser-neu
port=${POTOO_PORT:-9333}; data=$PWD/target/testprofile-$port; rm -rf "$data"; shields=$data/$name/shields
mkdir -p "$shields"; cp -r target/smoke/engine.dat target/smoke/lists "$shields/"
rm -f "$data/$name/shields-off.txt"
[ "${1:-}" = off ] && printf '%s\n' potoo-test.example youtube.com spiegel.de > "$data/$name/shields-off.txt"
screen=(); flags=()
if [ -z "${POTOO_VISIBLE:-}" ]; then
    display=:$((port - 9200)); pidfile=target/test-$port.pid
    distrobox enter browserdev -- sh -c "Xvfb $display -screen 0 1280x820x24 >/dev/null 2>&1 & echo \$! > $pidfile; DISPLAY=$display openbox >/dev/null 2>&1 & wait" & xvfb=$!
    sleep 2
    exec 5< <(exec dbus-daemon --config-file=tools/stiller-bus.conf --nofork --print-address=1); bus_pid=$!; read -r bus <&5
    screen=(env -u WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS="$bus" DISPLAY="$display"); flags=(--ozone-platform=x11)
fi
XDG_DATA_HOME=$data POTOO_DEBUG=1 "${screen[@]}" "${POTOO_DIST:-dist}/potoo-browser" ${POTOO_FLAGS:-} "${flags[@]}" --remote-debugging-port=$port --host-resolver-rules='MAP potoo-test.example 127.0.0.1' about:blank > "target/test-$port.log" 2>&1 &
pid=$!
for _ in $(seq 40); do curl -s localhost:$port/json/version >/dev/null && break; sleep 0.25; done
distrobox enter browserdev -- timeout 60 node tools/e2e.mjs "${POTOO_PAGES:-}" "$port"; result=$?
kill $pid; wait $pid; echo "browser exit code: $?"
[ -z "${POTOO_VISIBLE:-}" ] && { kill $bus_pid; distrobox enter browserdev -- sh -c "kill \$(cat $pidfile); rm $pidfile"; wait $xvfb; }
grep 'potoo:' "target/test-$port.log"
exit $result
